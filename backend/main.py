"""HealthVault API — run with:  uvicorn main:app --reload --port 8000"""
import os, json, logging, mimetypes, secrets
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import BackgroundTasks, FastAPI, Depends, HTTPException, UploadFile, File, Form, Request, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import config, crypto, mailer, ratelimit, tokens
from auth import (COOKIE, TOKEN_HOURS, current_user, hash_password, make_token, password_problem, require, verify_password)
from db import audit, get_db, init_db, now

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("healthvault")

EMAIL = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
CATEGORIES = ["Lab results", "Imaging", "Prescription", "Consultation", "Vaccination",
              "Surgery", "Insurance", "Allergy", "Other"]
ALLOWED_EXT = {"pdf", "png", "jpg", "jpeg", "webp", "txt", "doc", "docx"}
INLINE_OK = {"application/pdf", "image/png", "image/jpeg", "image/webp"}
MAX_BYTES = 15 * 1024 * 1024
VITALS = {  # kind -> (unit, min, max)
    "bp": ("mmHg", 40, 300), "glucose": ("mg/dL", 20, 800), "weight": ("kg", 2, 400),
    "heart_rate": ("bpm", 20, 260), "temperature": ("°C", 30, 45), "spo2": ("%", 50, 100),
}

app = FastAPI(title="HealthVault API", version="3.0",
              docs_url=None if config.PROD else "/api/docs", openapi_url=None if config.PROD else "/api/openapi.json")
if not config.PROD:
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_credentials=True,
                       allow_methods=["*"], allow_headers=["*"])

CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "font-src 'self' data:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'; "
       "form-action 'self'; frame-ancestors 'self'")

@app.middleware("http")
async def security_headers(request: Request, call_next):
    cl = request.headers.get("content-length")
    if cl and cl.isdigit() and int(cl) > MAX_BYTES + 1024 * 1024:
        return JSONResponse({"detail": "Request is too large."}, status_code=413)
    resp = await call_next(request)
    path = request.url.path
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "SAMEORIGIN"
    resp.headers["Referrer-Policy"] = "same-origin"
    resp.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    # The PDF viewer inside the preview frame needs the file response to stay free of CSP; docs page loads CDN assets.
    if not (path.startswith("/api/records/") and path.endswith("/file")) and not path.startswith("/api/docs"):
        resp.headers["Content-Security-Policy"] = CSP
    if config.PROD:
        resp.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
    if path.startswith("/api/"):
        resp.headers["Cache-Control"] = "no-store"
    return resp

@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse({"detail": "Something went wrong on our side. Please try again."}, status_code=500)

@app.get("/api/health", include_in_schema=False)
def health():
    from db import connect
    with connect() as c:
        c.execute("SELECT 1").fetchone()
    return {"ok": True}

def startup():
    init_db()
    from db import connect
    with connect() as c:
        if not c.execute("SELECT 1 FROM users WHERE role='admin'").fetchone():
            email = os.getenv("HV_ADMIN_EMAIL", "admin@healthvault.local")
            given = os.getenv("HV_ADMIN_PASSWORD")
            if config.PROD and not given:
                raise RuntimeError("Set HV_ADMIN_PASSWORD for the first production start.")
            pw = given or secrets.token_urlsafe(10)
            c.execute("INSERT OR IGNORE INTO users(name,email,pw_hash,role,status,email_verified,created_at) VALUES(?,?,?,?,?,?,?)",
                      ("Administrator", email, hash_password(pw), "admin", "active", 1, now()))
            log.warning("First run: admin account created. email=%s password=%s (change it after signing in)",
                        email, "(from HV_ADMIN_PASSWORD)" if given else pw)

@asynccontextmanager
async def lifespan(_app):
    startup()
    yield

app.router.lifespan_context = lifespan

# ── helpers ──────────────────────────────────────────────────────────────────
def ip(request: Request): return request.client.host if request.client else None
def one(conn, sql, *a):
    r = conn.execute(sql, a).fetchone()
    return dict(r) if r else None
def many(conn, sql, *a): return [dict(r) for r in conn.execute(sql, a).fetchall()]

PRIVATE = {"pw_hash", "failed_attempts", "locked_until", "token_version"}
def public_user(u): return {k: v for k, v in u.items() if k not in PRIVATE}

ACTIVE_SHARE = "s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > ?)"

def has_access(conn, user, rec) -> bool:
    if user["id"] == rec["owner_id"]:
        return True
    if user["role"] != "doctor":
        return False  # admins can never read medical files
    return bool(conn.execute(
        f"SELECT 1 FROM shares s WHERE s.record_id=? AND s.doctor_id=? AND {ACTIVE_SHARE}",
        (rec["id"], user["id"], now())).fetchone())

def related(conn, doctor_id, patient_id) -> bool:
    return bool(conn.execute(
        "SELECT 1 FROM shares WHERE doctor_id=? AND patient_id=? AND revoked_at IS NULL "
        "UNION SELECT 1 FROM vitals_shares WHERE doctor_id=? AND patient_id=? AND revoked_at IS NULL "
        "UNION SELECT 1 FROM messages WHERE sender_id=? AND recipient_id=?",
        (doctor_id, patient_id, doctor_id, patient_id, patient_id, doctor_id)).fetchone())

def vitals_shared(conn, doctor_id, patient_id) -> bool:
    return bool(conn.execute(
        f"SELECT 1 FROM vitals_shares s WHERE s.doctor_id=? AND s.patient_id=? AND {ACTIVE_SHARE}",
        (doctor_id, patient_id, now())).fetchone())

