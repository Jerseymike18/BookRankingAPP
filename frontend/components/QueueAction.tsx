"use client";

import { createContext, useContext, useState } from "react";
import { useRouter } from "next/navigation";
import { appendToQueue } from "@/lib/api";
import type { BookKind } from "@/lib/types";

export const QueuePositions = createContext<ReadonlyMap<string, number> | null>(null);

export default function QueueAction({ title, kind }: { title: string; kind: BookKind }) {
  const positions = useContext(QueuePositions);
  const router = useRouter();
  const [state, setState] = useState<"idle" | "saving" | "error" | number>("idle");
  if (!positions) return null;
  const position = positions.get(title.trim().toLowerCase()) ?? (typeof state === "number" ? state : null);
  if (position != null) return <span role="status" className="text-xs font-semibold">Up Next #{position}</span>;

  async function add() {
    setState("saving");
    try {
      setState(await appendToQueue(title, kind));
      router.refresh();
    } catch {
      setState("error");
    }
  }
  return (
    <button type="button" onClick={add} disabled={state === "saving"}
      className="btn-quiet text-xs font-semibold rounded-lg px-2 min-h-11">
      {state === "saving" ? "Adding…" : state === "error" ? "Unconfirmed. Retry" : "Add to Up Next"}
      <span className="sr-only"> for {title}</span>
    </button>
  );
}
