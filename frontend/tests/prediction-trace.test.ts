import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { beginTrace, candidateSignal, measured, traceHeader } from "@/lib/prediction-trace";

beforeEach(() => vi.stubGlobal("sessionStorage", {getItem: () => "1"}));
afterEach(() => { vi.unstubAllGlobals(); performance.clearMarks(); });

it("keeps five concurrent candidates distinct across a repeat run", async () => {
  const parent = new AbortController().signal;
  const run = beginTrace(parent, "fiction", "submit");
  const items = Array.from({length: 5}, () => candidateSignal(run));
  const id = traceHeader(run)?.split("/")[0];
  expect(id).toBeTruthy();
  expect(items.map(traceHeader)).toEqual([1,2,3,4,5].map(n => id + "/" + n));
  expect(traceHeader(beginTrace(parent, "fiction", "retry"))).not.toBe(traceHeader(run));
  expect(traceHeader(parent)).toBeUndefined();
  await Promise.all(items.reverse().map(item => measured(item, "score", async () => 1)));
  expect(performance.getEntriesByName("ledger.score.ok").map(m => (m as PerformanceMark).detail.candidate))
    .toEqual([5,4,3,2,1]);
});

it("propagates Stop and separates it from a failed save", async () => {
  const c = new AbortController();
  const item = candidateSignal(beginTrace(c.signal, "nonfiction", "submit"));
  const fail = async () => { throw new Error("private text"); };
  await expect(measured(item, "save", fail)).rejects.toThrow();
  c.abort();
  expect(item.aborted).toBe(true);
  await expect(measured(item, "score", fail)).rejects.toThrow();
  expect(performance.getEntriesByName("ledger.save.error")).toHaveLength(1);
  expect(performance.getEntriesByName("ledger.score.cancelled")).toHaveLength(1);
  expect(JSON.stringify(performance.getEntriesByType("mark"))).not.toContain("private text");
});

it("does nothing when session storage is unavailable", () => {
  vi.stubGlobal("sessionStorage", undefined);
  const signal = new AbortController().signal;
  expect(beginTrace(signal, "fiction", "submit")).toBe(signal);
  expect(traceHeader(signal)).toBeUndefined();
});
