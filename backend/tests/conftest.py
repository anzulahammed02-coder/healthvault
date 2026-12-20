import os, re, sys, tempfile
os.environ["HV_DATA_DIR"] = tempfile.mkdtemp()
os.environ["HV_ADMIN_PASSWORD"] = "Admin12345"
os.environ["HV_RATE_LIMIT_OFF"] = "1"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from fastapi.testclient import TestClient
import main, mailer

H = {"X-HV": "1"}
PW = "Passw0rdX"

@pytest.fixture(scope="session", autouse=True)
def _startup():
    with TestClient(main.app):
        yield

@pytest.fixture
def new_client():
    return lambda: TestClient(main.app)

def last_token(email):
    for m in reversed(mailer.OUTBOX):
        if m["to"] == email:
            return re.search(r"token=([\w-]+)", m["text"]).group(1)
    raise AssertionError(f"no email for {email}")

@pytest.fixture
def make_user(new_client):
    """Registers, verifies email and (for doctors) approves; returns a signed-in client and the user's id."""
    admin = new_client()
    assert admin.post("/api/auth/login", json={"email": "admin@healthvault.local", "password": "Admin12345"}).status_code == 200
    counter = {"n": 0}
    def make(role="patient", name=None, signed_in=True):
        counter["n"] += 1
        email = f"{role}{counter['n']}-{os.urandom(3).hex()}@x.com"
        c = new_client()
        body = {"name": name or f"{role.title()} {counter['n']}", "email": email, "password": PW, "role": role}
        if role == "doctor":
            body |= {"specialty": "GP", "license_no": "L1"}
        assert c.post("/api/auth/register", json=body).status_code == 201
        assert c.post("/api/auth/verify-email", json={"token": last_token(email)}).status_code == 200
        if role == "doctor":
            pend = admin.get("/api/dashboard").json()["pending"]
            uid = next(p["id"] for p in pend if p["email"] == email)
            assert admin.put(f"/api/admin/users/{uid}", json={"status": "active"}, headers=H).status_code == 200
        if signed_in:
            r = c.post("/api/auth/login", json={"email": email, "password": PW})
            assert r.status_code == 200, r.text
            return c, r.json()["id"], email
        return c, None, email
    make.admin = admin
    return make
