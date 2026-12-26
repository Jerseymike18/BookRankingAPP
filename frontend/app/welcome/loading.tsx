import { Skeleton, SkeletonPanel } from "@/components/Skeleton";

// The wizard's own step bar is data-independent, so the shell keeps the hero
// and shows the three step segments unfilled while the genres load.
export default function Loading() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading Welcome" className="max-w-2xl mx-auto">
      <span className="sr-only">Loading setup…</span>
      <div className="mb-5">
        <p
          className="text-xs font-semibold uppercase tracking-widest mb-2"
          style={{ color: "var(--color-sage)" }}
        >
          Welcome
        </p>
        <h1
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
        >
          Your reading ledger
        </h1>
        <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--color-muted)" }}>
          Rate the books you read, and it learns how much you&rsquo;ll enjoy the ones you
          haven&rsquo;t. Your first prediction is about five minutes away.
        </p>
      </div>

      <div aria-hidden className="mb-5">
        <div className="flex gap-1.5 mb-2">
          {Array.from({ length: 3 }, (_, i) => (
            <div
              key={i}
              className="h-1.5 flex-1 rounded-full"
              style={{ background: "var(--color-rule)" }}
            />
          ))}
        </div>
        <Skeleton h="0.6rem" w="14rem" />
      </div>

      <div className="space-y-4">
        <SkeletonPanel lines={5} />
        <SkeletonPanel lines={3} />
      </div>
    </div>
  );
}
