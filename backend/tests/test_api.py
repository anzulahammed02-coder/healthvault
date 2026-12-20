import os
from datetime import datetime, timedelta, timezone
import mailer, config
from db import connect
from tests.conftest import H, PW, last_token

PDF = b"%PDF-1.4 secret-contents"

# ── email verification ───────────────────────────────────────────────────────
def test_unverified_user_cannot_sign_in_until_verified(new_client):
    c, email = new_client(), "ver@x.com"
    assert c.post("/api/auth/register", json={"name": "Ver Ified", "email": email, "password": PW}).status_code == 201
    r = c.post("/api/auth/login", json={"email": email, "password": PW})
    assert r.status_code == 403 and r.json()["detail"]["code"] == "email_unverified"
    assert c.post("/api/auth/verify-email", json={"token": last_token(email)}).status_code == 200
    assert c.post("/api/auth/login", json={"email": email, "password": PW}).status_code == 200

def test_verification_link_is_single_use_and_expires(new_client):
    c = new_client()
    c.post("/api/auth/register", json={"name": "One Use", "email": "once@x.com", "password": PW})
    tok = last_token("once@x.com")
    assert c.post("/api/auth/verify-email", json={"token": tok}).status_code == 200
    assert c.post("/api/auth/verify-email", json={"token": tok}).status_code == 400
    c.post("/api/auth/register", json={"name": "Late One", "email": "late@x.com", "password": PW})
    tok2 = last_token("late@x.com")
    with connect() as db:
        db.execute("UPDATE tokens SET expires_at=?", ((datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(timespec="seconds"),))
    assert c.post("/api/auth/verify-email", json={"token": tok2}).status_code == 400

def test_resend_invalidates_older_link(new_client):
    c = new_client()
    c.post("/api/auth/register", json={"name": "Re Send", "email": "resend@x.com", "password": PW})
    old = last_token("resend@x.com")
    assert c.post("/api/auth/resend-verification", json={"email": "resend@x.com"}).status_code == 200
    assert c.post("/api/auth/verify-email", json={"token": old}).status_code == 400
    assert c.post("/api/auth/verify-email", json={"token": last_token("resend@x.com")}).status_code == 200

def test_register_does_not_reveal_existing_accounts(make_user, new_client):
    _, _, email = make_user()
    before = len(mailer.OUTBOX)
    r = new_client().post("/api/auth/register", json={"name": "Dup Licate", "email": email, "password": PW})
    assert r.status_code == 201 and r.json() == {"status": "verify_email"}
    assert "already have" in mailer.OUTBOX[-1]["subject"] and len(mailer.OUTBOX) == before + 1

def test_weak_passwords_rejected(new_client):
    c = new_client()
    for pw in ["short1", "allletters", "12345678", "password1"]:
        assert c.post("/api/auth/register", json={"name": "Weak Pw", "email": "w@x.com", "password": pw}).status_code == 422

# ── password reset ───────────────────────────────────────────────────────────
def test_password_reset_full_flow(make_user, new_client):
    session, _, email = make_user()
    assert session.get("/api/auth/me").status_code == 200
    anon = new_client()
    assert anon.post("/api/auth/forgot-password", json={"email": email}).status_code == 200
    tok = last_token(email)
    assert anon.post("/api/auth/reset-password", json={"token": tok, "password": "weak"}).status_code == 422   # doesn't burn link
    assert anon.post("/api/auth/reset-password", json={"token": tok, "password": "NewPassw0rd9"}).status_code == 200
    assert anon.post("/api/auth/reset-password", json={"token": tok, "password": "Another1Pass"}).status_code == 400  # single use
    assert session.get("/api/auth/me").status_code == 401                       # old sessions are signed out
    assert anon.post("/api/auth/login", json={"email": email, "password": PW}).status_code == 401
    assert anon.post("/api/auth/login", json={"email": email, "password": "NewPassw0rd9"}).status_code == 200
    assert "was changed" in mailer.OUTBOX[-1]["subject"]

def test_forgot_password_is_silent_for_unknown_email(new_client):
    before = len(mailer.OUTBOX)
    assert new_client().post("/api/auth/forgot-password", json={"email": "nobody@nowhere.com"}).json() == {"ok": True}
    assert len(mailer.OUTBOX) == before

def test_reset_verifies_email_and_clears_lockout(new_client):
    c = new_client()
    c.post("/api/auth/register", json={"name": "Lock Ed", "email": "locked@x.com", "password": PW})
    for _ in range(5):
        c.post("/api/auth/login", json={"email": "locked@x.com", "password": "wrong"})
    c.post("/api/auth/forgot-password", json={"email": "locked@x.com"})
    assert c.post("/api/auth/reset-password", json={"token": last_token("locked@x.com"), "password": "FreshPass42"}).status_code == 200
    assert c.post("/api/auth/login", json={"email": "locked@x.com", "password": "FreshPass42"}).status_code == 200

def test_change_password_signs_out_other_devices(make_user, new_client):
    a, _, email = make_user()
    b = new_client(); b.post("/api/auth/login", json={"email": email, "password": PW})
    assert a.post("/api/auth/change-password", json={"current": PW, "new": "Different77x"}, headers=H).status_code == 200
    assert a.get("/api/auth/me").status_code == 200   # this device stays signed in
    assert b.get("/api/auth/me").status_code == 401   # the other one doesn't

def test_rate_limits_apply(new_client, monkeypatch):
    monkeypatch.setattr(config, "RATE_LIMIT_OFF", False)
    c = new_client()
    codes = [c.post("/api/auth/forgot-password", json={"email": "spam@x.com"}).status_code for _ in range(4)]
    assert codes == [200, 200, 200, 429]

# ── doctors and vitals ───────────────────────────────────────────────────────
def test_doctor_sees_vitals_only_when_patient_shares(make_user):
    pat, pid, _ = make_user("patient")
    doc, did, _ = make_user("doctor")
    pat.post("/api/vitals", json={"kind": "bp", "value": 120, "value2": 80}, headers=H)
    pat.post("/api/vitals", json={"kind": "glucose", "value": 105}, headers=H)
    assert doc.get(f"/api/doctor/patients/{pid}/vitals").status_code == 403
    assert doc.get("/api/doctor/patients").json() == []
    pat.post("/api/vitals/shares", json={"doctor_id": did, "expires_days": 7}, headers=H)
    rows = doc.get(f"/api/doctor/patients/{pid}/vitals").json()
    assert {r["kind"] for r in rows} == {"bp", "glucose"}
    listing = doc.get("/api/doctor/patients").json()
    assert listing[0]["id"] == pid and listing[0]["vitals_shared"] == 1 and listing[0]["shared_records"] == 0
    detail = doc.get(f"/api/doctor/patients/{pid}").json()
    assert detail["vitals_shared"] is True and detail["records"] == []
    assert doc.post("/api/doctor/notes", json={"patient_id": pid, "content": "BP fine"}, headers=H).status_code == 201
    assert "VITALS_VIEW" in [a["action"] for a in pat.get("/api/activity").json()]
    share = pat.get("/api/vitals/shares").json()[0]
    assert pat.delete(f"/api/vitals/shares/{share['id']}", headers=H).status_code == 200
    assert doc.get(f"/api/doctor/patients/{pid}/vitals").status_code == 403
    assert doc.get(f"/api/doctor/patients/{pid}").status_code == 403

def test_sharing_a_record_does_not_share_vitals(make_user):
    pat, pid, _ = make_user("patient")
    doc, did, _ = make_user("doctor")
    pat.post("/api/vitals", json={"kind": "weight", "value": 70}, headers=H)
    rid = pat.post("/api/records", data={"title": "Scan", "category": "Imaging"}, files={"file": ("s.pdf", PDF, "application/pdf")}, headers=H).json()["id"]
    pat.post(f"/api/records/{rid}/shares", json={"doctor_id": did, "expires_days": 7}, headers=H)
    assert doc.get(f"/api/doctor/patients/{pid}/vitals").status_code == 403
    assert doc.get(f"/api/doctor/patients/{pid}").json()["vitals_shared"] is False

def test_expired_vitals_share_stops_working(make_user):
    pat, pid, _ = make_user("patient")
    doc, did, _ = make_user("doctor")
    pat.post("/api/vitals/shares", json={"doctor_id": did, "expires_days": 1}, headers=H)
    with connect() as db:
        db.execute("UPDATE vitals_shares SET expires_at=?", ((datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat(timespec="seconds"),))
    assert doc.get(f"/api/doctor/patients/{pid}/vitals").status_code == 403

# ── security basics (carried over) ───────────────────────────────────────────
def test_files_are_encrypted_and_access_controlled(make_user):
    pat, pid, _ = make_user("patient"); other, _, _ = make_user("patient"); doc, did, _ = make_user("doctor")
    rid = pat.post("/api/records", data={"title": "Blood", "category": "Lab results"}, files={"file": ("b.pdf", PDF, "application/pdf")}, headers=H).json()["id"]
    for f in os.listdir(os.path.join(os.environ["HV_DATA_DIR"], "files")):
        assert b"secret-contents" not in open(os.path.join(os.environ["HV_DATA_DIR"], "files", f), "rb").read()
    assert pat.get(f"/api/records/{rid}/file").content == PDF
    assert other.get(f"/api/records/{rid}/file").status_code == 404
    assert doc.get(f"/api/records/{rid}/file").status_code == 404
    assert make_user.admin.get(f"/api/records/{rid}/file").status_code == 403
    pat.post(f"/api/records/{rid}/shares", json={"doctor_id": did}, headers=H)
    assert doc.get(f"/api/records/{rid}/file?inline=1").content == PDF
    sid = pat.get(f"/api/records/{rid}/shares").json()[0]["id"]
    pat.delete(f"/api/shares/{sid}", headers=H)
    assert doc.get(f"/api/records/{rid}/file").status_code == 404

def test_csrf_header_required_and_no_admin_signup(make_user, new_client):
    pat, _, _ = make_user()
    assert pat.post("/api/vitals", json={"kind": "weight", "value": 60}).status_code == 403
    assert new_client().post("/api/auth/register", json={"name": "Evil Admin", "email": "e@x.com", "password": PW, "role": "admin"}).status_code == 422

def test_unapproved_doctor_cannot_sign_in(new_client):
    c = new_client()
    c.post("/api/auth/register", json={"name": "Dr Wait", "email": "wait@x.com", "password": PW, "role": "doctor", "specialty": "GP", "license_no": "9"})
    c.post("/api/auth/verify-email", json={"token": last_token("wait@x.com")})
    assert c.post("/api/auth/login", json={"email": "wait@x.com", "password": PW}).status_code == 403

def test_prescriptions_and_messages_need_a_relationship(make_user):
    pat, pid, _ = make_user("patient"); doc, did, _ = make_user("doctor")
    rx = {"patient_id": pid, "diagnosis": "Flu", "medications": [{"name": "Paracetamol", "dose": "500mg", "frequency": "TID"}]}
    assert doc.post("/api/prescriptions", json=rx, headers=H).status_code == 403
    pat.post("/api/messages", json={"recipient_id": did, "subject": "Hi", "body": "Fever"}, headers=H)
    assert doc.post("/api/prescriptions", json=rx, headers=H).status_code == 201
    assert pat.get("/api/prescriptions").json()[0]["medications"][0]["name"] == "Paracetamol"

def test_security_headers_and_health(new_client):
    c = new_client()
    r = c.get("/api/health")
    assert r.status_code == 200 and "default-src 'self'" in r.headers["content-security-policy"] and r.headers["x-content-type-options"] == "nosniff"

def test_production_refuses_weak_config(monkeypatch):
    import importlib
    monkeypatch.setenv("HV_ENV", "production")
    monkeypatch.delenv("HV_SECRET", raising=False)
    try:
        importlib.reload(config)
        raise AssertionError("should have refused")
    except RuntimeError as e:
        assert "HV_SECRET" in str(e) and "HV_SMTP_HOST" in str(e)
    finally:
        monkeypatch.delenv("HV_ENV"); importlib.reload(config)