def active_patient_share(conn, doctor_id, patient_id) -> bool:
    """True if the patient currently shares any record OR their vitals with this doctor."""
    t = now()
    return bool(conn.execute(
        f"SELECT 1 FROM shares s WHERE s.doctor_id=? AND s.patient_id=? AND {ACTIVE_SHARE} "
        f"UNION SELECT 1 FROM vitals_shares s WHERE s.doctor_id=? AND s.patient_id=? AND {ACTIVE_SHARE}",
        (doctor_id, patient_id, t, doctor_id, patient_id, t)).fetchone())

# ── schemas ──────────────────────────────────────────────────────────────────
class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(pattern=EMAIL, max_length=120)
    password: str = Field(min_length=8, max_length=128)
    role: Literal["patient", "doctor"] = "patient"
    specialty: Optional[str] = Field(None, max_length=80)
    license_no: Optional[str] = Field(None, max_length=40)

class LoginIn(BaseModel):
    email: str = Field(max_length=120)
    password: str = Field(max_length=128)

class ProfileIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    phone: Optional[str] = Field(None, max_length=30)
    dob: Optional[str] = Field(None, max_length=10)
    blood_group: Optional[Literal["A+","A-","B+","B-","AB+","AB-","O+","O-"]] = None
    allergies: Optional[str] = Field(None, max_length=500)
    conditions: Optional[str] = Field(None, max_length=500)
    emergency_name: Optional[str] = Field(None, max_length=80)
    emergency_phone: Optional[str] = Field(None, max_length=30)
    specialty: Optional[str] = Field(None, max_length=80)

class PasswordIn(BaseModel):
    current: str
    new: str = Field(min_length=8, max_length=128)

