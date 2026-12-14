/** The undo store (`lib/undo`): one offer at a time, the latest wins, and a
 *  stale clear never withdraws a newer offer. */
import { describe, expect, it } from "vitest";
import { clearUndo, offerUndo, subscribeUndo, undoOffer } from "@/lib/undo";

describe("undo store", () => {
  it("holds the latest offer and notifies subscribers", () => {
    let hits = 0;
    const off = subscribeUndo(() => { hits += 1; });
    const a = offerUndo("Deleted A", async () => {});
    const b = offerUndo("Deleted B", async () => {});
    expect(undoOffer()?.id).toBe(b.id);
    expect(a.id).not.toBe(b.id);
    expect(hits).toBe(2);
    off();
  });
  it("clearing an older id leaves the newer offer alone", () => {
    const a = offerUndo("A", async () => {});
    const b = offerUndo("B", async () => {});
    clearUndo(a.id);
    expect(undoOffer()?.id).toBe(b.id);
    clearUndo(b.id);
    expect(undoOffer()).toBeNull();
  });
});
