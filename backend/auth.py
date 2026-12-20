"""Password hashing, JWT session cookies, role guards."""
import os, hmac, hashlib, secrets
from datetime import datetime, timedelta, timezone
import jwt
from fastapi import Depends, HTTPException, Request
import config  # noqa: F401  (validates production settings first)
from db import get_db, DATA_DIR

COOKIE = "hv_session"
TOKEN_HOURS = 8

def _secret() -> str:
    env = os.getenv("HV_SECRET")
    if env:
        return env
    path = os.path.join(DATA_DIR, ".jwt_secret")
    if os.path.exists(path):
        return open(path).read().strip()
    s = secrets.token_hex(32)
    with open(path, "w") as f:
        f.write(s)
    os.chmod(path, 0o600)
    return s

SECRET = _secret()

def hash_password(pw: str) -> str:
    salt = os.urandom(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${h.hex()}"

def verify_password(pw: str, stored: str) -> bool:
    try:
        _, salt, h = stored.split("$")
        calc = hashlib.scrypt(pw.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1, dklen=32)
        return hmac.compare_digest(calc.hex(), h)
    except Exception:
        return False

COMMON = {"password", "password1", "password123", "passw0rd", "12345678", "123456789", "1234567890", "qwerty123",
          "qwertyuiop", "iloveyou1", "admin123", "welcome1", "letmein1", "abc12345", "changeme1", "healthvault1"}

def password_problem(pw: str, email: str = ""):
    """Returns a message if the password is unacceptable, else None."""
    if len(pw) < 8:
        return "Password must be at least 8 characters."
    if not (any(c.isalpha() for c in pw) and any(c.isdigit() for c in pw)):
        return "Password needs at least one letter and one number."
    if pw.lower() in COMMON or (email and pw.lower() == email.lower()):
        return "That password is too easy to guess. Choose another."
    return None

def make_token(user_id: int, version: int = 0) -> str:
    exp = datetime.now(timezone.utc) + timedelta(hours=TOKEN_HOURS)
    return jwt.encode({"sub": str(user_id), "tv": version, "exp": exp}, SECRET, algorithm="HS256")

def current_user(request: Request, conn=Depends(get_db)):
    token = request.cookies.get(COOKIE)
    if not token:
        h = request.headers.get("authorization", "")
        token = h[7:] if h.lower().startswith("bearer ") else None
    if not token:
        raise HTTPException(401, "Please sign in.")
    # CSRF guard: state-changing calls must carry a custom header (blocked cross-site by CORS)
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.headers.get("x-hv") != "1":
        raise HTTPException(403, "Missing request header.")
    try:
        payload = jwt.decode(token, SECRET, algorithms=["HS256"])
        uid, tv = int(payload["sub"]), payload.get("tv", 0)
    except Exception:
        raise HTTPException(401, "Session expired. Please sign in again.")
    u = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if not u or u["status"] != "active" or u["token_version"] != tv:
        raise HTTPException(401, "Session expired. Please sign in again.")
    return dict(u)

def require(*roles):
    def dep(user=Depends(current_user)):
        if user["role"] not in roles:
            raise HTTPException(403, "You don't have access to this.")
        return user
    return dep