class RecordPatch(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    category: Literal[tuple(CATEGORIES)]  # type: ignore
    notes: Optional[str] = Field(None, max_length=1000)

class ShareIn(BaseModel):
    doctor_id: int
    expires_days: Optional[int] = Field(None, ge=1, le=365)

class NoteIn(BaseModel):
    patient_id: int
    content: str = Field(min_length=1, max_length=3000)
    record_id: Optional[int] = None
    visible_to_patient: bool = True

class Med(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    dose: str = Field(max_length=60)
    frequency: str = Field(max_length=60)
    duration: str = Field("", max_length=60)

class RxIn(BaseModel):
    patient_id: int
    diagnosis: str = Field(min_length=2, max_length=200)
    medications: list[Med] = Field(min_length=1, max_length=15)
    instructions: Optional[str] = Field(None, max_length=1500)

class MessageIn(BaseModel):
    recipient_id: int
    subject: str = Field(min_length=1, max_length=120)
    body: str = Field(min_length=1, max_length=4000)

class VitalIn(BaseModel):
    kind: Literal["bp", "glucose", "weight", "heart_rate", "temperature", "spo2"]
    value: float
    value2: Optional[float] = None
    measured_at: Optional[str] = None
    note: Optional[str] = Field(None, max_length=200)

class AdminUserPatch(BaseModel):
    status: Literal["active", "disabled"]

# ── auth ─────────────────────────────────────────────────────────────────────
class TokenIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)

class EmailIn(BaseModel):
    email: str = Field(pattern=EMAIL, max_length=120)

class ResetIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    password: str = Field(min_length=8, max_length=128)

def set_cookie(resp: Response, u: dict):
    resp.set_cookie(COOKIE, make_token(u["id"], u["token_version"]), max_age=TOKEN_HOURS * 3600, httponly=True,
                    samesite="strict", secure=config.COOKIE_SECURE, path="/")

@app.post("/api/auth/register", status_code=201)
def register(body: RegisterIn, request: Request, bg: BackgroundTasks, conn=Depends(get_db)):
    ratelimit.hit(conn, f"register:{ip(request)}", 10, 3600)
    email = body.email.strip().lower()
    problem = password_problem(body.password, email)
    if problem:
        raise HTTPException(422, problem)
    if body.role == "doctor" and not (body.specialty and body.license_no):
        raise HTTPException(422, "Doctors must enter a specialty and medical licence number.")
    existing = one(conn, "SELECT id,name FROM users WHERE email=?", email)
    if existing:  # same response either way, so the form can't be used to discover who has an account
        bg.add_task(mailer.send, email, "You already have a HealthVault account", mailer.exists_text(existing["name"], f"{config.APP_URL}/login"))
        return {"status": "verify_email"}
    status = "pending" if body.role == "doctor" else "active"
    cur = conn.execute(
        "INSERT INTO users(name,email,pw_hash,role,status,specialty,license_no,email_verified,created_at) VALUES(?,?,?,?,?,?,?,0,?)",
        (body.name.strip(), email, hash_password(body.password), body.role, status, body.specialty, body.license_no, now()))
    raw = tokens.create(conn, cur.lastrowid, "verify")
    audit(conn, cur.lastrowid, "REGISTER", f"{body.role} account created", ip=ip(request))
    bg.add_task(mailer.send, email, "Confirm your email for HealthVault",
                mailer.verify_text(body.name.strip(), mailer.link("/verify-email", raw)))
    return {"status": "verify_email"}

@app.post("/api/auth/verify-email")
def verify_email(body: TokenIn, request: Request, conn=Depends(get_db)):
    ratelimit.hit(conn, f"verify:{ip(request)}", 30, 3600)
    uid = tokens.consume(conn, body.token, "verify")
    if not uid:
        raise HTTPException(400, "This link is invalid or has expired. Request a new one from the sign-in page.")
    conn.execute("UPDATE users SET email_verified=1 WHERE id=?", (uid,))
    audit(conn, uid, "EMAIL_VERIFIED", "Email address confirmed", subject_id=uid, ip=ip(request))
    return {"ok": True, "role": one(conn, "SELECT role FROM users WHERE id=?", uid)["role"]}

@app.post("/api/auth/resend-verification")
def resend_verification(body: EmailIn, request: Request, bg: BackgroundTasks, conn=Depends(get_db)):
    email = body.email.strip().lower()
    ratelimit.hit(conn, f"resend-ip:{ip(request)}", 10, 3600)
    ratelimit.hit(conn, f"resend:{email}", 3, 3600)
    u = one(conn, "SELECT * FROM users WHERE email=?", email)
    if u and not u["email_verified"] and u["status"] != "disabled":
        raw = tokens.create(conn, u["id"], "verify")
        bg.add_task(mailer.send, email, "Confirm your email for HealthVault", mailer.verify_text(u["name"], mailer.link("/verify-email", raw)))
    return {"ok": True}  # identical response whether or not the address exists

@app.post("/api/auth/forgot-password")
def forgot_password(body: EmailIn, request: Request, bg: BackgroundTasks, conn=Depends(get_db)):
    email = body.email.strip().lower()
    ratelimit.hit(conn, f"forgot-ip:{ip(request)}", 10, 3600)
    ratelimit.hit(conn, f"forgot:{email}", 3, 3600)
    u = one(conn, "SELECT * FROM users WHERE email=?", email)
    if u and u["status"] != "disabled":
        raw = tokens.create(conn, u["id"], "reset")
        audit(conn, u["id"], "RESET_REQUESTED", "Password reset requested", subject_id=u["id"], ip=ip(request))
        bg.add_task(mailer.send, email, "Reset your HealthVault password", mailer.reset_text(u["name"], mailer.link("/reset-password", raw)))
    return {"ok": True}

@app.post("/api/auth/reset-password")
def reset_password(body: ResetIn, request: Request, bg: BackgroundTasks, conn=Depends(get_db)):
    ratelimit.hit(conn, f"reset:{ip(request)}", 20, 3600)
    problem = password_problem(body.password)   # checked first so a weak password doesn't use up the link
    if problem:
        raise HTTPException(422, problem)
    uid = tokens.consume(conn, body.token, "reset")
    if not uid:
        raise HTTPException(400, "This reset link is invalid or has expired. Request a new one.")
    # New password; sign out every existing session; opening the emailed link also proves the address is theirs.
    conn.execute("UPDATE users SET pw_hash=?, token_version=token_version+1, email_verified=1, failed_attempts=0, locked_until=NULL WHERE id=?",
                 (hash_password(body.password), uid))
    u = one(conn, "SELECT name,email FROM users WHERE id=?", uid)
    audit(conn, uid, "PASSWORD_RESET", "Password reset by email link", subject_id=uid, ip=ip(request))
    bg.add_task(mailer.send, u["email"], "Your HealthVault password was changed", mailer.changed_text(u["name"]))
    return {"ok": True}

@app.post("/api/auth/login")
def login(body: LoginIn, request: Request, response: Response, conn=Depends(get_db)):
    ratelimit.hit(conn, f"login:{ip(request)}", 30, 600)
    u = one(conn, "SELECT * FROM users WHERE email=?", body.email.strip().lower())
    generic = HTTPException(401, "Incorrect email or password.")
    if not u:
        verify_password(body.password, "scrypt$00$00")  # equalise timing
        raise generic
    if u["locked_until"] and u["locked_until"] > now():
        raise HTTPException(429, "Too many failed attempts. Try again in 15 minutes.")
    if not verify_password(body.password, u["pw_hash"]):
        fails = u["failed_attempts"] + 1
        lock = (datetime.now(timezone.utc) + timedelta(minutes=15)).isoformat(timespec="seconds") if fails >= 5 else None
        conn.execute("UPDATE users SET failed_attempts=?, locked_until=? WHERE id=?",
                     (0 if lock else fails, lock, u["id"]))
        audit(conn, u["id"], "LOGIN_FAILED", "Wrong password", subject_id=u["id"], ip=ip(request))
        conn.commit()
        raise generic
    if not u["email_verified"]:
        raise HTTPException(403, {"code": "email_unverified", "message": "Please confirm your email address first. Check your inbox for the link."})
    if u["status"] == "pending":
        raise HTTPException(403, "Your doctor account is awaiting admin verification.")
    if u["status"] == "disabled":
        raise HTTPException(403, "This account has been disabled. Contact your administrator.")
    conn.execute("UPDATE users SET failed_attempts=0, locked_until=NULL WHERE id=?", (u["id"],))
    audit(conn, u["id"], "LOGIN", "Signed in", subject_id=u["id"], ip=ip(request))
    set_cookie(response, u)
    return public_user(u)

@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}

@app.get("/api/auth/me")
def me(user=Depends(current_user)):
    return public_user(user)

@app.put("/api/profile")
def update_profile(body: ProfileIn, user=Depends(current_user), conn=Depends(get_db)):
    d = body.model_dump()
    if user["role"] != "doctor":
        d.pop("specialty")
    sets = ", ".join(f"{k}=?" for k in d)
    conn.execute(f"UPDATE users SET {sets} WHERE id=?", (*d.values(), user["id"]))
    audit(conn, user["id"], "PROFILE", "Profile updated", subject_id=user["id"])
    return public_user(one(conn, "SELECT * FROM users WHERE id=?", user["id"]))

