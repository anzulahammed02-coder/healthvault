"""AES-256-GCM encryption of stored files (server-side, at rest)."""
import os, base64, secrets
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import config  # noqa: F401
from db import DATA_DIR, STORAGE_DIR

def _load_key() -> bytes:
    env = os.getenv("HV_MASTER_KEY")
    if env:
        key = base64.urlsafe_b64decode(env)
    else:
        path = os.path.join(DATA_DIR, ".master_key")
        if os.path.exists(path):
            key = base64.urlsafe_b64decode(open(path).read().strip())
        else:
            key = AESGCM.generate_key(bit_length=256)
            with open(path, "w") as f:
                f.write(base64.urlsafe_b64encode(key).decode())
            os.chmod(path, 0o600)
    if len(key) != 32:
        raise RuntimeError("HV_MASTER_KEY must decode to 32 bytes")
    return key

_aes = AESGCM(_load_key())

def store_file(data: bytes) -> str:
    """Encrypt and write; returns the opaque storage key."""
    key = secrets.token_hex(16)
    nonce = os.urandom(12)
    blob = nonce + _aes.encrypt(nonce, data, key.encode())  # key bound as AAD
    with open(os.path.join(STORAGE_DIR, key + ".enc"), "wb") as f:
        f.write(blob)
    return key

def read_file(key: str) -> bytes:
    with open(os.path.join(STORAGE_DIR, key + ".enc"), "rb") as f:
        blob = f.read()
    return _aes.decrypt(blob[:12], blob[12:], key.encode())

def delete_file(key: str):
    try:
        os.remove(os.path.join(STORAGE_DIR, key + ".enc"))
    except FileNotFoundError:
        pass
