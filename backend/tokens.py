"""Single-use email tokens (verify / reset). Only a SHA-256 hash is stored, so a database leak can't be replayed."""
import hashlib, secrets
from datetime import datetime, timedelta, timezone
from db import now

TTL = {"verify": timedelta(hours=24), "reset": timedelta(hours=1)}

def _hash(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()

def create(conn, user_id: int, kind: str) -> str:
    t = now()
    conn.execute("UPDATE tokens SET used_at=? WHERE user_id=? AND kind=? AND used_at IS NULL", (t, user_id, kind))
    conn.execute("DELETE FROM tokens WHERE expires_at < ?", (t,))
    raw = secrets.token_urlsafe(32)
    exp = (datetime.now(timezone.utc) + TTL[kind]).isoformat(timespec="seconds")
    conn.execute("INSERT INTO tokens(user_id,kind,token_hash,expires_at,created_at) VALUES(?,?,?,?,?)",
                 (user_id, kind, _hash(raw), exp, t))
    return raw

def consume(conn, raw: str, kind: str):
    """Returns the user id and marks the token used, or None if invalid/expired/already used."""
    row = conn.execute("SELECT * FROM tokens WHERE token_hash=? AND kind=?", (_hash(raw), kind)).fetchone()
    if not row or row["used_at"] or row["expires_at"] < now():
        return None
    cur = conn.execute("UPDATE tokens SET used_at=? WHERE id=? AND used_at IS NULL", (now(), row["id"]))
    return row["user_id"] if cur.rowcount == 1 else None
