import { Suspense } from "react";
import DeltaLogClient from "./DeltaLogClient";
import { PageSkeleton, SkeletonTable } from "@/components/Skeleton";

export const metadata = { title: "Prediction History — The Reading Ledger" };

// Same shell the client renders while its own fetch is in flight, so the
// Suspense boundary and the fetch wait look like one continuous load.
function DeltaLogSkeleton() {
  return (
    <PageSkeleton title="Prediction History">
      <SkeletonTable rows={8} cols={6} />
    </PageSkeleton>
  );
}

export default function DeltaLogPage() {
  return (
    <Suspense fallback={<DeltaLogSkeleton />}>
      <DeltaLogClient />
    </Suspense>
  );
}
