import { componentLabel } from "./format";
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

export function finishReflection(kind: BookKind, scores: Record<string, number>) {
  const rated = Object.entries(scores).filter(([, value]) => Number.isFinite(value) && value > 0);
  const high = Math.max(...rated.map(([, value]) => value));
  const leaders = rated.filter(([, value]) => value === high);
  // Don't single out an arbitrary strength on a flat or widely tied scorecard.
  if (leaders.length === rated.length || leaders.length > 2) {
    return { highlight: null, prompt: "What will you remember about this book?" };
  }
  const [first] = leaders[0];
  const prompt = first === "Originality"
    ? kind === "fiction" ? "What made this world feel unlike any other?" : "Which idea caught you by surprise?"
    : prompts[first] ?? "Which part did you most enjoy?";
  return {
    highlight: { label: leaders.map(([key]) => componentLabel(key, kind)).join(" and "), score: high },
    prompt,
  };
}