@app.post("/api/auth/change-password")
def change_password(body: PasswordIn, response: Response, user=Depends(current_user), conn=Depends(get_db)):
    if not verify_password(body.current, user["pw_hash"]):
        raise HTTPException(400, "Current password is incorrect.")
    problem = password_problem(body.new, user["email"])
    if problem:
        raise HTTPException(422, problem)
    conn.execute("UPDATE users SET pw_hash=?, token_version=token_version+1 WHERE id=?", (hash_password(body.new), user["id"]))
    audit(conn, user["id"], "PASSWORD", "Password changed", subject_id=user["id"])
    set_cookie(response, {**user, "token_version": user["token_version"] + 1})  # keep this device signed in, sign out the rest
    return {"ok": True}

@app.delete("/api/account")
def delete_account(request: Request, response: Response, password: str = Query(...),
                   user=Depends(require("patient", "doctor")), conn=Depends(get_db)):
    if not verify_password(password, user["pw_hash"]):
        raise HTTPException(400, "Password is incorrect.")
    for r in many(conn, "SELECT file_key FROM records WHERE owner_id=?", user["id"]):
        crypto.delete_file(r["file_key"])
    audit(conn, None, "ACCOUNT_DELETED", f"User #{user['id']} ({user['role']}) deleted their account", ip=ip(request))
    conn.execute("DELETE FROM users WHERE id=?", (user["id"],))
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}

# ── dashboard ────────────────────────────────────────────────────────────────
@app.get("/api/dashboard")
def dashboard(user=Depends(current_user), conn=Depends(get_db)):
    uid, t = user["id"], now()
    unread = conn.execute("SELECT COUNT(*) FROM messages WHERE recipient_id=? AND read_at IS NULL", (uid,)).fetchone()[0]
    if user["role"] == "patient":
        return {
            "records": conn.execute("SELECT COUNT(*) FROM records WHERE owner_id=?", (uid,)).fetchone()[0],
            "shared": conn.execute(f"SELECT COUNT(DISTINCT s.record_id) FROM shares s WHERE s.patient_id=? AND {ACTIVE_SHARE}", (uid, t)).fetchone()[0],
            "doctors": conn.execute(f"SELECT COUNT(DISTINCT s.doctor_id) FROM shares s WHERE s.patient_id=? AND {ACTIVE_SHARE}", (uid, t)).fetchone()[0],
            "unread": unread,
            "recent": many(conn, "SELECT id,title,category,size,mime,created_at FROM records WHERE owner_id=? ORDER BY id DESC LIMIT 5", uid),
            "vitals": many(conn, "SELECT v.* FROM vitals v WHERE v.id IN (SELECT MAX(id) FROM vitals WHERE user_id=? GROUP BY kind)", uid),
            "prescriptions": many(conn, "SELECT p.id,p.diagnosis,p.created_at,u.name AS doctor FROM prescriptions p JOIN users u ON u.id=p.doctor_id WHERE p.patient_id=? ORDER BY p.id DESC LIMIT 3", uid),
        }
    if user["role"] == "doctor":
        return {
            "patients": conn.execute(f"SELECT COUNT(*) FROM (SELECT s.patient_id FROM shares s WHERE s.doctor_id=? AND {ACTIVE_SHARE} UNION SELECT s.patient_id FROM vitals_shares s WHERE s.doctor_id=? AND {ACTIVE_SHARE})", (uid, t, uid, t)).fetchone()[0],
            "records": conn.execute(f"SELECT COUNT(DISTINCT s.record_id) FROM shares s WHERE s.doctor_id=? AND {ACTIVE_SHARE}", (uid, t)).fetchone()[0],
            "prescriptions": conn.execute("SELECT COUNT(*) FROM prescriptions WHERE doctor_id=?", (uid,)).fetchone()[0],
            "unread": unread,
            "recent": many(conn, f"SELECT s.created_at, r.title, r.category, u.name AS patient, u.id AS patient_id FROM shares s JOIN records r ON r.id=s.record_id JOIN users u ON u.id=s.patient_id WHERE s.doctor_id=? AND {ACTIVE_SHARE} ORDER BY s.id DESC LIMIT 6", uid, t),
        }
    return admin_stats(user, conn)

# ── records ──────────────────────────────────────────────────────────────────
@app.get("/api/categories")
def categories(_=Depends(current_user)): return CATEGORIES

@app.get("/api/records")
def list_records(q: str = "", category: str = "", user=Depends(require("patient", "doctor")), conn=Depends(get_db)):
    sql = (f"SELECT r.id,r.title,r.category,r.notes,r.original_name,r.mime,r.size,r.record_date,r.created_at,"
           f"(SELECT COUNT(*) FROM shares s WHERE s.record_id=r.id AND {ACTIVE_SHARE}) AS share_count "
           "FROM records r WHERE r.owner_id=?")
    args = [now(), user["id"]]
    if q:
        sql += " AND (r.title LIKE ? OR r.notes LIKE ?)"; args += [f"%{q}%"] * 2
    if category:
        sql += " AND r.category=?"; args.append(category)
    return many(conn, sql + " ORDER BY COALESCE(r.record_date, r.created_at) DESC", *args)

