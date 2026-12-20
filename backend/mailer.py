"""Outgoing email. Real SMTP when HV_SMTP_HOST is set; otherwise (development only) emails are logged and kept in OUTBOX."""
import logging, smtplib, ssl
from email.message import EmailMessage
import config

log = logging.getLogger("healthvault.mail")
OUTBOX: list[dict] = []   # development/tests only

def send(to: str, subject: str, text: str) -> None:
    """Never raises: a mail failure must not break the request that triggered it."""
    if not config.SMTP_HOST:
        OUTBOX.append({"to": to, "subject": subject, "text": text})
        del OUTBOX[:-50]
        log.info("DEV EMAIL (not sent) to=%s subject=%s\n%s", to, subject, text)
        return
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = config.SMTP_FROM, to, subject
    msg.set_content(text)
    try:
        ctx = ssl.create_default_context()
        smtp = (smtplib.SMTP_SSL(config.SMTP_HOST, config.SMTP_PORT, timeout=15, context=ctx) if config.SMTP_SSL
                else smtplib.SMTP(config.SMTP_HOST, config.SMTP_PORT, timeout=15))
        with smtp:
            if not config.SMTP_SSL:
                smtp.starttls(context=ctx)
            if config.SMTP_USER:
                smtp.login(config.SMTP_USER, config.SMTP_PASSWORD or "")
            smtp.send_message(msg)
    except Exception:
        log.exception("Could not send email to %s", to)

def link(path: str, token: str) -> str:
    return f"{config.APP_URL}{path}?token={token}"

def verify_text(name: str, url: str) -> str:
    return (f"Hi {name},\n\nConfirm your email address to finish setting up HealthVault:\n\n{url}\n\n"
            "This link works once and expires in 24 hours. If you didn't create an account, you can ignore this email.")

def reset_text(name: str, url: str) -> str:
    return (f"Hi {name},\n\nWe received a request to reset your HealthVault password. Choose a new one here:\n\n{url}\n\n"
            "This link works once and expires in 1 hour. If you didn't ask for this, ignore this email — your password hasn't changed.")

def exists_text(name: str, url: str) -> str:
    return (f"Hi {name},\n\nSomeone tried to create a HealthVault account with this email address, but you already have one.\n\n"
            f"If it was you, sign in or reset your password at {url}\nIf it wasn't, you can ignore this email.")

def changed_text(name: str) -> str:
    return (f"Hi {name},\n\nYour HealthVault password was just changed, and you were signed out everywhere. "
            "If this wasn't you, reset your password immediately and contact your administrator.")
