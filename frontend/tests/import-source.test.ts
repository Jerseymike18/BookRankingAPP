import { describe, expect, it } from "vitest";
import {
  commitLabel, committedText, importSourceName, isCommittable, uploadNotes,
} from "@/lib/import-source";
import type { ImportUploadResult } from "@/lib/types";

const upload = (
  source: ImportUploadResult["source"], parse: Partial<ImportUploadResult["parse"]>, skipped = 0,
): ImportUploadResult => ({
  ok: true, source, enriching: false, batch_id: "b", staged: 0,
  skipped_existing: skipped, skipped_bad: 0, enrich_deferred: 0,
  parse: {
    total_data_rows: 0, kept: 0, dropped_no_title: 0, dropped_bad_shelf: 0,
    dropped_dupe_in_csv: 0, by_shelf: {}, ...parse,
  },
});

describe("importSourceName", () => {
  it("names both sites and never guesses", () => {
    expect(importSourceName("goodreads")).toBe("Goodreads");
    expect(importSourceName("storygraph")).toBe("StoryGraph");
    expect(importSourceName(undefined)).toBe("the site you imported from");
  });
});

describe("isCommittable", () => {
  const row = { kind: "fiction", genre: "Epic Fantasy", year_read: null } as const;
  it("needs a kind and a genre, and never takes a read book", () => {
    expect(isCommittable({ ...row, shelf: "to-read" })).toBe(true);
    expect(isCommittable({ ...row, shelf: "to-read", genre: null })).toBe(false);
    expect(isCommittable({ ...row, shelf: "read" })).toBe(false);
  });
  it("needs the year for a did-not-finish book", () => {
    expect(isCommittable({ ...row, shelf: "did-not-finish" })).toBe(false);
    expect(isCommittable({ ...row, shelf: "did-not-finish", year_read: 2022 })).toBe(true);
  });
});

describe("commit wording", () => {
  it("mentions Did Not Finish only when there is any", () => {
    expect(commitLabel(12, 0)).toBe("Commit — add 12 to your predictions");
    expect(commitLabel(12, 3)).toBe("Commit — add 12 to your predictions, 3 to Did Not Finish");
    expect(commitLabel(0, 3)).toBe("Commit — add 3 to Did Not Finish");
    expect(committedText(1, 0)).toBe("Added 1 book to your predictions.");
    expect(committedText(2, 1)).toBe("Added 2 books to your predictions and 1 to Did Not Finish.");
    expect(committedText(0, 1)).toBe("Added 1 book to Did Not Finish.");
  });
});

describe("uploadNotes", () => {
  it("says what a Goodreads file held", () => {
    expect(uploadNotes(upload("goodreads", { kept: 3, dropped_dupe_in_csv: 1, dropped_bad_shelf: 4 }, 2)))
      .toEqual(["Parsed 3 books from Goodreads, skipped 2 already in your library, 1 duplicate(s) in the file."]);
  });
  it("adds what a StoryGraph reader should check", () => {
    expect(uploadNotes(upload("storygraph", { kept: 1, dropped_bad_shelf: 2, rereads: 1, dnf_year_guessed: 2 })))
      .toEqual([
        "Parsed 1 book from StoryGraph, 2 with no reading status (usually extra editions).",
        "1 book read more than once: the latest read is the one imported.",
        "2 books you didn't finish had no date, so the year you added them is filled in. Change any that are wrong.",
      ]);
  });
});
