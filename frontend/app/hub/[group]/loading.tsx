import { PageSkeleton, Skeleton } from "@/components/Skeleton";

// A section hub: its title (not known here) and a few page rows.
export default function Loading() {
  return (
    <PageSkeleton subtitle={false}>
      <div aria-hidden className="flex flex-col gap-2.5">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} h="4.6rem" radius="1rem" />
        ))}
      </div>
    </PageSkeleton>
  );
}