@app.post("/api/records", status_code=201)
async def upload_record(request: Request, file: UploadFile = File(...), title: str = Form(...),
                        category: str = Form("Other"), notes: str = Form(""), record_date: str = Form(""),
                        user=Depends(require("patient")), conn=Depends(get_db)):
    ext = (file.filename or "").rsplit(".", 1)[-1].lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(415, "Unsupported file type. Use PDF, PNG, JPG, WEBP, TXT, DOC or DOCX.")
    if category not in CATEGORIES:
        raise HTTPException(422, "Unknown category.")
    data = await file.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise HTTPException(413, "File is larger than 15 MB.")
    if not data:
        raise HTTPException(422, "File is empty.")
    if ext == "pdf" and not data.startswith(b"%PDF"):
        raise HTTPException(415, "This doesn't look like a valid PDF.")
    title = title.strip()[:120]
    if not title:
        raise HTTPException(422, "Give the record a title.")
    key = crypto.store_file(data)
    mime = mimetypes.guess_type(f"x.{ext}")[0] or "application/octet-stream"
    cur = conn.execute(
        "INSERT INTO records(owner_id,title,category,notes,original_name,mime,size,file_key,record_date,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
        (user["id"], title, category, notes[:1000] or None, os.path.basename(file.filename)[:150], mime, len(data), key,
         record_date or None, now()))
    audit(conn, user["id"], "UPLOAD", title, subject_id=user["id"], ip=ip(request))
    return {"id": cur.lastrowid}

def get_record(conn, rid):
    rec = one(conn, "SELECT * FROM records WHERE id=?", rid)
    if not rec:
        raise HTTPException(404, "Record not found.")
    return rec

@app.get("/api/records/{rid}/file")
def record_file(rid: int, request: Request, inline: int = 0, user=Depends(require("patient", "doctor")), conn=Depends(get_db)):
    rec = get_record(conn, rid)
    if not has_access(conn, user, rec):
        raise HTTPException(404, "Record not found.")  # don't reveal existence
    try:
        data = crypto.read_file(rec["file_key"])
    except Exception:
        raise HTTPException(500, "This file could not be decrypted.")
    mine = rec["owner_id"] == user["id"]
    audit(conn, user["id"], "VIEW" if inline else "DOWNLOAD",
          rec["title"] if mine else f"{user['name']} opened “{rec['title']}”", subject_id=rec["owner_id"], ip=ip(request))
    conn.commit()
    disp = "inline" if inline and rec["mime"] in INLINE_OK else "attachment"
    safe = rec["original_name"].replace('"', "")
    return Response(data, media_type=rec["mime"], headers={"Content-Disposition": f'{disp}; filename="{safe}"'})

@app.put("/api/records/{rid}")
def edit_record(rid: int, body: RecordPatch, user=Depends(require("patient")), conn=Depends(get_db)):
    rec = get_record(conn, rid)
    if rec["owner_id"] != user["id"]:
        raise HTTPException(404, "Record not found.")
    conn.execute("UPDATE records SET title=?,category=?,notes=? WHERE id=?", (body.title.strip(), body.category, body.notes, rid))
    return {"ok": True}

@app.delete("/api/records/{rid}")
def delete_record(rid: int, request: Request, user=Depends(require("patient")), conn=Depends(get_db)):
    rec = get_record(conn, rid)
    if rec["owner_id"] != user["id"]:
        raise HTTPException(404, "Record not found.")
    conn.execute("DELETE FROM records WHERE id=?", (rid,))
    crypto.delete_file(rec["file_key"])
    audit(conn, user["id"], "DELETE", rec["title"], subject_id=user["id"], ip=ip(request))
    return {"ok": True}

# ── sharing ──────────────────────────────────────────────────────────────────
@app.get("/api/doctors")
def doctors(user=Depends(require("patient")), conn=Depends(get_db)):
    return many(conn, "SELECT id,name,specialty FROM users WHERE role='doctor' AND status='active' ORDER BY name")

@app.get("/api/records/{rid}/shares")
def record_shares(rid: int, user=Depends(require("patient")), conn=Depends(get_db)):
    rec = get_record(conn, rid)
    if rec["owner_id"] != user["id"]:
        raise HTTPException(404, "Record not found.")
    return many(conn, f"SELECT s.id,s.expires_at,s.created_at,u.id AS doctor_id,u.name AS doctor,u.specialty FROM shares s JOIN users u ON u.id=s.doctor_id WHERE s.record_id=? AND {ACTIVE_SHARE}", rid, now())

@app.post("/api/records/{rid}/shares", status_code=201)
def share_record(rid: int, body: ShareIn, request: Request, user=Depends(require("patient")), conn=Depends(get_db)):
    rec = get_record(conn, rid)
    if rec["owner_id"] != user["id"]:
        raise HTTPException(404, "Record not found.")
    doc = one(conn, "SELECT * FROM users WHERE id=? AND role='doctor' AND status='active'", body.doctor_id)
    if not doc:
        raise HTTPException(404, "Doctor not found.")
    exp = (datetime.now(timezone.utc) + timedelta(days=body.expires_days)).isoformat(timespec="seconds") if body.expires_days else None
    conn.execute(f"UPDATE shares AS s SET revoked_at=? WHERE s.record_id=? AND s.doctor_id=? AND {ACTIVE_SHARE}", (now(), rid, doc["id"], now()))
    conn.execute("INSERT INTO shares(record_id,patient_id,doctor_id,expires_at,created_at) VALUES(?,?,?,?,?)",
                 (rid, user["id"], doc["id"], exp, now()))
    audit(conn, user["id"], "SHARE", f"“{rec['title']}” with {doc['name']}", subject_id=user["id"], ip=ip(request))
    return {"ok": True}

