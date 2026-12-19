"""Exercise the app's first-write backup and restore only in a temporary directory."""
from pathlib import Path
import os
import shutil
import sqlite3
import sys
import tempfile
from contextlib import closing

ROOT = Path(__file__).resolve().parents[1]


def main():
    os.environ["DB_BACKEND"] = "sqlite"
    sys.path.insert(0, str(ROOT))
    import db_write

    with tempfile.TemporaryDirectory() as folder:
        target = Path(folder) / "books.db"
        # Include committed WAL transactions if the source is in use.
        with closing(sqlite3.connect((ROOT / "books.db").as_uri() + "?mode=ro", uri=True)) as src:
            with closing(sqlite3.connect(target)) as dest:
                src.backup(dest)
                dest.execute("PRAGMA journal_mode=DELETE")
                before = list(dest.iterdump())
        db_write.DB = str(target)
        db_write._backed_up_this_session = False
        db_write._backup_once()
        backup, = (target.parent / "backups").glob("books.db.backup-*")
        # Simulate losing the temporary working file, never the original.
        target.rename(target.with_suffix(".lost"))
        shutil.copy2(backup, target)
        with closing(sqlite3.connect(target.as_uri() + "?mode=ro", uri=True)) as restored:
            if restored.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise RuntimeError("Restored SQLite integrity check failed")
            if list(restored.iterdump()) != before:
                raise RuntimeError("Restored schema or data differs")
            tables = restored.execute("SELECT count(*) FROM sqlite_master WHERE type='table'").fetchone()[0]
            print(f"Restored {tables} tables. Integrity, schema and data match.")


if __name__ == "__main__":
    main()
