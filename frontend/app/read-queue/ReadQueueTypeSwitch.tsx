"use client";

import { useFillPages } from "@/lib/use-fill-pages";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { linkedToReadBook } from "@/lib/to-read-link";
import type { ReadQueueResponse, NonfictionReadQueueResponse } from "@/lib/types";
import { type TypeScope } from "@/lib/scope";
import { KindSwitchProvider } from "@/components/Switches";
import ReadQueueClient from "./ReadQueueClient";
import NonfictionReadQueueClient from "./NonfictionReadQueueClient";

/** The single Read Queue route. Both kinds render the shared ToReadList / UpNextQueue;
 * each kind's client supplies only its moods, bands, wording and detail panel. This
 * mounts one or the other behind the title's Fiction / Nonfiction switch — no "All"
 * (a queue is per-track).
 * Replaces the old duplicate `/nonfiction/read-queue` entry point. */
export default function ReadQueueTypeSwitch({
  fiction,
  nonfiction,
  initialType = "fiction",
  view = "list",
}: {
  fiction: { data: ReadQueueResponse; initialQueue: string[] };
  nonfiction: { data: NonfictionReadQueueResponse; initialQueue: string[] };
  initialType?: TypeScope;
  /** "list" = the To-Read page (/read-queue), "queue" = Up Next (/queue). */
  view?: "list" | "queue";
}) {
  useFillPages();
  const [type, setType] = useState<TypeScope>(
    initialType === "nonfiction" ? "nonfiction" : "fiction",
  );
  // ?book= opens that book on its own shelf. The list drops it from the address once
  // the book is open, so the same link works again.
  const params = useSearchParams();
  const linked = view === "list" ? linkedToReadBook(params) : null;
  if (linked?.kind && linked.kind !== type) setType(linked.kind);
  const isNon = type === "nonfiction";
  return (
    <div>
      <KindSwitchProvider
        value={isNon ? "nonfiction" : "fiction"}
        onChange={setType}
        counts={view === "queue"
          ? { fiction: fiction.initialQueue.length, nonfiction: nonfiction.initialQueue.length }
          : { fiction: fiction.data.recommendations.length, nonfiction: nonfiction.data.recommendations.length }}
      >
        {isNon ? (
          <NonfictionReadQueueClient data={nonfiction.data} initialQueue={nonfiction.initialQueue} view={view} openBook={linked?.title} />
        ) : (
          <ReadQueueClient data={fiction.data} initialQueue={fiction.initialQueue} view={view} openBook={linked?.title} />
        )}
      </KindSwitchProvider>
    </div>
  );
}
