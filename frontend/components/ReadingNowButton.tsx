"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchReadingNow, startReading, stopReading, type ReadingNowList } from "@/lib/api";
import { useReadOnly } from "@/lib/readonly-context";
import type { BookKind } from "@/lib/types";

// One fetch of the reader's Reading-now list per page visit, shared by every
// card; writes update it in place so the other cards stay in step. "Per page
// visit": the first card to mount on a page (no other card mounted) drops the
// old list, so a book stopped, finished or marked DNF elsewhere (the Stats
// Reading panel, the DNF list) never shows a stale "Reading since" here.
let cache: Promise<ReadingNowList> | null = null;
const listeners = new Set<() => void>();
let current: ReadingNowList | null = null;
function load(): Promise<ReadingNowList> {
  if (!cache) {
    cache = fetchReadingNow().then((l) => { current = l; return l; }).catch(() => {
      cache = null;
      return { fiction: [], nonfiction: [] };
    });
  }
  return cache;
}
/** Record a start (today's date) or a stop (null) made anywhere in the app. */
export function noteReadingNow(kind: BookKind, title: string, startedOn: string | null) {
  if (!current) {     // nothing loaded yet: the next page visit fetches fresh
    cache = null;
    return;
  }
  const rest = current[kind].filter((x) => x.title !== title);
  current = { ...current, [kind]: startedOn ? [...rest, { title, started_on: startedOn }] : rest };
  cache = Promise.resolve(current);
  listeners.forEach((f) => f());
}

const BTN = "text-xs px-3 py-1.5 rounded-lg transition-colors";
const QUIET = { background: "var(--color-surface-2)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" };

/**
 * START / STOP READING on a To-Read card. Several books can be read at once:
 * starting one puts it on Reading now (Stats' Reading panel) with today as its
 * start day and takes it out of Up Next. Finishing is Add a Book, as always.
 */
export default function ReadingNowButton({
  kind,
  title,
  onStarted,
  tone,
}: {
  kind: BookKind;
  title: string;
  /** Called after a successful start (Up Next drops the card: the server took it out of the queue). */
  onStarted?: () => void;
  /** "forest": on the Stats featured card — its light buttons (.featured-btn). */
  tone?: "forest";
}) {
  const ro = useReadOnly();
  const router = useRouter();
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (ro) return;
    let live = true;
    const sync = () => { if (live && current) setSince(current[kind].find((x) => x.title === title)?.started_on ?? null); };
    if (listeners.size === 0) { cache = null; current = null; }   // a new page visit
    listeners.add(sync);
    load().then(sync);
    return () => { live = false; listeners.delete(sync); };
  }, [ro, kind, title]);

  if (ro || since === undefined) return null;

  const run = async (start: boolean) => {
    setBusy(true);
    setError(null);
    try {
      if (start) await startReading(kind, title);
      else await stopReading(kind, title);
      const d = new Date();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      noteReadingNow(kind, title, start ? today : null);
      if (start) onStarted?.();
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  const forest = tone === "forest";
  const when = since
    ? new Date(`${since}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" })
    : null;
  return (
    <>
      {since ? (
        <>
          <span className="text-xs font-semibold" style={{ color: forest ? "var(--color-on-forest-accent)" : "var(--color-sage)" }}>
            Reading since {when}
          </span>
          <button type="button" onClick={() => run(false)} disabled={busy}
                  className={forest ? "featured-btn is-quiet disabled:opacity-40" : `${BTN} disabled:opacity-40`}
                  style={forest ? undefined : QUIET}>
            {busy ? "Stopping…" : "Stop reading"}
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={() => run(true)}
          disabled={busy}
          className={forest ? "featured-btn is-primary disabled:opacity-40" : `${BTN} font-semibold disabled:opacity-40`}
          style={forest ? undefined : { background: "var(--color-action)", color: "var(--color-on-accent)" }}
        >
          {busy ? "Starting…" : "Start reading"}
        </button>
      )}
      {error && (
        <span className="text-xs" style={{ color: forest ? "var(--color-on-forest)" : "var(--color-danger)" }} role="alert">
          {error}
        </span>
      )}
    </>
  );
}