@app.delete("/api/shares/{sid}")
def revoke_share(sid: int, user=Depends(require("patient")), conn=Depends(get_db)):
    s = one(conn, "SELECT * FROM shares WHERE id=? AND patient_id=?", sid, user["id"])
    if not s:
        raise HTTPException(404, "Share not found.")
    conn.execute("UPDATE shares SET revoked_at=? WHERE id=?", (now(), sid))
    d = one(conn, "SELECT name FROM users WHERE id=?", s["doctor_id"])
    audit(conn, user["id"], "REVOKE", f"Access removed for {d['name']}", subject_id=user["id"])
    return {"ok": True}

# ── doctor: patients, notes, prescriptions ───────────────────────────────────
@app.get("/api/doctor/patients")
def doctor_patients(user=Depends(require("doctor")), conn=Depends(get_db)):
    t, d = now(), user["id"]
    return many(conn, f"""SELECT u.id,u.name,u.dob,u.blood_group,
        (SELECT COUNT(DISTINCT s.record_id) FROM shares s WHERE s.doctor_id=? AND s.patient_id=u.id AND {ACTIVE_SHARE}) AS shared_records,
        EXISTS(SELECT 1 FROM vitals_shares s WHERE s.doctor_id=? AND s.patient_id=u.id AND {ACTIVE_SHARE}) AS vitals_shared,
        (SELECT MAX(x) FROM (SELECT MAX(s.created_at) AS x FROM shares s WHERE s.doctor_id=? AND s.patient_id=u.id AND {ACTIVE_SHARE}
                             UNION ALL SELECT MAX(s.created_at) FROM vitals_shares s WHERE s.doctor_id=? AND s.patient_id=u.id AND {ACTIVE_SHARE})) AS last_shared
        FROM users u WHERE u.role='patient' AND (
          EXISTS(SELECT 1 FROM shares s WHERE s.doctor_id=? AND s.patient_id=u.id AND {ACTIVE_SHARE})
          OR EXISTS(SELECT 1 FROM vitals_shares s WHERE s.doctor_id=? AND s.patient_id=u.id AND {ACTIVE_SHARE}))
        ORDER BY last_shared DESC""", d, t, d, t, d, t, d, t, d, t, d, t)

@app.get("/api/doctor/patients/{pid}")
def doctor_patient(pid: int, user=Depends(require("doctor")), conn=Depends(get_db)):
    if not active_patient_share(conn, user["id"], pid):
        raise HTTPException(403, "This patient hasn't shared any records with you.")
    p = one(conn, "SELECT id,name,dob,blood_group,allergies,conditions,emergency_name,emergency_phone,phone FROM users WHERE id=?", pid)
    recs = many(conn, f"SELECT r.id,r.title,r.category,r.mime,r.size,r.record_date,r.created_at,s.expires_at FROM shares s JOIN records r ON r.id=s.record_id WHERE s.doctor_id=? AND s.patient_id=? AND {ACTIVE_SHARE} ORDER BY r.created_at DESC", user["id"], pid, now())
    return {
        "patient": p, "records": recs, "vitals_shared": vitals_shared(conn, user["id"], pid),
        "notes": many(conn, "SELECT * FROM notes WHERE doctor_id=? AND patient_id=? ORDER BY id DESC", user["id"], pid),
        "prescriptions": many(conn, "SELECT id,diagnosis,medications,instructions,created_at FROM prescriptions WHERE doctor_id=? AND patient_id=? ORDER BY id DESC", user["id"], pid),
    }

@app.get("/api/doctor/patients/{pid}/vitals")
def doctor_patient_vitals(pid: int, request: Request, days: int = Query(180, ge=1, le=730),
                          user=Depends(require("doctor")), conn=Depends(get_db)):
    if not vitals_shared(conn, user["id"], pid):
        raise HTTPException(403, "This patient hasn't shared their vitals with you.")
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat(timespec="seconds")
    audit(conn, user["id"], "VITALS_VIEW", f"{user['name']} viewed vitals", subject_id=pid, ip=ip(request))
    return many(conn, "SELECT id,kind,value,value2,unit,measured_at,note FROM vitals WHERE user_id=? AND measured_at>=? ORDER BY measured_at ASC", pid, since)

@app.post("/api/doctor/notes", status_code=201)
def add_note(body: NoteIn, request: Request, user=Depends(require("doctor")), conn=Depends(get_db)):
    if not active_patient_share(conn, user["id"], body.patient_id):
        raise HTTPException(403, "This patient hasn't shared any records with you.")
    conn.execute("INSERT INTO notes(doctor_id,patient_id,record_id,content,visible_to_patient,created_at) VALUES(?,?,?,?,?,?)",
                 (user["id"], body.patient_id, body.record_id, body.content.strip(), int(body.visible_to_patient), now()))
    audit(conn, user["id"], "NOTE", f"{user['name']} added a clinical note", subject_id=body.patient_id, ip=ip(request))
    return {"ok": True}

@app.get("/api/notes")
def patient_notes(user=Depends(require("patient")), conn=Depends(get_db)):
    return many(conn, "SELECT n.id,n.content,n.created_at,u.name AS doctor FROM notes n JOIN users u ON u.id=n.doctor_id WHERE n.patient_id=? AND n.visible_to_patient=1 ORDER BY n.id DESC", user["id"])

