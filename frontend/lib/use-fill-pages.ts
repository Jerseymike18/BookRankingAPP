"use client";

import { useEffect } from "react";
import { fillPages } from "@/lib/api";
import { useReadOnly } from "@/lib/readonly-context";

let asked = false;

/** Once per visit, on the reader's own pages: ask the server to look up page
 *  counts for any book never looked up (Open Library, in the background
 *  there). Counts appear on the next load. Never on read-only views. */
export function useFillPages() {
  const ro = useReadOnly();
  useEffect(() => {
    if (ro || asked) return;
    asked = true;
    fillPages().catch(() => { asked = false; });
  }, [ro]);
}
