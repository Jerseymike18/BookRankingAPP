"""Short-lived status shared by workers on one host. The ledger owns scores."""
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import time


def _path():
    if os.name == "nt":
        # Windows temp is user-specific. Never use kill(0) to probe Windows PIDs.
        return Path(tempfile.gettempdir()) / "ledger-review-status.sqlite"
    directory = Path(tempfile.gettempdir()) / f"ledger-reviews-{os.getuid()}"
    directory.mkdir(mode=0o700, exist_ok=True)
    if directory.is_symlink() or directory.stat().st_uid != os.getuid() or directory.stat().st_mode & 0o077:
        raise OSError("Unsafe status directory")
    return directory / "status.sqlite"


def _id(key):
    return hashlib.sha256(json.dumps(key).encode()).hexdigest()


def record(key, result):
    try:
        with closing(sqlite3.connect(_path(), timeout=0.1)) as db, db:
            db.execute("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, owner INTEGER, stamp REAL, result TEXT)")
            db.execute("INSERT OR REPLACE INTO jobs VALUES (?, ?, ?, ?)",
                       (_id(key), os.getpid(), time.time(), json.dumps(result)))
            db.execute("DELETE FROM jobs WHERE stamp < ? OR rowid IN "
                       "(SELECT rowid FROM jobs ORDER BY rowid DESC LIMIT -1 OFFSET 512)",
                       (time.time() - 900,))
        return True
    except (OSError, sqlite3.Error, TypeError, AttributeError):
        return False


def lookup(key):
    try:
        with closing(sqlite3.connect(_path(), timeout=0.1)) as db:
            row = db.execute("SELECT owner, result FROM jobs WHERE id=? AND stamp>=?",
                             (_id(key), time.time() - 900)).fetchone()
        if row:
            owner, raw = row
            result = json.loads(raw)
            if result["status"] == "queued" and os.name == "posix":
                try:
                    os.kill(owner, 0)
                except ProcessLookupError:
                    return {"status": "unavailable"}
            return result
    except (OSError, sqlite3.Error, ValueError, AttributeError):
        pass
    return {"status": "unknown"}
