"""Small database-backed rate limiter (works across several server processes)."""
import time
from fastapi import HTTPException
import config

def hit(conn, key: str, limit: int, window_s: int):
    if config.RATE_LIMIT_OFF:
        return
    t = time.time()
    conn.execute("DELETE FROM ratelimit WHERE key=? AND ts<?", (key, t - window_s))
    n = conn.execute("SELECT COUNT(*) FROM ratelimit WHERE key=?", (key,)).fetchone()[0]
    if n >= limit:
        conn.commit()
        raise HTTPException(429, "Too many attempts. Please wait a few minutes and try again.")
    conn.execute("INSERT INTO ratelimit(key,ts) VALUES(?,?)", (key, t))
    conn.commit()
