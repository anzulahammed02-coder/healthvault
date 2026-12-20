# HealthVault 3.0

A personal health-records vault that can also share with doctors.

- **Patients** store encrypted records, log vitals, keep an emergency card, and share a single record, or their vitals, with one doctor for a set time. Every access shows up in their Activity log.
- **Doctors** register with a licence number, confirm their email, get verified by an admin, then see only what patients share (records and/or vitals). They can add notes, issue prescriptions and message patients.
- **Admins** verify doctors and manage accounts. They can never open medical files.

Stack: FastAPI + SQLite · React + Vite · Caddy (HTTPS) · Docker.

## New in 3.0

- **Email verification.** New accounts must confirm their email before signing in. Links are single-use, expire after 24 h, and only a hash is stored. Resend is rate-limited.
- **Password reset** by emailed link (1 h, single-use). Resetting signs the account out everywhere and sends a "your password changed" notice. Changing your password in Profile signs out your other devices.
- **Doctors can see a patient's vitals,** only if that patient chose to share them, for a time they choose, read-only, revocable, and logged. Sharing a record never shares vitals, and vice versa.
- **Hardening:** database-backed rate limits on sign-in/register/reset, no account enumeration (register, forgot and resend respond identically whether or not an email exists), common-password check, CSP/HSTS and other security headers, request-size limits, generic 500 errors with server-side logging, self-hosted fonts (no third-party requests), startup refuses weak production settings.
- **Operations:** Dockerfile, Docker Compose with automatic HTTPS (Caddy), `/api/health`, online backups (`backup.py`), 19 automated tests, GitHub Actions CI, and an automatic upgrade from 2.0 databases (existing users count as verified).

## Run locally

Needs Python 3.10+ and Node 18+. In development, emails are printed in the backend terminal instead of being sent, so you can click the links without setting up SMTP.

```bash
# terminal 1: backend
cd backend
python -m venv .venv && source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python seed_demo.py                                      # optional demo users, already verified
uvicorn main:app --reload --port 8000                    # first run prints the admin login

# terminal 2: frontend
cd frontend && npm install && npm run dev                # http://localhost:5173
```

Demo logins (password `Demo1234`): `arun@demo.com` (patient); `arjun@demo.com`, `priya@demo.com`, `sneha@demo.com` (doctors).
Run the tests: `cd backend && pip install -r requirements-dev.txt && python -m pytest`

## Deploy (one small server)

1. Get a Linux server with Docker, and point a domain's DNS at it.
2. `cp .env.example .env` and fill it in: domain, the two secrets (commands are in the file), the admin password, and your SMTP details.
3. `docker compose up -d --build`. Caddy fetches the HTTPS certificate on its own. Open your domain and sign in as the admin.
4. Check `https://your-domain/api/health` returns `{"ok":true}`.

In production the app **will not start** unless `HV_SECRET`, `HV_MASTER_KEY`, `HV_SMTP_HOST` and an `https://` `HV_APP_URL` are set.

### Backups (do this before real use)

```bash
docker compose exec app python backup.py /data/backups --keep 14    # database + encrypted files
```
Schedule it daily (cron), then copy `/data/backups` off the server. Backups deliberately exclude your secrets, so store `HV_MASTER_KEY` and `HV_SECRET` in a password manager. **If `HV_MASTER_KEY` is lost, every stored file is unrecoverable.**
To restore: stop the app, extract the archive into the data volume (`healthvault.db` and `files/`), start it again, and open a record to confirm.

## Be honest about what this is

This is a hardened, deployable foundation for a small clinic or a personal/family vault. It is **not** a certified medical system, and it has not had an independent security audit or penetration test. Before real patients use it:

1. **Compliance review.** In India that means the DPDP Act 2023 (consent, deletion, breach notification, grievance contact); elsewhere HIPAA or GDPR. Get legal advice, and publish a privacy policy and terms.
2. **Encryption model.** Files are encrypted at rest with a server-held key. The server can read them while serving them. This is not end-to-end encryption, so don't market it as such.
3. **Scale.** SQLite on one server handles a clinic comfortably. For many thousands of users or several servers, move to PostgreSQL and object storage.
4. **Not included yet:** two-factor sign-in (strongly recommended for doctors and admins), change-email flow, and monitoring/alerting (point an uptime checker at `/api/health` and ship container logs somewhere).
5. **Doctor verification is manual.** Check each licence number against your medical council's register before approving.
6. **Disaster plan.** Test a restore at least once.

## Layout

```
backend/    main.py (routes) · auth.py · crypto.py · db.py · config.py · mailer.py · tokens.py · ratelimit.py
            backup.py · seed_demo.py · tests/
frontend/   src/pages · src/components · src/styles.css
Dockerfile · docker-compose.yml · Caddyfile · .env.example · .github/workflows/ci.yml
```
