import { componentValue, type ComponentDef, type CorrRow } from "./analytics";
import type { Book } from "./types";

// Keep the Lab's original correlation (including its worldbuilding convention).
// An unscored book must never become an example of a low rating.
export function scoredExamples(books: Book[], comp: ComponentDef) {
  return books.flatMap(book => {
    const score = componentValue(book, comp);
    return score != null && score > 0 && Number.isFinite(score) && Number.isFinite(book.wa)
      ? [{ book, score }] : [];
  });
}

export function dnaTraits(books: Book[], fingerprint: CorrRow[]) {
  return fingerprint.filter(({ comp, r }) => {
    if (r == null || r <= 0) return false;
    const scores = scoredExamples(books, comp);
    return scores.length >= 4 && scores.some(s => s.score !== scores[0].score);
  }).slice(0, 3);
}

export function traitExamples(books: Book[], comp: ComponentDef) {
  const samples = scoredExamples(books, comp)
    .sort((a, b) => b.book.wa - a.book.wa || a.book.title.localeCompare(b.book.title));
  const byScore = [...samples].sort((a, b) => b.score - a.score);
  const favorites = samples.slice(0, Math.ceil(samples.length / 4));
  const example = byScore.find(s => favorites.includes(s));
  // A strict lower-half cut keeps a tie at the middle from looking exceptional.
  const middle = byScore[Math.floor((samples.length - 1) / 2)]?.score;
  const exception = favorites.find(s => s !== example && s.score < middle && s.score < example!.score);
  const runnerUp = byScore.find(s => s !== example);
  return { example, exception, runnerUp, count: samples.length };
}

// Editorial labels only. A title follows the selected shelf, never feeds scoring,
// and cannot change when a reader simply browses a different example.
const portraits = {
  Story: ["The Page Turner", "One more chapter is a familiar bargain. A story that keeps moving can carry you late into the night."],
  Character: ["The Kindred Spirit", "You follow people through a story. What they want, what they hide and what they risk can stay with you long after the ending."],
  Aesthetics: ["The Stylist", "A single sentence can make you slow down. The voice telling a story is part of the pleasure of reading it."],
  Theme: ["The Philosopher", "The best books leave you with a question you keep turning over after you close the cover."],
  Worldbuilding: ["The World Architect", "You like a world that feels inhabited. Its hidden rules, old histories and little details are part of the adventure."],
  "Character+Story": ["The Story Weaver", "You love the moment a character makes a choice and the whole plot changes shape. A great twist feels earned when you understand the person behind it."],
  "Story+Theme": ["The Puzzle Solver", "You enjoy a plot that gives you something to think through. The ending is richer when it changes what the beginning meant."],
  "Aesthetics+Story": ["The Storyteller", "You want to know what happens next, and you savor the way the story is told along the way."],
  "Character+Theme": ["The Humanist", "Big questions come alive for you when a character has to live with the answer."],
  "Aesthetics+Character": ["The Portrait Artist", "A distinct voice draws you close. You remember the people in a book by the way they sound."],
  "Aesthetics+Theme": ["The Poet", "You treasure the lines that give a difficult idea its perfect shape."],
} as const;

export function readerPortrait(books: Book[], traits: CorrRow[]) {
  const [lead, next] = traits;
  if (!lead || (lead.r ?? 0) < .3) return null;
  const first = lead.comp.category;
  const blend = next && next.comp.category !== first && (next.r ?? 0) >= lead.r! - .1 &&
    next.r! >= .3 && first !== "Worldbuilding" && next.comp.category !== "Worldbuilding";
  const key = blend ? [first, next.comp.category].sort().join("+") : first;
  const [name, description] = portraits[key as keyof typeof portraits] ?? portraits[first];
  const evidence = blend ? [lead, next] : [lead];
  return {
    name, description, evidence,
    early: evidence.some(t => scoredExamples(books, t.comp).length < 10),
  };
}
