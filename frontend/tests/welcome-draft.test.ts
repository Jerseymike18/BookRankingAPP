import { describe, expect, it } from "vitest";
import {
  BOOK_SLOTS, EMPTY_WELCOME, fromWelcomeDraft, isEmptyDraft, prefsPayload, type WelcomeDraft,
} from "../lib/welcome-draft";

/* Setup saves as it goes and mirrors the rest to sessionStorage. This codec is the part
 * that fails silently: a reader only finds out on reload, when their setup is gone or
 * the page is white. Node env, pure functions, no React (frontend/AGENTS.md). */

const STEPS = 3;

const draft = (over: Partial<WelcomeDraft> = {}): WelcomeDraft => ({
  step: 1,
  lengthPref: 0.5,
  favAuthors: ["Tolkien", ""],
  favGenres: ["Epic Fantasy"],
  rated: [{ title: "Dune", author: "Frank Herbert", wa: 8.4 }],
  book: { title: "The Hobbit", author: "J.R.R. Tolkien", genre: "Epic Fantasy", words: 95000, scores: { Plot: "6.5" } },
  prefsSaved: true,
  ...over,
});
const restore = (v: unknown) => fromWelcomeDraft(JSON.stringify(v), STEPS);

describe("welcome draft", () => {
  it("restores every answer, the saved books and the half-rated one", () => {
    expect(restore(draft())).toEqual(draft());
  });

  it("returns null rather than throwing on junk", () => {
    for (const raw of ["", "{", "null", '"a string"', "[1,2,3]", "42"]) {
      expect(fromWelcomeDraft(raw, STEPS)).toBeNull();
    }
  });

  it("fills in every field a truncated blob is missing", () => {
    expect(restore({})).toEqual(EMPTY_WELCOME);
  });

  it("drops wrong-typed values instead of restoring them", () => {
    expect(restore({
      step: "two", lengthPref: "long", favAuthors: ["ok", 7, null], favGenres: "Epic Fantasy",
      rated: [{ title: "Dune", author: 3, wa: "8" }, { title: " " }, "x", null],
      book: { title: "B", scores: { Plot: 7, Ending: "8" }, words: "many" }, prefsSaved: "yes",
    })).toEqual({
      ...EMPTY_WELCOME, favAuthors: ["ok"], rated: [{ title: "Dune", author: "", wa: null }],
      book: { title: "B", author: "", genre: "", words: null, scores: { Ending: "8" } },
    });
    expect(restore({ rated: {}, book: [1] })).toEqual(EMPTY_WELCOME);
  });

  it("never restores a screen or a book slot that doesn't exist", () => {
    expect(restore(draft({ step: 9 }))!.step).toBe(2);
    expect(restore(draft({ step: -3 }))!.step).toBe(0);
    const many = Array.from({ length: 50 }, (_, i) => ({ title: `b${i}`, author: "", wa: null }));
    expect(restore(draft({ rated: many }))!.rated).toHaveLength(BOOK_SLOTS.length);
    expect(restore(draft({ favAuthors: many.map((m) => m.title) }))!.favAuthors).toHaveLength(20);
  });

  it("is empty only while nothing was answered or saved", () => {
    expect(isEmptyDraft({ ...EMPTY_WELCOME, favAuthors: ["", " "] })).toBe(true);
    const some: Partial<WelcomeDraft>[] = [{ step: 1 }, { lengthPref: -1 }, { favAuthors: ["T"] },
      { favGenres: ["G"] }, { rated: draft().rated }, { book: draft().book }, { prefsSaved: true }];
    for (const over of some) expect(isEmptyDraft({ ...EMPTY_WELCOME, ...over })).toBe(false);
  });
});

describe("prefsPayload", () => {
  it("sends only what was answered, so a second visit wipes nothing", () => {
    expect(prefsPayload(EMPTY_WELCOME)).toEqual({});
    expect(prefsPayload({ ...EMPTY_WELCOME, favGenres: ["Horror"], favAuthors: [" "] })).toEqual({ fav_genres: ["Horror"] });
  });
  it("sends everything once saved, so an answer can be taken back", () => {
    expect(prefsPayload({ ...EMPTY_WELCOME, prefsSaved: true }))
      .toEqual({ word_count_pref: 0, fav_authors: [], fav_genres: [] });
  });
});
