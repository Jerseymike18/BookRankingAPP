"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchRepredictRecent } from "@/lib/api";
import type { RepredictHandle, RepredictReport } from "@/lib/types";

const POLL_MS = 1500;
const MAX_POLLS = 60;

/** What to tell the reader once the pass after a changed rating is done. */
export function ratingRepredictNote(report: RepredictReport | null): string {
  const n = (report?.affected.length ?? 0) + (report?.level?.updated ?? 0);
  if (n === 0) return "No To-Read predictions needed to change.";
  return `Updated ${n} To-Read prediction${n === 1 ? "" : "s"}.`;
}

/** Follows the background re-prediction a changed rating starts. `note` is the line to
 *  show ("" = nothing). The server finishes the pass whether or not anyone is watching. */
export function useRatingRepredict(onUpdated?: () => void) {
  const [note, setNote] = useState("");
  const run = useRef(0);
  useEffect(() => () => { run.current += 1; }, []);

  const follow = useCallback(async (handle: RepredictHandle | null | undefined) => {
    const mine = ++run.current;      // a newer save, or leaving, ends the older wait
    if (!handle) { setNote(""); return; }
    setNote("Updating To-Read predictions…");
    for (let i = 0; i < MAX_POLLS; i++) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      if (run.current !== mine) return;
      try {
        const poll = await fetchRepredictRecent(handle.token);
        if (run.current !== mine) return;
        if (poll.status === "done") {
          setNote(ratingRepredictNote(poll.report));
          if (poll.report?.affected.length || poll.report?.level?.updated) onUpdated?.();
          return;
        }
      } catch {
        // a dropped request: keep waiting
      }
    }
    setNote("");
  }, [onUpdated]);

  return { note, follow };
}
