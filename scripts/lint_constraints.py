#!/usr/bin/env python3
"""
scripts/lint_constraints.py — deterministic, zero-LLM hard-constraint linter.

Enforces the CLAUDE.md HARD CONSTRAINTS mechanically. Operates on a diff range
(default: staged changes; --range A..B for CI) plus whole-tree greps where the
constraint is global. Modeled on scripts/lint_data.py: same Finding shape, same
ERROR/WARN severities, same lint()/print_report()/main(argv) split, same --json,
same sys.exit(main()).

Read-only over source files. It never imports the engine, never writes books.db,
spends no API. It is wired into scripts/hooks/pre-commit (staged diff) BEFORE the
snapshot regeneration, so a hard-constraint violation blocks the commit early.

Checks:
  1 engine-immutable  diff touches predict_engine/db_loader/views/nonfiction_engine  ERROR*
  2 write-path        mutating SQL in a .py outside the sanctioned write path        ERROR
  3 resid-ci-guard    a resid_sd-derived CI on a SERVED surface (the reg. guard)     ERROR
  4 showcase-env      NEXT_PUBLIC_SUPABASE reachable from a STATIC_DATA build path    ERROR
  5 export-coupling   a new backend response key with no export_static_data.py entry  WARN
  6 design-tokens     a NEW hex color literal in frontend/ outside globals.css        WARN
  8 backtest-stale     validation/ describes an engine that has since changed         WARN
  7 secrets           apikey.txt/apikey.py or an sk-ant-… key in the diff             ERROR
  9 engine-db-readonly  an engine file commits, runs executescript, creates/drops a
                      table, or opens the DB with mode=rw                            ERROR
 10 deltatracker-unwired  the retired component_corrections (DeltaTracker) layer read
                      or imported on the prediction path                             ERROR
 11 series-signal-off the within-series signal switched on by default             ERROR

  * ERROR unless the commit-message body carries an `engine-change: <reason>`
    marker (the deliberate escape hatch — a sanctioned engine change is possible
    but never accidental). The marker must carry an actual reason; a bare
    `engine-change:` does not count, and one parked in a '#' template comment does
    not either, since git strips those from the final message.

    WHERE THE MARKER IS READ FROM — this is timing-sensitive. Git runs pre-commit
    BEFORE it writes .git/COMMIT_EDITMSG, so at pre-commit time that file still
    holds the PREVIOUS commit's message: the marker for the commit being made is
    literally unreadable there, and with `git commit -m/-F` it never appears at
    all. Reading it there checked the wrong text and refused every sanctioned
    change. So the check is SPLIT:
      * pre-commit runs `--defer-engine`  → engine edits reported as a WARN
      * commit-msg runs `--engine-only --message-file "$1"` → the real gate, on
        the real message, which git passes as $1
      * --range mode (CI) reads the range's commit logs, which are already final
      * LINT_CONSTRAINTS_ALLOW_ENGINE=1 overrides in any of them
    pre-commit only defers when scripts/hooks/commit-msg is actually installed, so
    an older hook set still fails closed rather than silently skipping the check.

SCOPING NOTES (why the ERROR checks pass clean on HEAD — see also the brief):
  * Check 2 exempts db_write.py, db_backend.py, migrate_*.py, backfill_*.py,
    test_*.py, and everything under scripts/ (mirrors lint_data.py's own posture:
    read-only SELECT is unrestricted; the fixtures in test_*.py legitimately
    DELETE from a scratch DB).
  * Check 3 is NOT "any resid_sd on a served surface" — resid_sd is a legitimate,
    CLAUDE.md-sanctioned calibration DIAGNOSTIC (served as a bare `resid_sd` key /
    shown on the calibration + methodology pages). The ERROR is the reintroduced
    resid_sd-derived *interval*: a `1.645`+`resid_sd` computation, or a `resid_sd`
    paired with 90%/95%-CI language, on a served backend file (backend/**.py:
    main.py, core.py, routers/*) or a frontend source file.
    Comments and generated trees (frontend/public, frontend/.next) are ignored.
  * Check 9 complements check 2 for the four engine files only. Check 2 already
    flags mutating SQL there (they are not write-exempt); 9 adds the write calls
    that carry no SQL verb. The engine reads through db_backend.connect with
    mode=ro, so none of these appear in it today.
  * Check 10 scopes to the prediction path: every top-level .py and backend/**.py,
    minus db_write.py (which owns the table), walkforward.py (which reads the
    retired layer's active version into its meta header only, to document that
    it enters no variant) and test_/migrate_/backfill_ files. It matches code
    that USES the layer, not prose about it: an uppercase SQL FROM/JOIN against
    component_corrections, a call to db_write.get_active_corrections, or an
    import or construction of DeltaTracker. A docstring line that literally
    contains "FROM component_corrections" would be a false positive; reword it.
  * Check 11 guards a feature that is not in the tree. The within-series signal
    (series_signal.py, commit 4b579b0) tested NEGATIVE and was never merged; its
    switch was correct_and_predict's keyword `series_mode`, default None. Same
    scope as check 10. It fires on a non-None series_mode default or call
    ("level"/"trajectory"/"both"), or a SERIES_SIGNAL/SERIES_MODE/SERIES_TREND
    constant or environment default that is truthy. Analysis code that turns
    the signal on belongs under experiments/, which is out of scope.

Usage:
    python3 scripts/lint_constraints.py                 # staged diff
    python3 scripts/lint_constraints.py --defer-engine  # pre-commit
    python3 scripts/lint_constraints.py --engine-only --message-file "$1"   # commit-msg
    python3 scripts/lint_constraints.py --range main..HEAD
    python3 scripts/lint_constraints.py --all           # whole tree, global checks only
    python3 scripts/lint_constraints.py --json
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from collections import namedtuple
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Same 4-field shape as lint_data.Finding; `table` holds the check id.
Finding = namedtuple("Finding", "level table title message")

ENGINE_FILES = {"predict_engine.py", "db_loader.py", "views.py", "nonfiction_engine.py"}


def _is_served_py(path: str) -> bool:
    """Any served backend module: main.py, core.py and backend/routers/*.py."""
    return path.startswith("backend/") and path.endswith(".py")
EXPORT_SCRIPT = "scripts/export_static_data.py"
GLOBALS_CSS = "frontend/app/globals.css"
SECRET_FILES = {"apikey.txt", "apikey.py"}

# Binary / generated extensions we never scan for secrets or content.
_SKIP_EXT = (".db", ".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp", ".woff",
             ".woff2", ".ttf", ".otf", ".pdf", ".xlsx", ".zip", ".lock")

_SQL_MUTATE = re.compile(
    r"\b(INSERT\s+INTO|UPDATE\s+[A-Za-z_.\"'`]+\s+SET|DELETE\s+FROM|ALTER\s+TABLE)\b",
    re.I)
# Check 9: DB writes that carry no SQL verb (check 2 covers INSERT/UPDATE/DELETE).
_ENGINE_DB_WRITE = re.compile(
    r"\.executescript\s*\(|\.commit\s*\(\s*\)|\b(?:CREATE|DROP)\s+TABLE\b|\bmode=rw")
# Check 10: code that uses the retired DeltaTracker layer (case-sensitive on
# purpose: SQL here is uppercase, prose saying "read from …" is not).
_DELTATRACKER_USE = re.compile(
    r"\b(?:FROM|JOIN)\s+[\"'`]?component_corrections\b"
    r"|\bget_active_corrections\s*\("
    r"|\bimport\b[^\n]*\bDeltaTracker\b"
    r"|\bDeltaTracker\s*\(")
# Check 11: the within-series signal switched on.
_SERIES_ON_VALUE = r"[\"'](?:level|trajectory|both|1|on|true|yes)[\"']"
_SERIES_SIGNAL_ON = re.compile(
    r"\bseries_mode\s*=\s*[\"'](?:level|trajectory|both)[\"']"
    r"|\b[A-Z_]*SERIES_(?:SIGNAL|MODE|TREND)[A-Z_]*\s*=\s*(?:True\b|1\b|"
    + _SERIES_ON_VALUE + r")"
    r"|environ(?:\.get)?\s*\(\s*[\"'][A-Z_]*SERIES_(?:SIGNAL|MODE|TREND)[A-Z_]*[\"']"
    r"\s*,\s*" + _SERIES_ON_VALUE)
_CI_PHRASE = re.compile(r"9[05]\s*%?\s*CI\b|confidence\s+interval", re.I)
_HEX = re.compile(r"#[0-9a-fA-F]{3,8}\b")
_SECRET_KEY = re.compile(r"sk-ant-[A-Za-z0-9_-]{20,}")
_NEW_KEY = re.compile(r'["\'][a-zA-Z_][a-zA-Z0-9_]*["\']\s*:')


# ── git plumbing ────────────────────────────────────────────────────────────────
def _git(*args):
    return subprocess.run(["git", "-C", str(ROOT), *args],
                          capture_output=True, text=True)


def _tracked_files():
    p = _git("ls-files")
    return [l for l in p.stdout.splitlines() if l.strip()]


def _diff_name_only(range_spec):
    args = ["diff", "--name-only", range_spec] if range_spec \
        else ["diff", "--cached", "--name-only"]
    return [l for l in _git(*args).stdout.splitlines() if l.strip()]


def _diff_added(range_spec):
    """Return {file: [(new_lineno, text), …]} for added ('+') lines only."""
    args = ["diff", "-U0", range_spec] if range_spec \
        else ["diff", "--cached", "-U0"]
    added: dict[str, list] = {}
    cur = None
    newno = 0
    for line in _git(*args).stdout.splitlines():
        if line.startswith("+++ b/"):
            cur = line[6:]
        elif line.startswith("@@"):
            m = re.search(r"\+(\d+)", line)
            newno = int(m.group(1)) if m else 0
        elif line.startswith("+") and not line.startswith("+++"):
            if cur is not None:
                added.setdefault(cur, []).append((newno, line[1:]))
            newno += 1
        elif not line.startswith("-"):
            newno += 1
    return added


def _git_dir() -> Path:
    p = _git("rev-parse", "--git-dir")
    raw = p.stdout.strip() if p.returncode == 0 else ".git"
    path = Path(raw)
    return path if path.is_absolute() else (ROOT / path)


# The escape hatch, and it must carry an actual reason — a bare "engine-change:"
# is not a justification. Matched per-line so it can't be satisfied by the phrase
# appearing mid-sentence in unrelated prose.
_MARKER_RE = re.compile(r"^[ \t]*engine-change:[ \t]*(\S.*)$",
                        re.IGNORECASE | re.MULTILINE)


def _strip_git_comments(body: str) -> str:
    """Drop the '#' scissor/help lines git appends to a message template. They are
    stripped from the final commit anyway, so a marker parked in one is not really
    in the message and must not count."""
    return "\n".join(ln for ln in body.splitlines()
                     if not ln.lstrip().startswith("#"))


def engine_change_allowed(range_spec, message_file=None) -> bool:
    """True if the deliberate escape hatch is present.

    `message_file` is the path git hands a commit-msg hook. Prefer it: at
    pre-commit time git has NOT yet written COMMIT_EDITMSG (that file still holds
    the PREVIOUS commit's message), so reading it there silently checks the wrong
    text — which is why the marker is validated from the commit-msg hook instead.
    """
    if os.environ.get("LINT_CONSTRAINTS_ALLOW_ENGINE"):
        return True
    if message_file:
        try:
            body = Path(message_file).read_text(encoding="utf-8")
        except OSError:
            body = ""
    elif range_spec:
        body = _git("log", "--format=%B", range_spec).stdout
    else:
        try:
            body = (_git_dir() / "COMMIT_EDITMSG").read_text(encoding="utf-8")
        except OSError:
            body = ""
    return _MARKER_RE.search(_strip_git_comments(body)) is not None


# ── file helpers ────────────────────────────────────────────────────────────────
def _base(path):
    return os.path.basename(path)


def _is_write_exempt(path: str) -> bool:
    base = _base(path)
    if base in ("db_write.py", "db_backend.py"):
        return True
    if base.startswith(("migrate_", "backfill_", "test_")):
        return True
    return path.startswith("scripts/") or "/scripts/" in path


def _is_frontend_src(path: str) -> bool:
    if not path.startswith("frontend/"):
        return False
    if path.startswith(("frontend/public/", "frontend/.next/")):
        return False
    if "node_modules/" in path:
        return False
    return path.endswith((".ts", ".tsx", ".js", ".jsx", ".mjs"))


def _is_scannable_text(path: str) -> bool:
    if path.endswith(_SKIP_EXT):
        return False
    if "node_modules/" in path or "/.next/" in path or path.startswith("frontend/.next/"):
        return False
    return True


def _file_text(path) -> str:
    try:
        return (ROOT / path).read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return ""


def _is_full_comment(line: str) -> bool:
    s = line.lstrip()
    return s.startswith(("#", "//", "*"))


def _strip_inline_comment(line: str) -> str:
    out = line
    for mk in ("#", "//"):
        i = out.find(mk)
        if i != -1:
            out = out[:i]
    return out


def _reintroduces_resid_ci(line: str) -> bool:
    """The regression signature: a resid_sd-derived served interval (NOT the bare
    resid_sd diagnostic). Comments already stripped by the caller."""
    code = _strip_inline_comment(line)
    has_resid = "resid_sd" in code
    has_1645 = "1.645" in code
    if has_resid and has_1645:
        return True
    if _CI_PHRASE.search(code) and (has_resid or has_1645):
        return True
    return False


# ── checks ──────────────────────────────────────────────────────────────────────
def check_engine_immutability(results, changed_files, range_spec,
                              message_file=None, defer=False):
    """`defer=True` is the pre-commit posture: the commit message does not exist
    yet, so record that engine files were touched and let the commit-msg hook make
    the real call. Deferring is only safe because that hook re-runs this check with
    the actual message — pre-commit passes --defer-engine only when it is installed."""
    touched = sorted(f for f in changed_files if _base(f) in ENGINE_FILES)
    if not touched:
        return
    if defer:
        results["warns"].append(Finding(
            "WARN", "engine-immutable", ", ".join(touched),
            "read-only engine file(s) modified — the 'engine-change: <reason>' "
            "marker is verified by the commit-msg hook, once the message exists."))
        return
    if not engine_change_allowed(range_spec, message_file):
        results["errors"].append(Finding(
            "ERROR", "engine-immutable", ", ".join(touched),
            "read-only engine file(s) modified. If this is a sanctioned change, "
            "add a line 'engine-change: <reason>' to the commit message body "
            "(or set LINT_CONSTRAINTS_ALLOW_ENGINE=1); otherwise revert."))


def _iter_lines(records):
    """records is a list of (lineno, text)."""
    for lineno, text in records:
        yield lineno, text


def check_write_path(results, source):
    """source: dict file -> list[(lineno, text)] (diff) or -> whole-file lines."""
    for path, records in source.items():
        if not path.endswith(".py") or _is_write_exempt(path):
            continue
        for lineno, text in records:
            if _is_full_comment(text):
                continue
            if _SQL_MUTATE.search(text):
                results["errors"].append(Finding(
                    "ERROR", "write-path", f"{path}:{lineno}",
                    f"raw mutating SQL outside the write path: {text.strip()[:80]!r}. "
                    f"All writes must go through db_write.py's validated functions."))


def _is_prediction_path(path: str) -> bool:
    """Top-level modules and the served backend: where a prediction is computed
    or served. Excludes the table's owner, the backtest's meta read, and
    tests/migrations/backfills (see SCOPING NOTES, check 10)."""
    if not path.endswith(".py"):
        return False
    if "/" in path and not path.startswith("backend/"):
        return False
    base = _base(path)
    if base in ("db_write.py", "walkforward.py"):
        return False
    return not base.startswith(("test_", "migrate_", "backfill_"))


def check_engine_db_readonly(results, source):
    for path, records in source.items():
        if path not in ENGINE_FILES:
            continue
        for lineno, text in records:
            if _is_full_comment(text):
                continue
            if _ENGINE_DB_WRITE.search(_strip_inline_comment(text)):
                results["errors"].append(Finding(
                    "ERROR", "engine-db-readonly", f"{path}:{lineno}",
                    f"a database write in a read-only engine file: "
                    f"{text.strip()[:80]!r}. The engine reads (mode=ro); every "
                    f"write goes through db_write.py."))


def check_deltatracker_unwired(results, source):
    for path, records in source.items():
        if not _is_prediction_path(path):
            continue
        for lineno, text in records:
            if _is_full_comment(text):
                continue
            if _DELTATRACKER_USE.search(_strip_inline_comment(text)):
                results["errors"].append(Finding(
                    "ERROR", "deltatracker-unwired", f"{path}:{lineno}",
                    f"the retired DeltaTracker (component_corrections) layer is "
                    f"used on the prediction path: {text.strip()[:80]!r}. It "
                    f"failed its out-of-sample gate and enters no prediction."))


def check_series_signal_off(results, source):
    for path, records in source.items():
        if not _is_prediction_path(path):
            continue
        for lineno, text in records:
            if _is_full_comment(text):
                continue
            if _SERIES_SIGNAL_ON.search(_strip_inline_comment(text)):
                results["errors"].append(Finding(
                    "ERROR", "series-signal-off", f"{path}:{lineno}",
                    f"the within-series signal is switched on: "
                    f"{text.strip()[:80]!r}. It tested negative and stays "
                    f"default-off (series_mode=None)."))


def check_resid_ci(results, source, diff_mode):
    for path, records in source.items():
        if not _is_served_py(path) and not _is_frontend_src(path):
            continue
        for lineno, text in records:
            if _is_full_comment(text):
                continue
            if _reintroduces_resid_ci(text):
                results["errors"].append(Finding(
                    "ERROR", "resid-ci-guard", f"{path}:{lineno}",
                    f"a resid_sd-derived interval on a served surface: "
                    f"{text.strip()[:80]!r}. The only served interval is the "
                    f"conformal 80% band (intervals.py) — never ±1.645·resid_sd."))
            elif diff_mode and ("resid_sd" in _strip_inline_comment(text)
                                or "1.645" in _strip_inline_comment(text)):
                results["warns"].append(Finding(
                    "WARN", "resid-ci-guard", f"{path}:{lineno}",
                    "resid_sd/1.645 added to a served surface — confirm it is the "
                    "calibration DIAGNOSTIC, not a served prediction interval."))


def check_supabase_static(results, files):
    for f in files:
        if not _is_frontend_src(f):
            continue
        txt = _file_text(f)
        if "STATIC_DATA" in txt and "NEXT_PUBLIC_SUPABASE" in txt:
            results["errors"].append(Finding(
                "ERROR", "showcase-env", f,
                "file references BOTH STATIC_DATA and NEXT_PUBLIC_SUPABASE — the "
                "static showcase must carry no Supabase vars (it would flip to a "
                "login wall). Keep the Supabase reference out of the static path."))


def check_export_coupling(results, changed_files, added):
    served = [f for f in changed_files if _is_served_py(f)]
    if not served:
        return
    if EXPORT_SCRIPT in changed_files:
        return  # the exporter moved too — assume it was handled
    new_keys = []
    for path in served:
        for lineno, text in added.get(path, []):
            if _is_full_comment(text):
                continue
            for m in _NEW_KEY.finditer(text):
                new_keys.append(m.group(0).rstrip(":").strip())
    if new_keys:
        sample = ", ".join(sorted(set(new_keys))[:6])
        results["warns"].append(Finding(
            "WARN", "export-coupling", ", ".join(served),
            f"new response key(s) added ({sample}) but {EXPORT_SCRIPT} is "
            f"untouched — a display feature that shows new data must ALSO be added "
            f"to the export, or the static showcase has nothing to render. "
            f"(heuristic — ignore if these aren't served payload keys.)"))


def check_backtest_staleness(results):
    """Is the committed walk-forward backtest still describing the engine that runs?

    STATE-BASED, not diff-based, and deliberately so: it compares the hash stored
    in validation/walkforward_meta.json against the engine as it stands right now.
    A diff-scoped version would fire once on the commit that moved the engine and
    then go quiet while the artifact stayed stale for weeks — which is exactly what
    happened. This one keeps saying so until the backtest is re-run, and clears
    itself the moment it is.

    WARN, never ERROR: the numbers are a published baseline, not a correctness
    invariant, and re-running walkforward.py changes a figure the Methodology page
    shows the public — an owner's call, not a precondition for every commit."""
    meta = ROOT / "validation" / "walkforward_meta.json"
    if not meta.exists():
        return
    try:
        stored = json.loads(meta.read_text(encoding="utf-8")).get("engine_hash")
        sys.path.insert(0, str(ROOT))
        import intervals
        current = intervals.backtest_engine_hash(str(ROOT))
    except Exception:
        return  # never let a lint helper take the commit down
    if stored and current and stored != current:
        results["warns"].append(Finding(
            "WARN", "backtest-stale", "validation/walkforward_meta.json",
            f"the walk-forward backtest ran against engine {stored[7:15]} but the "
            f"engine now hashes {current[7:15]} — /api/engine-validation and the "
            f"Methodology page are serving a previous engine's accuracy. Re-run "
            f"`python3 walkforward.py` (zero-spend, cache-only, deterministic) to "
            f"refresh it, or accept the gap knowingly."))


def check_design_tokens(results, added):
    for path, records in added.items():
        if not path.startswith("frontend/") or path == GLOBALS_CSS:
            continue
        if not _is_scannable_text(path):
            continue
        for lineno, text in records:
            if _is_full_comment(text):
                continue
            for m in _HEX.finditer(text):
                results["warns"].append(Finding(
                    "WARN", "design-tokens", f"{path}:{lineno}",
                    f"new hex color literal {m.group(0)} outside globals.css — "
                    f"reuse an existing design token (the 'Fable' system) instead."))


def check_secrets(results, changed_files, source):
    for f in changed_files:
        if _base(f) in SECRET_FILES:
            results["errors"].append(Finding(
                "ERROR", "secrets", f,
                "a secret key file is staged — unstage it (git rm --cached) and "
                "keep it gitignored. Never commit an API key."))
    for path, records in source.items():
        if not _is_scannable_text(path):
            continue
        for lineno, text in records:
            if _SECRET_KEY.search(text):
                results["errors"].append(Finding(
                    "ERROR", "secrets", f"{path}:{lineno}",
                    "an Anthropic API key (sk-ant-…) appears here — remove it "
                    "immediately and rotate the key."))


# ── driver ──────────────────────────────────────────────────────────────────────
def _whole_tree_source(tracked):
    """{file: [(lineno, text), …]} for every scannable tracked file."""
    source = {}
    for f in tracked:
        if not _is_scannable_text(f):
            continue
        lines = _file_text(f).split("\n")
        source[f] = list(enumerate(lines, 1))
    return source


def lint(mode="staged", range_spec=None, message_file=None,
         defer_engine=False, engine_only=False) -> dict:
    """mode ∈ {'staged','range','all'}. Returns {'errors','warns'} of Findings.
    Read-only; nothing here writes.

    `engine_only` runs just the immutability check — the commit-msg posture, where
    every other check already ran at pre-commit and re-running them would print
    every warning twice."""
    results = {"errors": [], "warns": []}

    if engine_only:
        check_engine_immutability(results, _diff_name_only(range_spec),
                                  range_spec, message_file, defer=False)
        return results

    if mode == "all":
        tracked = _tracked_files()
        source = _whole_tree_source(tracked)
        # Global invariants only (checks 2, 3, 4, 7, 9, 10, 11); the diff-scoped
        # checks (1 immutability, 5 export coupling, 6 'new' hex) have no meaning
        # here.
        check_write_path(results, source)
        check_engine_db_readonly(results, source)
        check_deltatracker_unwired(results, source)
        check_series_signal_off(results, source)
        check_resid_ci(results, source, diff_mode=False)
        check_supabase_static(results, [f for f in tracked if _is_frontend_src(f)])
        check_secrets(results, tracked, source)
        check_backtest_staleness(results)
        return results

    # diff modes: staged (default) or range
    changed = _diff_name_only(range_spec)
    added = _diff_added(range_spec)
    check_engine_immutability(results, changed, range_spec, message_file,
                              defer=defer_engine)
    check_write_path(results, added)
    check_engine_db_readonly(results, added)
    check_deltatracker_unwired(results, added)
    check_series_signal_off(results, added)
    check_resid_ci(results, added, diff_mode=True)
    check_supabase_static(results, [f for f in changed if _is_frontend_src(f)])
    check_export_coupling(results, changed, added)
    check_design_tokens(results, added)
    check_secrets(results, changed, added)
    check_backtest_staleness(results)
    return results


def format_lines(result: dict) -> list[str]:
    return [f"{f.level:5} | {f.table} | {f.title} | {f.message}"
            for f in result["errors"] + result["warns"]]


def print_report(result: dict, stream=sys.stdout) -> None:
    for line in format_lines(result):
        print(line, file=stream)
    ne, nw = len(result["errors"]), len(result["warns"])
    print(f"constraint lint: {ne} error(s), {nw} warning(s).", file=stream)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(
        description="Deterministic hard-constraint linter (CLAUDE.md).")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--range", metavar="A..B", help="lint a commit range (CI)")
    g.add_argument("--all", action="store_true",
                   help="whole tree, global checks only")
    ap.add_argument("--json", action="store_true", help="machine-readable output")
    ap.add_argument("--message-file", metavar="PATH",
                    help="read the engine-change marker from this file "
                         "(the path git hands a commit-msg hook)")
    ap.add_argument("--defer-engine", action="store_true",
                    help="report engine-file edits as a WARN instead of an ERROR, "
                         "because a later commit-msg hook does the real check")
    ap.add_argument("--engine-only", action="store_true",
                    help="run ONLY the engine-immutability check (commit-msg hook)")
    args = ap.parse_args(argv)

    if args.all:
        result = lint(mode="all")
    elif args.range:
        result = lint(mode="range", range_spec=args.range,
                      message_file=args.message_file,
                      defer_engine=args.defer_engine,
                      engine_only=args.engine_only)
    else:
        result = lint(mode="staged", message_file=args.message_file,
                      defer_engine=args.defer_engine,
                      engine_only=args.engine_only)

    if args.json:
        print(json.dumps({
            "errors": [f._asdict() for f in result["errors"]],
            "warns": [f._asdict() for f in result["warns"]],
            "summary": {"errors": len(result["errors"]),
                        "warnings": len(result["warns"])},
        }, indent=2, ensure_ascii=False))
    else:
        print_report(result)
    return 1 if result["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
