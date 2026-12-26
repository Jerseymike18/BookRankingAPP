"use client";

import { useState } from "react";
import WeightsClient from "./WeightsClient";
import type { EffectiveWeights, BookKind } from "@/lib/types";
import RatingScale from "@/components/RatingScale";
import { KindTitle } from "@/components/Switches";

/** Header + Fiction/Nonfiction toggle around the per-track editor. The editor is
 *  remounted (`key={kind}`) on toggle so its list re-seeds cleanly from
 *  the selected track's payload. */
export default function WeightsPageClient({
  fiction,
  nonfiction,
  initialKind = "fiction",
}: {
  fiction: EffectiveWeights;
  nonfiction: EffectiveWeights;
  /** The shelf read most — the page opens on it. */
  initialKind?: BookKind;
}) {
  const [kind, setKind] = useState<BookKind>(initialKind);
  const payloads: Record<BookKind, EffectiveWeights> = { fiction, nonfiction };

  return (
    <div>
      <div className="mb-5">
        <KindTitle
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
          value={kind}
          onChange={(k) => setKind(k as BookKind)}
        >
          Genres
        </KindTitle>
        <p className="mt-1 text-sm max-w-2xl" style={{ color: "var(--color-muted)" }}>
          Add your own genres, and set what counts most in each one.
        </p>
      </div>

      <WeightsClient key={kind} initial={payloads[kind]} kind={kind} />
      <RatingScale />
    </div>
  );
}
