"""Central configuration. In production (HV_ENV=production) missing or weak settings stop the app at startup."""
import os

ENV = os.getenv("HV_ENV", "development").lower()
PROD = ENV == "production"
APP_URL = os.getenv("HV_APP_URL", "http://localhost:5173").rstrip("/")   # used in email links
SMTP_HOST = os.getenv("HV_SMTP_HOST")
SMTP_PORT = int(os.getenv("HV_SMTP_PORT", "587"))
SMTP_USER = os.getenv("HV_SMTP_USER")
SMTP_PASSWORD = os.getenv("HV_SMTP_PASSWORD")
SMTP_FROM = os.getenv("HV_SMTP_FROM", "HealthVault <no-reply@localhost>")
SMTP_SSL = os.getenv("HV_SMTP_SSL") == "1"          # 1 = implicit TLS (port 465); default is STARTTLS
COOKIE_SECURE = os.getenv("HV_COOKIE_SECURE", "1" if PROD else "0") == "1"
RATE_LIMIT_OFF = os.getenv("HV_RATE_LIMIT_OFF") == "1"   # tests only

def validate():
    if not PROD:
        return
    problems = []
    if len(os.getenv("HV_SECRET", "")) < 32:
        problems.append("HV_SECRET must be set to a random string of at least 32 characters")
    if not os.getenv("HV_MASTER_KEY"):
        problems.append("HV_MASTER_KEY must be set (files cannot be decrypted without it)")
    if not SMTP_HOST:
        problems.append("HV_SMTP_HOST must be set so verification and reset emails can be sent")
    if not APP_URL.startswith("https://"):
        problems.append("HV_APP_URL must be your public https:// address")
    if not COOKIE_SECURE:
        problems.append("HV_COOKIE_SECURE must be 1 in production")
    if problems:
        raise RuntimeError("Refusing to start in production:\n  - " + "\n  - ".join(problems))

validate()
