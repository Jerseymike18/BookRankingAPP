import { expect, it } from "vitest";
import { COMPONENTS, tasteFingerprint } from "../lib/analytics";
import { dnaTraits, traitExamples, readerPortrait } from "../lib/reading-dna";
import type { Book } from "../lib/types";

const plot = COMPONENTS[0];
function sample(values: number[]) {
  return values.map((score, i) => ({
    title: String(i), wa: 10 - i * .5,
    components: { Story: { Plot: score }, Worldbuilding: { Depth2: i === 0 ? 10 : 0 } },
  } as unknown as Book));
}
it("keeps unscored worldbuilding and tiny samples out of DNA", () => {
  const books = sample([10,9,8,7,6]);
  expect(dnaTraits(books, tasteFingerprint(books)).map(t => t.comp.name)).toEqual(["Plot"]);
  for (const data of [[], books.slice(0,3), sample([8,8,8,8])]) {
    expect(dnaTraits(data, tasteFingerprint(data))).toEqual([]);
  }
});
it("finds an exception within the top quarter without modifying shelf order", () => {
  const books = sample([3,9,10,7,6,5,4,2,0]).reverse();
  const result = traitExamples(books, plot);
  expect(result.count).toBe(8);
  expect(result.example?.book.title).toBe("1");
  expect(result.exception?.book.title).toBe("0");
  expect(books[0].title).toBe("8");
});
it("avoids claiming a contrast for ties or showing the same book twice", () => {
  const { example, exception, runnerUp } = traitExamples(sample([9,8,8,8,8,8,7,6]), plot);
  expect(exception).toBeUndefined();
  expect(runnerUp?.book).not.toBe(example?.book);
  expect(traitExamples([],plot).example).toBeUndefined();
});

it("names a blended portrait only when its top two traits are close", () => {
  const books = sample([9,8,7,6]);
  const lead = { comp: plot, r: .8, n: 4 };
  const next = { comp: COMPONENTS[4], r: .77, n: 4 };
  expect(readerPortrait(books,[lead,next])).toMatchObject({ name: "The Story Weaver", early: true });
  expect(readerPortrait(books,[lead,{...next,r:.4}])?.name).toBe("The Page Turner");
  expect(readerPortrait(books,[{...lead,r:.2}])).toBeNull();
  expect(readerPortrait(books,[])).toBeNull();
});
it("assigns The World Architect when world depth leads on a well-rated shelf", () => {
  const books = sample([10,9,8,7,6,5,4,3,2,1]).map((b,i) => ({
    ...b, components: { Worldbuilding: { Depth2: 10-i } },
  }));
  expect(readerPortrait(books,dnaTraits(books,tasteFingerprint(books)))).toMatchObject({
    name: "The World Architect", early: false,
  });
});