@app.post("/api/prescriptions", status_code=201)
def create_rx(body: RxIn, request: Request, user=Depends(require("doctor")), conn=Depends(get_db)):
    if not related(conn, user["id"], body.patient_id):
        raise HTTPException(403, "You can only prescribe to patients connected to you.")
    cur = conn.execute("INSERT INTO prescriptions(doctor_id,patient_id,diagnosis,medications,instructions,created_at) VALUES(?,?,?,?,?,?)",
                       (user["id"], body.patient_id, body.diagnosis.strip(),
                        json.dumps([m.model_dump() for m in body.medications]), body.instructions, now()))
    audit(conn, user["id"], "PRESCRIPTION", f"{user['name']} issued a prescription", subject_id=body.patient_id, ip=ip(request))
    return {"id": cur.lastrowid}

@app.get("/api/prescriptions")
def list_rx(user=Depends(require("patient", "doctor")), conn=Depends(get_db)):
    col = "patient_id" if user["role"] == "patient" else "doctor_id"
    rows = many(conn, f"""SELECT p.*, d.name AS doctor, d.specialty, d.license_no, pt.name AS patient, pt.dob AS patient_dob
        FROM prescriptions p JOIN users d ON d.id=p.doctor_id JOIN users pt ON pt.id=p.patient_id
        WHERE p.{col}=? ORDER BY p.id DESC""", user["id"])
    for r in rows:
        r["medications"] = json.loads(r["medications"])
    return rows

# ── messages ─────────────────────────────────────────────────────────────────
@app.get("/api/contacts")
def contacts(user=Depends(require("patient", "doctor")), conn=Depends(get_db)):
    if user["role"] == "patient":
        return many(conn, "SELECT id,name,specialty AS detail FROM users WHERE role='doctor' AND status='active' ORDER BY name")
    return many(conn, """SELECT DISTINCT u.id,u.name,'Patient' AS detail FROM users u WHERE u.role='patient' AND u.id IN
        (SELECT patient_id FROM shares WHERE doctor_id=? UNION SELECT patient_id FROM vitals_shares WHERE doctor_id=? UNION SELECT sender_id FROM messages WHERE recipient_id=?) ORDER BY u.name""", user["id"], user["id"], user["id"])

@app.get("/api/messages")
def list_messages(box: Literal["inbox", "sent"] = "inbox", user=Depends(require("patient", "doctor")), conn=Depends(get_db)):
    if box == "inbox":
        return many(conn, "SELECT m.*, u.name AS other FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.recipient_id=? ORDER BY m.id DESC LIMIT 200", user["id"])
    return many(conn, "SELECT m.*, u.name AS other FROM messages m JOIN users u ON u.id=m.recipient_id WHERE m.sender_id=? ORDER BY m.id DESC LIMIT 200", user["id"])

@app.post("/api/messages", status_code=201)
def send_message(body: MessageIn, user=Depends(require("patient", "doctor")), conn=Depends(get_db)):
    other = one(conn, "SELECT * FROM users WHERE id=? AND status='active'", body.recipient_id)
    if not other or other["role"] == user["role"] or other["role"] == "admin":
        raise HTTPException(400, "You can't message this person.")
    doc, pat = (user, other) if user["role"] == "doctor" else (other, user)
    if user["role"] == "doctor" and not related(conn, doc["id"], pat["id"]):
        raise HTTPException(403, "You can message patients who have shared records with you or written to you.")
    conn.execute("INSERT INTO messages(sender_id,recipient_id,subject,body,created_at) VALUES(?,?,?,?,?)",
                 (user["id"], other["id"], body.subject.strip(), body.body.strip(), now()))
    return {"ok": True}

@app.post("/api/messages/{mid}/read")
def mark_read(mid: int, user=Depends(current_user), conn=Depends(get_db)):
    conn.execute("UPDATE messages SET read_at=? WHERE id=? AND recipient_id=? AND read_at IS NULL", (now(), mid, user["id"]))
    return {"ok": True}

# ── vitals ───────────────────────────────────────────────────────────────────
@app.get("/api/vitals")
def get_vitals(kind: str = "", days: int = 180, user=Depends(require("patient")), conn=Depends(get_db)):
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat(timespec="seconds")
    sql, args = "SELECT * FROM vitals WHERE user_id=? AND measured_at>=?", [user["id"], since]
    if kind:
        sql += " AND kind=?"; args.append(kind)
    return many(conn, sql + " ORDER BY measured_at ASC", *args)

@app.post("/api/vitals", status_code=201)
def add_vital(body: VitalIn, user=Depends(require("patient")), conn=Depends(get_db)):
    unit, lo, hi = VITALS[body.kind]
    vals = [body.value] + ([body.value2] if body.kind == "bp" else [])
    if body.kind == "bp" and body.value2 is None:
        raise HTTPException(422, "Enter both systolic and diastolic values.")
    if any(v < lo or v > hi for v in vals):
        raise HTTPException(422, f"That value looks wrong for {body.kind.replace('_',' ')} ({lo}–{hi} {unit}).")
    conn.execute("INSERT INTO vitals(user_id,kind,value,value2,unit,measured_at,note) VALUES(?,?,?,?,?,?,?)",
                 (user["id"], body.kind, body.value, body.value2 if body.kind == "bp" else None, unit, body.measured_at or now(), body.note))
    return {"ok": True}

@app.delete("/api/vitals/{vid}")
def del_vital(vid: int, user=Depends(require("patient")), conn=Depends(get_db)):
    conn.execute("DELETE FROM vitals WHERE id=? AND user_id=?", (vid, user["id"]))
    return {"ok": True}

