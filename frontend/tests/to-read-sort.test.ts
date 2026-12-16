import { expect, it } from "vitest";
import { sortBooks } from "../lib/to-read-sort";

function book(title: string, wa: number | null, predicted_rank: number | null, moodScore: number | null) {
  return { rec: { title, wa, predicted_rank, components: { Plot: moodScore }, category_avgs: {} }, moodScore };
}

const rows = [
  book("Missing", null, 1, null),
  book("C", 8.101, 4, 9),
  book("B", 8.104, 4, null),
  book("A", 8.104, 4, 0),
  book("Lower", 7, 8, 6),
  book("Unranked", 5, null, 5),
];

function titles(dir: "asc" | "desc", active = false, field = "mood") {
  return sortBooks(rows, field, dir, active).map(({ rec }) => rec.title);
}

it("uses full precision inside rank ties and keeps title ties alphabetical", () => {
  expect(titles("desc")).toEqual(["A", "B", "C", "Lower", "Unranked", "Missing"]);
  expect(titles("asc")).toEqual(["Lower", "C", "A", "B", "Unranked", "Missing"]);
  expect(rows[0].rec.title).toBe("Missing");
});

it("switches to mood values, respects zero, and restores rank order on clearing", () => {
  expect(titles("asc", true)).toEqual(["A", "Unranked", "Lower", "C", "B", "Missing"]);
  expect(titles("desc", true)[0]).toBe("C");
  expect(titles("asc", false)[0]).toBe("Lower");
});

it("keeps missing values last in both directions on explicit sorts", () => {
  for (const dir of ["asc", "desc"] as const) {
    for (const field of ["wa", "upside", "comp:Plot"]) {
      expect(titles(dir, false, field).at(-1)).toBe("Missing");
    }
  }
});
