#!/usr/bin/env python3
"""
ci/walkforward_gate.py — compare two walk-forward runs and fail on a regression.

Used by .github/workflows/walkforward-gate.yml. That workflow runs walkforward.py
twice on ONE data fixture (the base branch's tracked books.db + research caches +
calibration/residuals.json): once with the base branch's code, once with the PR's.
Because the data is identical and walkforward.py is byte-deterministic, any change
in WA MAE comes from the code alone.

    python3 ci/walkforward_gate.py --base DIR --head DIR \
        --residuals calibration/residuals.json [--tolerance 0.002]

DIR is a walkforward.py --out-dir (it holds walkforward_folds.jsonl).

WHAT IT GATES
  * honest — THE walk-forward baseline (CLAUDE.md: "the honest walk-forward WA
    MAE baseline to beat").
  * hybrid — the served headline (memory correction on the hybrid vector).
  Fails when either one's head WA MAE exceeds base WA MAE + tolerance. raw and
  leaky are shown for information only.
  Also fails when the two runs evaluated different folds: MAE over a different
  set of books is not comparable, and a change that skips hard books would look
  like an improvement.

WHAT IT REPORTS BUT NEVER GATES
  * Coverage of the served conformal 80% band (calibration/residuals.json,
    bucketed by same-author analog count, exactly as walkforward_report's
    served_interval_coverage computes it). Both runs use the same residuals
    table, so a change here also comes from the code.
  * It deliberately does NOT report the folds' ±1.645·resid_sd interval: that is
    a fit diagnostic, never an interval (CLAUDE.md, Prediction rules).

Read-only. No database access, no network, no LLM: it reads two JSONL files and
one JSON table. Exit 0 = pass, 1 = regression, 2 = bad input.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

# The repo root (this file's parent's parent) holds intervals.py. Python puts the
# script's own directory, ci/, on sys.path, not the root.
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

FOLDS_FILE = "walkforward_folds.jsonl"
GATED = ("honest", "hybrid")
INFO = ("raw", "leaky")
DEFAULT_TOLERANCE = 0.002


def load_folds(out_dir: str) -> dict:
    """{title: fold} for every evaluated fold (skip records dropped)."""
    path = os.path.join(out_dir, FOLDS_FILE)
    folds = {}
    with open(path) as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            rec = json.loads(line)
            if rec.get("skip"):
                continue
            folds[rec["title"]] = rec
    return folds


def mae(folds: list, variant: str):
    errs = [f["variants"][variant]["wa_abs_error"] for f in folds
            if variant in f["variants"]
            and f["variants"][variant].get("wa_abs_error") is not None]
    return (sum(errs) / len(errs)) if errs else None


def conformal_coverage(folds: list, table) -> float | None:
    """Share of honest WA errors inside the served conformal half-width for the
    fold's same-author analog bucket. Mirrors walkforward_report's
    served_interval_coverage; None when no table is loaded (never invented)."""
    if not table:
        return None
    import intervals  # the repo's own module; cwd is the PR checkout
    hits = tot = 0
    for f in folds:
        honest = f["variants"].get("honest") or {}
        na = honest.get("n_author")
        if na is None or honest.get("wa_signed_error") is None:
            continue
        info = intervals.interval_for(table, na)
        if not info:
            continue
        tot += 1
        if abs(honest["wa_signed_error"]) <= info["half_width"] + 1e-12:
            hits += 1
    return hits / tot if tot else None


def _f(x, p=4):
    return "—" if x is None else f"{x:.{p}f}"


def _pct(x):
    return "—" if x is None else f"{100 * x:.1f}%"


def compare(base_dir, head_dir, residuals_path, tolerance):
    base, head = load_folds(base_dir), load_folds(head_dir)
    if not base or not head:
        raise ValueError("a walk-forward run produced no evaluated folds")

    failures = []
    only_base = sorted(set(base) - set(head))
    only_head = sorted(set(head) - set(base))
    if only_base or only_head:
        failures.append(
            f"the fold set changed (base {len(base)}, PR {len(head)}; "
            f"{len(only_base)} only in base, {len(only_head)} only in the PR) — "
            "MAE over different books is not comparable")
    common = sorted(set(base) & set(head))
    b = [base[t] for t in common]
    h = [head[t] for t in common]

    rows = []
    for v in GATED + INFO:
        mb, mh = mae(b, v), mae(h, v)
        delta = None if mb is None or mh is None else mh - mb
        if v in GATED:
            if delta is None:
                verdict = "FAIL"
                failures.append(f"{v}: WA MAE missing in one run")
            elif delta > tolerance:
                verdict = "FAIL"
                failures.append(f"{v}: WA MAE {mb:.4f} → {mh:.4f} "
                                f"(+{delta:.4f} > tolerance {tolerance})")
            else:
                verdict = "pass"
        else:
            verdict = "info"
        rows.append((v, mb, mh, delta, verdict))

    table = None
    try:
        with open(residuals_path) as fh:
            table = json.load(fh)
    except (OSError, ValueError):
        table = None
    cov_b, cov_h = conformal_coverage(b, table), conformal_coverage(h, table)

    return {"rows": rows, "n_base": len(base), "n_head": len(head),
            "n_common": len(common), "only_base": only_base,
            "only_head": only_head, "coverage": (cov_b, cov_h),
            "failures": failures, "tolerance": tolerance}


def render(res) -> str:
    ok = not res["failures"]
    L = [f"## Walk-forward gate: {'PASS' if ok else 'FAIL'}", ""]
    L.append("| variant | base WA MAE | PR WA MAE | Δ | result |")
    L.append("| --- | --- | --- | --- | --- |")
    for v, mb, mh, d, verdict in res["rows"]:
        name = {"honest": "honest (the baseline)",
                "hybrid": "hybrid (served headline)"}.get(v, v)
        sign = "" if d is None or d < 0 else "+"
        L.append(f"| {name} | {_f(mb)} | {_f(mh)} | "
                 f"{'—' if d is None else sign + _f(d)} | {verdict} |")
    cb, ch = res["coverage"]
    L.append(f"| conformal 80% band coverage (honest errors) | {_pct(cb)} | "
             f"{_pct(ch)} | "
             f"{'—' if cb is None or ch is None else f'{100 * (ch - cb):+.1f} pts'} "
             f"| info |")
    L.append("")
    L.append(f"Folds: base {res['n_base']}, PR {res['n_head']}, compared on "
             f"{res['n_common']} common. Tolerance {res['tolerance']} WA. Both runs "
             "use the base branch's data, so every difference is code.")
    if res["only_base"] or res["only_head"]:
        L.append("")
        if res["only_base"]:
            L.append("Only in base: " + ", ".join(res["only_base"][:20]))
        if res["only_head"]:
            L.append("Only in the PR: " + ", ".join(res["only_head"][:20]))
    if res["failures"]:
        L.append("")
        L.append("**Why it failed**")
        L.extend(f"- {msg}" for msg in res["failures"])
    return "\n".join(L) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--base", required=True, help="base run's walkforward --out-dir")
    ap.add_argument("--head", required=True, help="PR run's walkforward --out-dir")
    ap.add_argument("--residuals", default="calibration/residuals.json",
                    help="the fixture's conformal table (same for both runs)")
    ap.add_argument("--tolerance", type=float, default=DEFAULT_TOLERANCE)
    ap.add_argument("--summary", default=os.environ.get("GITHUB_STEP_SUMMARY"),
                    help="append the markdown here (default $GITHUB_STEP_SUMMARY)")
    args = ap.parse_args(argv)

    try:
        res = compare(args.base, args.head, args.residuals, args.tolerance)
    except (OSError, ValueError, KeyError) as exc:
        print(f"walkforward gate: cannot compare runs: {exc}", file=sys.stderr)
        return 2

    md = render(res)
    print(md)
    if args.summary:
        with open(args.summary, "a") as fh:
            fh.write(md)
    return 1 if res["failures"] else 0


if __name__ == "__main__":
    sys.exit(main())
