import { componentLabel } from "./format";
import { COMPONENT_CATEGORIES_BY_KIND } from "./component-schema";
import { isQuickRated } from "./quick-rating";
import type { BookKind } from "./types";

const prompts: Record<string, string> = {
  Plot: "Which turn in the story would you love to experience again?",
  Action: "Which scene made you hold your breath?",
  Ending: "What did the last page change for you?",
  Depth: "Which character would you follow into another book?",
  "Emotional Impact": "Which moment can you still feel?",
  Motivations: "Whose choice made you see them differently?",
  Prose: "Is there a line you want to remember?",
  Narration: "How would you describe the voice in your head as you read?",
  Insights: "What do you see differently now?",
  "Thought-Provokingness": "What question are you still turning over?",
  Depth2: "Where in this world would you spend a day?",
  Integration: "How did this world shape a choice someone made?",
  Informativeness: "What’s one thing you want to tell a friend?",
  Accuracy: "Which detail earned your trust?",
  Argumentation: "Which argument would you bring to a conversation?",
  Evidence: "Which piece of evidence will you remember?",
  Clarity: "What finally clicked for you?",
  Structure: "How did the pieces come together for you?",
  Voice: "What would you ask the author over coffee?",
};

/** The question that stands for a whole category, for a quick-rated book. */
const categoryPrompts: Record<string, string> = {
  Story: prompts.Ending, Character: prompts["Emotional Impact"], Aesthetics: prompts.Prose,
  Theme: prompts.Insights, Worldbuilding: prompts.Depth2, Substance: prompts.Informativeness,
  Reasoning: prompts.Argumentation, Exposition: prompts.Clarity, Impact: prompts.Insights,
};

/** Each category's one score when the whole book was rated that way, else null:
 *  its parts were never judged apart, so none may be named as the standout. */
function quickScores(kind: BookKind, scores: Record<string, number>): [string, number][] | null {
  const cats = Object.entries(COMPONENT_CATEGORIES_BY_KIND[kind])
    .map(([cat, comps]) => [cat, comps.map((c) => scores[c])] as const)
    .filter(([, vals]) => vals.some((v) => v > 0));
  return isQuickRated(cats.map(([, vals]) => vals)) ? cats.map(([cat, vals]) => [cat, vals[0]]) : null;
}

export function finishReflection(kind: BookKind, scores: Record<string, number>) {
  const byCategory = quickScores(kind, scores);
  const rated = byCategory ?? Object.entries(scores).filter(([, value]) => Number.isFinite(value) && value > 0);
  const high = Math.max(...rated.map(([, value]) => value));
  const leaders = rated.filter(([, value]) => value === high);
  // Don't single out an arbitrary strength on a flat or widely tied scorecard.
  if (leaders.length === rated.length || leaders.length > 2) {
    return { highlight: null, prompt: "What will you remember about this book?" };
  }
  const [first] = leaders[0];
  if (byCategory) return {
    highlight: { label: leaders.map(([cat]) => cat).join(" and "), score: high },
    prompt: categoryPrompts[first],
  };
  const prompt = first === "Originality"
    ? kind === "fiction" ? "What made this world feel unlike any other?" : "Which idea caught you by surprise?"
    : prompts[first] ?? "Which part did you most enjoy?";
  return {
    highlight: { label: leaders.map(([key]) => componentLabel(key, kind)).join(" and "), score: high },
    prompt,
  };
}
