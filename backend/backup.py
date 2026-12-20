"""Back up the database and encrypted files.

    python backup.py [destination_dir] [--keep 14]

Uses SQLite's online backup API, so it is safe to run while the app is serving requests.
Secrets (.master_key, .jwt_secret, HV_MASTER_KEY) are deliberately NOT included: keep them somewhere else,
otherwise a stolen backup would contain both the locks and the keys.
"""
import os, sqlite3, sys, tarfile, tempfile
from datetime import datetime
from db import DB_PATH, DATA_DIR, STORAGE_DIR

def main():
    args = sys.argv[1:]
    keep = int(args[args.index("--keep") + 1]) if "--keep" in args else 14
    dest = next((a for i, a in enumerate(args) if not a.startswith("--") and (i == 0 or args[i - 1] != "--keep")), os.path.join(DATA_DIR, "backups"))
    os.makedirs(dest, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out = os.path.join(dest, f"healthvault-{stamp}.tar.gz")
    with tempfile.TemporaryDirectory() as tmp:
        snap = os.path.join(tmp, "healthvault.db")
        src, dst = sqlite3.connect(DB_PATH), sqlite3.connect(snap)
        with dst:
            src.backup(dst)
        src.close(); dst.close()
        with tarfile.open(out, "w:gz") as tar:
            tar.add(snap, arcname="healthvault.db")
            if os.path.isdir(STORAGE_DIR):
                tar.add(STORAGE_DIR, arcname="files")
    os.chmod(out, 0o600)
    old = sorted(f for f in os.listdir(dest) if f.startswith("healthvault-") and f.endswith(".tar.gz"))[:-keep]
    for f in old:
        os.remove(os.path.join(dest, f))
    print(f"Backup written: {out}  (kept the newest {keep}; removed {len(old)})")

if __name__ == "__main__":
    main()
