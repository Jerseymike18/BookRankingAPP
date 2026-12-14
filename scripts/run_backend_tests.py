#!/usr/bin/env python3
"""Run every backend test (the top-level test_*.py scripts) and report one table.

Each test is a standalone script that prints [PASS]/[FAIL] lines and exits
non-zero on failure, so this runs each in its own process from the project root
(isolating the module-level state they patch) and collects the results.

    python3 scripts/run_backend_tests.py              # all of them
    python3 scripts/run_backend_tests.py engine cold  # only names containing a word
    python3 scripts/run_backend_tests.py --jobs 4     # in parallel

Exit status: 0 when every test passed or was skipped, 1 otherwise.

A test that cannot run in this environment (e.g. it needs apikey.txt or an
optional LLM dependency) exits with SKIP_EXIT (77) after printing why — it is
reported as SKIP, never as a pass. CI runs this in .github/workflows/backend-tests.yml.
"""
import argparse
import glob
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP_EXIT = 77
TIMEOUT_S = 600
_PASS = re.compile(r"\[PASS\]")
_FAIL = re.compile(r"\[FAIL\]")


def run_one(path):
    name = os.path.basename(path)
    t0 = time.time()
    try:
        p = subprocess.run([sys.executable, name], cwd=ROOT, capture_output=True,
                           text=True, timeout=TIMEOUT_S)
        out, rc = p.stdout + p.stderr, p.returncode
    except subprocess.TimeoutExpired as e:
        out = ((e.stdout or b"").decode(errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or ""))
        out += f"\n[runner] TIMEOUT after {TIMEOUT_S}s"
        rc = -1
    status = "SKIP" if rc == SKIP_EXIT else ("ok" if rc == 0 else "FAIL")
    return {"name": name, "rc": rc, "status": status, "secs": time.time() - t0,
            "passed": len(_PASS.findall(out)), "failed": len(_FAIL.findall(out)), "out": out}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("filters", nargs="*", help="only tests whose name contains one of these")
    ap.add_argument("--jobs", "-j", type=int, default=1, help="tests to run at once (default 1)")
    ap.add_argument("--tail", type=int, default=40, help="output lines shown per failing test")
    args = ap.parse_args(argv)

    tests = sorted(glob.glob(os.path.join(ROOT, "test_*.py")))
    if args.filters:
        tests = [t for t in tests if any(f in os.path.basename(t) for f in args.filters)]
    if not tests:
        print("no tests matched")
        return 1

    with ThreadPoolExecutor(max_workers=max(1, args.jobs)) as ex:
        results = list(ex.map(run_one, tests))

    width = max(len(r["name"]) for r in results)
    print(f"\n{'test'.ljust(width)}  status  checks        time")
    for r in results:
        checks = f"{r['passed']} pass" + (f", {r['failed']} fail" if r["failed"] else "")
        print(f"{r['name'].ljust(width)}  {r['status']:<6}  {checks:<12}  {r['secs']:5.1f}s")

    bad = [r for r in results if r["status"] == "FAIL"]
    skipped = [r for r in results if r["status"] == "SKIP"]
    for r in skipped:
        reason = next((l for l in r["out"].splitlines() if "SKIP" in l), "").strip()
        print(f"\nSKIP {r['name']}: {reason or '(no reason printed)'}")
    for r in bad:
        print(f"\n{'=' * 70}\nFAIL {r['name']} (exit {r['rc']}) — last {args.tail} lines:\n{'-' * 70}")
        print("\n".join(r["out"].rstrip().splitlines()[-args.tail:]))

    n_ok = len(results) - len(bad) - len(skipped)
    print(f"\n{n_ok} passed, {len(bad)} failed, {len(skipped)} skipped "
          f"({sum(r['passed'] for r in results)} checks)")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
