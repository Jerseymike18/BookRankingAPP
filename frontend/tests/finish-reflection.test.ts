import { expect, it } from "vitest";
import { finishReflection } from "../lib/finish-reflection";

it("names a high point using the reader's component labels", () => {
  const result = finishReflection("fiction", { Plot: 6, Depth2: 9, Narration: 9, Integration: 0 });
  expect(result.highlight).toEqual({ label: "World Depth and Voice", score: 9 });
  expect(result.prompt).toContain("world");
});

it("uses shelf-specific prompts and nonfiction labels", () => {
  const scores = { Originality: 9, Prose: 6, Insights: 9 };
  const nf = finishReflection("nonfiction", scores);
  expect(nf.highlight?.label).toBe("Originality and Insight");
  expect(nf.prompt).toContain("idea");
  expect(nf.prompt).not.toBe(finishReflection("fiction", scores).prompt);
});

it("avoids inventing a standout from missing, unscored or tied ratings", () => {
  const cases: Record<string, number>[] = [{}, { Plot: 0 }, { Plot: 7, Depth: 7, Depth2: 0 },
    { Plot: 9, Prose: 9, Ending: 9, Depth: 5 }];
  for (const scores of cases) {
    expect(finishReflection("fiction", scores).highlight).toBeNull();
  }
});
