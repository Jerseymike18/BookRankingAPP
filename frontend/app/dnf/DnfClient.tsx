"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { fetchDnf, unmarkDnf } from "@/lib/api";
import { dnfByYear, dnfWhen } from "@/lib/dnf";
import { useReadOnly } from "@/lib/readonly-context";
import type { DnfBook } from "@/lib/types";
import BookCover from "@/components/BookCover";
import EmptyState from "@/components/EmptyState";
import { PageSkeleton, SkeletonTable } from "@/components/Skeleton";

export default function DnfClient() {
  const ro = useReadOnly();
  const router = useRouter();
  const [books, setBooks] = useState<DnfBook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (ro) return;
    let live = true;
    fetchDnf()
      .then((b) => live && setBooks(b))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Could not load the shelf."));
    return () => { live = false; };
  }, [ro]);

  if (ro) {
    return <EmptyState title="Did Not Finish is private" body="Each reader's DNF shelf is visible only to them." />;
  }
  if (error) return <EmptyState title="Couldn't load the shelf" body={error} />;
  if (books == null) {
    return (
      <PageSkeleton title="Did Not Finish">
        <SkeletonTable rows={5} cols={3} />
      </PageSkeleton>
    );
  }

  const putBack = async (b: DnfBook) => {
    setBusy(`${b.kind}:${b.title}`);
    try {
      await unmarkDnf(b.kind, b.title);
      setBooks((prev) => (prev ?? []).filter((x) => !(x.kind === b.kind && x.title === b.title)));
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not move it back.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <h1 className="font-display text-3xl font-bold leading-tight mb-1" style={{ color: "var(--color-ink)" }}>
        Did Not Finish
      </h1>
      <p className="text-sm mb-8" style={{ color: "var(--color-muted)" }}>
        Books you started and stopped. They never count as read; each keeps the score it was predicted.
      </p>

      {books.length === 0 ? (
        <EmptyState
          compact
          title="Nothing abandoned"
          body="Stop a book partway and choose “Didn’t finish” on its To-Read card — it moves here."
          action={{ label: "Open To-Read", href: "/read-queue" }}
        />
      ) : (
        dnfByYear(books).map(({ year, books: list }) => (
          <section key={year} className="mb-8">
            <h2 className="section-title mb-3">
              {year} · {list.length}
            </h2>
            {list.map((b) => {
              const key = `${b.kind}:${b.title}`;
              return (
                <div
                  key={key}
                  className="rounded-xl mb-2"
                  style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)", padding: "1rem 1.25rem" }}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <BookCover title={b.title} author={b.author} className="w-10" />
                      <div className="min-w-0">
                        <p className="font-display font-semibold text-base leading-tight" style={{ color: "var(--color-ink)" }}>
                          {b.title}
                        </p>
                        <p className="text-xs mt-0.5" style={{ color: "var(--color-faint)" }}>
                          {[b.author, b.kind === "nonfiction" ? "Nonfiction" : b.genre, `Stopped ${dnfWhen(b)}`,
                            b.progress_pct != null ? `${b.progress_pct}% read` : null].filter(Boolean).join(" · ")}
                        </p>
                      </div>
                    </div>
                    {b.predicted_wa != null && (
                      <div className="flex-shrink-0 text-right">
                        <p className="text-xs uppercase tracking-widest mb-0.5" style={{ color: "var(--color-muted)" }}>
                          Predicted
                        </p>
                        <span
                          className="wa-badge"
                          style={{ background: "transparent", border: "1px solid var(--color-rule)", color: "var(--color-ink)", fontVariantNumeric: "tabular-nums" }}
                        >
                          {b.predicted_wa.toFixed(2)}
                        </span>
                      </div>
                    )}
                  </div>
                  {b.reason && (
                    <p className="text-sm mt-3 whitespace-pre-line" style={{ color: "var(--color-ink)" }}>{b.reason}</p>
                  )}
                  <button
                    type="button"
                    onClick={() => putBack(b)}
                    disabled={busy === key}
                    className="text-xs mt-3 px-3 py-1.5 rounded-lg disabled:opacity-40"
                    style={{ background: "var(--color-surface-2)", color: "var(--color-muted)", border: "1px solid var(--color-rule)" }}
                  >
                    {busy === key ? "Moving…" : "Back to To-Read"}
                  </button>
                </div>
              );
            })}
          </section>
        ))
      )}
    </div>
  );
}
