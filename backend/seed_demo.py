"""Optional: python seed_demo.py — adds 3 verified doctors, a demo patient, and sample vitals."""
import random
from datetime import datetime, timedelta, timezone
from auth import hash_password
from db import connect, init_db, now

init_db()
PW = "Demo1234"
with connect() as c:
    def add(name, email, role, **kw):
        if c.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone():
            return
        cols = ["name","email","pw_hash","role","status","email_verified","created_at"] + list(kw)
        c.execute(f"INSERT INTO users({','.join(cols)}) VALUES({','.join('?'*len(cols))})",
                  (name, email, hash_password(PW), role, "active", 1, now(), *kw.values()))
    add("Dr. Priya Nair", "priya@demo.com", "doctor", specialty="Cardiologist", license_no="KMC-48211")
    add("Dr. Arjun Menon", "arjun@demo.com", "doctor", specialty="General physician", license_no="KMC-39820")
    add("Dr. Sneha Pillai", "sneha@demo.com", "doctor", specialty="Radiologist", license_no="KMC-51377")
    add("Arun Kumar", "arun@demo.com", "patient", dob="1990-05-14", blood_group="B+", allergies="Penicillin",
        conditions="Type 2 diabetes", emergency_name="Latha Kumar", emergency_phone="+91 98470 12345", phone="+91 90000 11111")
    uid = c.execute("SELECT id FROM users WHERE email='arun@demo.com'").fetchone()[0]
    if not c.execute("SELECT 1 FROM vitals WHERE user_id=?", (uid,)).fetchone():
        random.seed(4)
        for d in range(30, -1, -2):
            t = (datetime.now(timezone.utc) - timedelta(days=d)).isoformat(timespec="seconds")
            c.execute("INSERT INTO vitals(user_id,kind,value,value2,unit,measured_at) VALUES(?,?,?,?,?,?)", (uid,"bp",random.randint(118,138),random.randint(76,88),"mmHg",t))
            c.execute("INSERT INTO vitals(user_id,kind,value,unit,measured_at) VALUES(?,?,?,?,?)", (uid,"glucose",random.randint(98,148),"mg/dL",t))
            c.execute("INSERT INTO vitals(user_id,kind,value,unit,measured_at) VALUES(?,?,?,?,?)", (uid,"weight",round(78-d*0.03+random.random(),1),"kg",t))
print("Demo data ready. Logins (password Demo1234): arun@demo.com (patient), priya@demo.com / arjun@demo.com / sneha@demo.com (doctors)")
