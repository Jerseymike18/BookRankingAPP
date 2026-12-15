"""Guard: no SQL joins two tables on user_id.

On the hosted Postgres the older tables store user_id as uuid and the newer
ones (book_dnf, reading_dates, …) as text, and `uuid = text` is an error there
— SQLite doesn't care, so local tests can't catch it. It took down the DNF
page and the Stats Reading panel (2026-12-14). Bind each table's user_id to
the request's parameter instead (`r.user_id=?`)."""
import pathlib
import re
import sys

PAT = re.compile(r"\b\w+\.user_id\s*=\s*\w+\.user_id\b")
ROOT = pathlib.Path(__file__).resolve().parent
FILES = [ROOT / "db_write.py", ROOT / "db_backend.py", *sorted((ROOT / "backend").rglob("*.py"))]


def main() -> int:
    bad = []
    for f in FILES:
        for i, line in enumerate(f.read_text().splitlines(), 1):
            if PAT.search(line):
                bad.append(f"{f.relative_to(ROOT)}:{i}: {line.strip()}")
    print("NO USER_ID JOINS — uuid vs text on Postgres")
    if bad:
        for b in bad:
            print(f"  [FAIL] {b}")
        return 1
    print(f"  [PASS] {len(FILES)} files scanned, no table joined on user_id")
    print("  ALL 1 USER-ID-JOIN CHECKS PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