@app.get("/api/vitals/shares")
def vitals_share_list(user=Depends(require("patient")), conn=Depends(get_db)):
    return many(conn, f"SELECT s.id,s.expires_at,s.created_at,u.id AS doctor_id,u.name AS doctor,u.specialty FROM vitals_shares s JOIN users u ON u.id=s.doctor_id WHERE s.patient_id=? AND {ACTIVE_SHARE} ORDER BY s.id DESC", user["id"], now())

@app.post("/api/vitals/shares", status_code=201)
def vitals_share_add(body: ShareIn, request: Request, user=Depends(require("patient")), conn=Depends(get_db)):
    doc = one(conn, "SELECT * FROM users WHERE id=? AND role='doctor' AND status='active'", body.doctor_id)
    if not doc:
        raise HTTPException(404, "Doctor not found.")
    exp = (datetime.now(timezone.utc) + timedelta(days=body.expires_days)).isoformat(timespec="seconds") if body.expires_days else None
    conn.execute("UPDATE vitals_shares SET revoked_at=? WHERE patient_id=? AND doctor_id=? AND revoked_at IS NULL", (now(), user["id"], doc["id"]))
    conn.execute("INSERT INTO vitals_shares(patient_id,doctor_id,expires_at,created_at) VALUES(?,?,?,?)", (user["id"], doc["id"], exp, now()))
    audit(conn, user["id"], "SHARE_VITALS", f"Vitals shared with {doc['name']}", subject_id=user["id"], ip=ip(request))
    return {"ok": True}

@app.delete("/api/vitals/shares/{sid}")
def vitals_share_revoke(sid: int, user=Depends(require("patient")), conn=Depends(get_db)):
    s = one(conn, "SELECT * FROM vitals_shares WHERE id=? AND patient_id=?", sid, user["id"])
    if not s:
        raise HTTPException(404, "Share not found.")
    conn.execute("UPDATE vitals_shares SET revoked_at=? WHERE id=?", (now(), sid))
    d = one(conn, "SELECT name FROM users WHERE id=?", s["doctor_id"])
    audit(conn, user["id"], "REVOKE_VITALS", f"Vitals access removed for {d['name']}", subject_id=user["id"])
    return {"ok": True}

# ── activity & admin ─────────────────────────────────────────────────────────
@app.get("/api/activity")
def my_activity(user=Depends(require("patient", "doctor")), conn=Depends(get_db)):
    """Everything that touched my data (as owner) or that I did."""
    return many(conn, """SELECT a.id,a.action,a.detail,a.created_at,u.name AS actor FROM audit a LEFT JOIN users u ON u.id=a.actor_id
        WHERE a.subject_id=? OR a.actor_id=? ORDER BY a.id DESC LIMIT 150""", user["id"], user["id"])

def admin_stats(user, conn):
    return {
        "patients": conn.execute("SELECT COUNT(*) FROM users WHERE role='patient'").fetchone()[0],
        "doctors": conn.execute("SELECT COUNT(*) FROM users WHERE role='doctor' AND status='active'").fetchone()[0],
        "pending": many(conn, "SELECT id,name,email,specialty,license_no,created_at FROM users WHERE status='pending' ORDER BY id"),
        "records": conn.execute("SELECT COUNT(*) FROM records").fetchone()[0],
        "storage": conn.execute("SELECT COALESCE(SUM(size),0) FROM records").fetchone()[0],
        "failed_logins": conn.execute("SELECT COUNT(*) FROM audit WHERE action='LOGIN_FAILED' AND created_at > ?", ((datetime.now(timezone.utc) - timedelta(days=1)).isoformat(timespec="seconds"),)).fetchone()[0],
    }

@app.get("/api/admin/users")
def admin_users(role: str = "", user=Depends(require("admin")), conn=Depends(get_db)):
    sql, args = "SELECT id,name,email,role,status,email_verified,specialty,license_no,created_at FROM users WHERE role!='admin'", []
    if role:
        sql += " AND role=?"; args.append(role)
    return many(conn, sql + " ORDER BY id DESC", *args)

@app.put("/api/admin/users/{uid}")
def admin_set_user(uid: int, body: AdminUserPatch, request: Request, user=Depends(require("admin")), conn=Depends(get_db)):
    t = one(conn, "SELECT * FROM users WHERE id=? AND role!='admin'", uid)
    if not t:
        raise HTTPException(404, "User not found.")
    conn.execute("UPDATE users SET status=? WHERE id=?", (body.status, uid))
    audit(conn, user["id"], "ADMIN_USER", f"{t['name']} → {body.status}", subject_id=uid, ip=ip(request))
    return {"ok": True}

@app.get("/api/admin/audit")
def admin_audit(user=Depends(require("admin")), conn=Depends(get_db)):
    return many(conn, """SELECT a.id,a.action,a.detail,a.ip,a.created_at,u.name AS actor,s.name AS subject FROM audit a
        LEFT JOIN users u ON u.id=a.actor_id LEFT JOIN users s ON s.id=a.subject_id ORDER BY a.id DESC LIMIT 300""")

# ── serve built frontend (production) ────────────────────────────────────────
DIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "frontend", "dist")
if os.path.isdir(DIST):
    app.mount("/assets", StaticFiles(directory=os.path.join(DIST, "assets")), name="assets")
    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404)
        f = os.path.join(DIST, path)
        return FileResponse(f if path and os.path.isfile(f) else os.path.join(DIST, "index.html"))
