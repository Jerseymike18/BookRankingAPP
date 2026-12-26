/** Wording for the library import that depends on which site the file came from.
 *  The server decides the site (library_csv.py, from the header row). */
import type { ImportStagingRow, ImportUploadResult } from "./types";

const SOURCE_NAME: Record<string, string> = {
  goodreads: "Goodreads",
  storygraph: "StoryGraph",
};

export function importSourceName(source: string | null | undefined): string {
  return SOURCE_NAME[source ?? ""] ?? "the site you imported from";
}

const books = (n: number) => `${n} book${n === 1 ? "" : "s"}`;

/** Can this row be committed as it stands? A read book never is: it waits to be
 *  rated. A did-not-finish book also needs the year it was abandoned. */
export function isCommittable(
  r: Pick<ImportStagingRow, "shelf" | "kind" | "genre" | "year_read">,
): boolean {
  if (r.shelf === "read" || !r.kind || !r.genre) return false;
  return r.shelf !== "did-not-finish" || r.year_read != null;
}

/** "Commit — add 12 to your predictions, 3 to Did Not Finish". */
export function commitLabel(predictions: number, dnf = 0): string {
  if (dnf === 0) return `Commit — add ${predictions} to your predictions`;
  if (predictions === 0) return `Commit — add ${dnf} to Did Not Finish`;
  return `Commit — add ${predictions} to your predictions, ${dnf} to Did Not Finish`;
}

/** What the commit did, as one sentence. */
export function committedText(predictions: number, dnf = 0): string {
  if (dnf === 0) return `Added ${books(predictions)} to your predictions.`;
  if (predictions === 0) return `Added ${books(dnf)} to Did Not Finish.`;
  return `Added ${books(predictions)} to your predictions and ${dnf} to Did Not Finish.`;
}

/** What the upload found, then anything about it the reader should check. */
export function uploadNotes(res: ImportUploadResult): string[] {
  const p = res.parse;
  const found = [`Parsed ${books(p.kept)} from ${importSourceName(res.source)}`];
  if (res.skipped_existing > 0) found.push(`skipped ${res.skipped_existing} already in your library`);
  if (p.dropped_dupe_in_csv > 0) found.push(`${p.dropped_dupe_in_csv} duplicate(s) in the file`);
  // StoryGraph lists every edition a reader touched; the extra ones carry no status.
  if (res.source === "storygraph" && p.dropped_bad_shelf > 0) {
    found.push(`${p.dropped_bad_shelf} with no reading status (usually extra editions)`);
  }
  const notes = [`${found.join(", ")}.`];
  if (p.rereads) {
    notes.push(`${books(p.rereads)} read more than once: the latest read is the one imported.`);
  }
  if (p.dnf_year_guessed) {
    notes.push(
      `${books(p.dnf_year_guessed)} you didn't finish had no date, so the year you added ` +
      `${p.dnf_year_guessed === 1 ? "it" : "them"} is filled in. Change any that are wrong.`);
  }
  return notes;
}
