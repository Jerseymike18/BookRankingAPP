"use client";

/**
 * "WHAT SHOULD WE READ?" — on the Match tab: books neither of you has read, from either
 * To-Read list, ranked by whichever of you is predicted to like it less. The picks and
 * both scores come from the server (read_together.py); this only shows them.
 */

import { useEffect, useState } from "react";
import { fetchReadTogether } from "@/lib/api";
import type { TogetherPick } from "@/lib/types";
import { seriesLabel } from "@/lib/format";
import { usePredictHandoff } from "@/lib/predict-handoff";
import BookCover from "@/components/BookCover";

export default function ReadTogether({ handle, name }: { handle: string; name: string }) {
  const [picks, setPicks] = useState<TogetherPick[] | "failed" | null>(null);
  const predict = usePredictHandoff();
  useEffect(() => {
    let live = true;
    fetchReadTogether(handle)
      .then((p) => { if (live) setPicks(p); })
      .catch(() => { if (live) setPicks("failed"); });
    return () => { live = false; };
  }, [handle]);

  const note = (text: string) => (
    <p className="text-sm" role="status" style={{ color: "var(--color-muted)" }}>{text}</p>
  );
  return (
    <section
      className="rounded-xl p-4"
      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
      aria-label="What should we read?"
    >
      <p className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: "var(--color-muted)" }}>
        What should we read?
      </p>
      {picks === null ? note("Finding books for you both…")
        : picks === "failed" ? note("Couldn’t load picks. Reload the page to try again.")
        : picks.length === 0 ? note("No picks yet. They come from your To-Read lists, once you’ve both rated a book.")
        : (
          <>
            <ul className="flex flex-col gap-2">
              {picks.map((p) => (
                <li key={`${p.title}|${p.author}`} className="flex items-center gap-3 text-sm">
                  <BookCover title={p.title} author={p.author} className="w-8 flex-shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block truncate" style={{ color: "var(--color-ink)" }}>{p.title}</span>
                    <span className="block truncate text-xs" style={{ color: "var(--color-faint)" }}>
                      {p.author}
                      {p.series && p.series !== "Standalone" && ` · ${seriesLabel(p.series, p.series_number)}`}
                    </span>
                    <span className="block truncate text-xs tabular-nums" style={{ color: "var(--color-muted)" }}>
                      you <strong style={{ color: "var(--color-ink)" }}>{p.yours.toFixed(2)}</strong> · {name}{" "}
                      <strong style={{ color: "var(--color-ink)" }}>{p.theirs.toFixed(2)}</strong>
                    </span>
                  </span>
                  {p.on === "theirs" && (
                    <button
                      type="button"
                      onClick={() => predict(p.title, p.author)}
                      className="btn-quiet text-xs px-2 py-1 rounded-lg flex-shrink-0"
                      style={{ color: "var(--color-sage)" }}
                      aria-label={`Predict ${p.title} for yourself`}
                    >
                      Predict
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <p className="text-xs mt-3" style={{ color: "var(--color-faint)" }}>
              Predicted scores. Ranked by whichever of you is likely to enjoy it less, so they should suit you both.
            </p>
          </>
        )}
    </section>
  );
}
