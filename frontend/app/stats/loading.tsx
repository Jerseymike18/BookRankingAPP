import { PageSkeleton, SkeletonList, Skeleton } from "@/components/Skeleton";

// /stats fetches its payloads (fiction + nonfiction books, combined stats,
// tiers) before it can render, so the shell shows the page's shape — the
// books-per-year chart on top, then the Rankings list it filters.
const card = { background: "var(--color-surface)", boxShadow: "var(--shadow-card)" } as const;

export default function Loading() {
  return (
    <PageSkeleton title="Stats">
      <div className="rounded-2xl p-4 mb-8" style={card}>
        <Skeleton h="12rem" radius="0.5rem" />
      </div>
      <Skeleton h="1.25rem" w="7rem" className="mb-3" />
      <SkeletonList rows={8} />
    </PageSkeleton>
  );
}
