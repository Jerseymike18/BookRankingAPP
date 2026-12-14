/**
 * UNDO — one pending "undo" offer at a time, shown by components/UndoToast
 * (mounted once in the root layout, so it outlives the sheet or page that made
 * it). A tiny subscribable store, read through useSyncExternalStore. In memory
 * only: a reload drops the offer, which is fine — the action already happened.
 */

export type UndoOffer = {
  id: number;
  /** What just happened: "Deleted “Dune”". */
  message: string;
  /** Puts it back. Throws on failure (the toast shows the error). */
  undo: () => Promise<void>;
  /** When the offer lapses (ms since epoch). */
  until: number;
};

export const UNDO_MS = 10_000;

let current: UndoOffer | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function subscribeUndo(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

export function undoOffer(): UndoOffer | null {
  return current;
}

/** Offer an undo; replaces any earlier offer (only the latest can be undone). */
export function offerUndo(message: string, undo: () => Promise<void>, ms = UNDO_MS): UndoOffer {
  current = { id: nextId++, message, undo, until: Date.now() + ms };
  emit();
  return current;
}

/** Withdraw the offer `id` (or any offer), e.g. when it lapses or is used. */
export function clearUndo(id?: number): void {
  if (current && (id == null || current.id === id)) {
    current = null;
    emit();
  }
}
