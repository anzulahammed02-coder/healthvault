"""SQLite database layer (stdlib only)."""
import os, sqlite3
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.getenv("HV_DATA_DIR", os.path.join(BASE_DIR, "data"))
STORAGE_DIR = os.path.join(DATA_DIR, "files")
DB_PATH = os.path.join(DATA_DIR, "healthvault.db")
os.makedirs(STORAGE_DIR, exist_ok=True)

SCHEMA = """
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, pw_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('patient','doctor','admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','pending','disabled')),
  specialty TEXT, license_no TEXT, phone TEXT, dob TEXT, blood_group TEXT,
  allergies TEXT, conditions TEXT, emergency_name TEXT, emergency_phone TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT,
  email_verified INTEGER NOT NULL DEFAULT 0, token_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS records(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, category TEXT NOT NULL, notes TEXT,
  original_name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
  file_key TEXT NOT NULL, record_date TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shares(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  record_id INTEGER NOT NULL REFERENCES records(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT, created_at TEXT NOT NULL, revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS notes(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  record_id INTEGER, content TEXT NOT NULL,
  visible_to_patient INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS prescriptions(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  patient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  diagnosis TEXT NOT NULL, medications TEXT NOT NULL, instructions TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject TEXT NOT NULL, body TEXT NOT NULL, read_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS vitals(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, value REAL NOT NULL, value2 REAL, unit TEXT NOT NULL,
  measured_at TEXT NOT NULL, note TEXT
);
CREATE TABLE IF NOT EXISTS audit(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER, subject_id INTEGER, action TEXT NOT NULL,
  detail TEXT, ip TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS vitals_shares(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doctor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT, created_at TEXT NOT NULL, revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS tokens(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL, used_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ratelimit(key TEXT NOT NULL, ts REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_ratelimit ON ratelimit(key, ts);
CREATE INDEX IF NOT EXISTS ix_vshares ON vitals_shares(doctor_id, patient_id);
CREATE INDEX IF NOT EXISTS ix_records_owner ON records(owner_id);
CREATE INDEX IF NOT EXISTS ix_shares_doc ON shares(doctor_id, patient_id);
CREATE INDEX IF NOT EXISTS ix_vitals_user ON vitals(user_id, kind, measured_at);
CREATE INDEX IF NOT EXISTS ix_audit_subject ON audit(subject_id, actor_id);
"""

def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")

def connect() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=15, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA journal_mode=WAL")
    return conn

def init_db():
    with connect() as c:
        c.executescript(SCHEMA)
        # Upgrade databases created by version 2.0 (accounts that already exist are treated as verified).
        cols = {r["name"] for r in c.execute("PRAGMA table_info(users)")}
        if "email_verified" not in cols:
            c.execute("ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0")
            c.execute("UPDATE users SET email_verified=1")
        if "token_version" not in cols:
            c.execute("ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0")

def get_db():
    conn = connect()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

def audit(conn, actor_id, action, detail="", subject_id=None, ip=None):
    conn.execute(
        "INSERT INTO audit(actor_id,subject_id,action,detail,ip,created_at) VALUES(?,?,?,?,?,?)",
        (actor_id, subject_id, action, detail[:300], ip, now()),
    )
