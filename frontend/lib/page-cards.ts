// Stable keys are saved per page. Labels may change without resetting preferences.
export const cardsByPage = {
  "/": {
    "start": "Getting started",
    "wrap": "Reading Wrapped",
    "fiction-now": "Fiction · current or upcoming",
    "fiction-last": "Fiction · last read",
    "fiction-next": "Fiction · reading next",
    "fiction-best": "Fiction · best of the year",
    "nonfiction-now": "Nonfiction · current or upcoming",
    "nonfiction-last": "Nonfiction · last read",
    "nonfiction-next": "Nonfiction · reading next",
    "nonfiction-best": "Nonfiction · best of the year",
    "top": "Your top three",
    "bet": "Picked for you · Fiction",
    "year": "Books this year",
    "series": "Top series",
    "accuracy": "Prediction accuracy",
    "continue": "Continue a series"
  },
  "/stats": {
    "books": "Books read",
    "words": "Words read",
    "avg": "Average rating",
    "authors": "Authors",
    "pace": "Reading pace",
    "goal": "Reading goal",
    "month": "Monthly activity",
    "year": "Books by year",
    "leaders": "All-time leaders"
  },
  "/rankings": {
    "podium": "Rankings podium"
  },
  "/profile": {
    "top": "Your #1",
    "high": "S tier and above",
    "genre": "Most-read genre",
    "books": "Books read",
    "words": "Words read",
    "year": "Read this year",
    "avg": "Average total score",
    "fiction": "Fiction tiers",
    "nonfiction": "Nonfiction tiers"
  },
  "/analytics": {
    "profile": "Reader profile",
    "evolution": "Reading evolution",
    "favorite": "What drives a favorite",
    "sharp": "Where you rate sharply",
    "radar": "Category averages",
    "genre": "Genre affinity",
    "authors": "Favorite authors and consistency",
    "length": "Do you reward length?",
    "links": "What travels together"
  },
  "/year-in-review": {
    "books": "Books read",
    "pages": "Pages read",
    "words": "Words read",
    "avg": "Average WA",
    "long": "Longest book",
    "covers": "Every book",
    "top": "Your top five",
    "high": "S+ this year",
    "tiers": "Tier mix",
    "genres": "What you read most",
    "month": "Month by month",
    "predictions": "Prediction summary",
    "surprise": "Biggest pleasant surprise",
    "letdown": "Biggest letdown"
  },
  "/series-breakdown": {
    "score": "The score",
    "consistency": "Consistency",
    "peak": "Peak",
    "finale": "Finale",
    "trajectory": "Trajectory",
    "unfinished": "Unfinished",
    "evidence": "Evidence",
    "length": "Why there is no length bonus",
    "deviations": "Why deviations",
    "table": "Every series, term by term",
    "raw": "Reading the raw deviations"
  },
  "/track-record": {
    "headline": "Prediction accuracy",
    "raw": "Raw MAE",
    "baseline": "Naïve baseline",
    "rolling": "Prediction error over time",
    "actual": "Predicted vs. actual",
    "genre": "Accuracy by genre",
    "band": "Confidence band",
    "caveats": "Caveats"
  },
  "/calibration": {
    "fit": "R²",
    "sd": "Residual SD",
    "books": "Books",
    "coef": "Regression coefficients",
    "bias": "Per-genre bias and trust",
    "mae": "Engine MAE",
    "naive": "vs. naive",
    "half": "Within ±0.5",
    "one": "Within ±1.0",
    "correction": "Bias correction",
    "accuracy": "Per-genre accuracy",
    "components": "Per-component predictability",
    "memory": "WA MAE (memory)",
    "grounded": "WA MAE (grounded)",
    "sample": "Blind sample",
    "crowd": "Crowd / Reader / Neutral",
    "comparison": "Researcher comparison table",
    "online": "Trust the crowd",
    "reader": "Trust the reader"
  },
  "/delta-log": {
    "history": "Live forecast summary",
    "trend": "Recent forecast errors",
    "drift": "Component drift"
  },
  "/timeline": {
    "calendar": "Reading calendar",
    "years": "Year cards",
    "annual": "Category averages per year",
    "monthly": "Category averages per month"
  },
  "/methodology": {
    "genreWeight": "Genre to global weight",
    "authorWeight": "Author to genre weight",
    "reviews": "Reviews share",
    "taste": "Taste share",
    "move": "Average taste move",
    "spread": "Spread",
    "layers": "Influence by layer",
    "honest": "Honest MAE",
    "raw": "Raw MAE",
    "baseline": "Naïve baseline",
    "books": "Books tested"
  },
  "/series": {
    "podium": "Series podium"
  },
  "/wrapped": {
    "countdown": "Countdown",
    "year": "Year in books",
    "volume": "The sheer volume",
    "compare": "Against last year",
    "month": "Month by month",
    "pace": "Reading rhythm",
    "genres": "Genres",
    "authors": "Authors",
    "series": "Series life",
    "length": "Book length",
    "tiers": "Tiers",
    "champions": "Fiction category champions",
    "nonfiction-champions": "Nonfiction category champions",
    "predictions": "Predictions",
    "lowest": "Lowest rated",
    "top": "Top books",
    "best": "Book of the year",
    "type": "Reader type",
    "summary": "Summary"
  }
} as const;

export type CardPage = keyof typeof cardsByPage;
export type CardId = { [P in CardPage]: keyof typeof cardsByPage[P] }[CardPage];

export function hiddenCards(page: CardPage, value: unknown): string[] {
  return Array.isArray(value) ? Object.keys(cardsByPage[page]).filter(id => value.includes(id)) : [];
}

// Keep hidden cards in their original slots. Only the order of the two
// reading shelves changes with the reader's current books.
export function cardChoices(page: CardPage, nonfictionFirst: boolean) {
  const entries = Object.entries(cardsByPage[page]);
  if (page === "/" && nonfictionFirst) {
    const shelf = entries.filter(([id]) => id.startsWith("nonfiction-"));
    const first = entries.findIndex(([id]) => id.startsWith("fiction-"));
    entries.splice(entries.indexOf(shelf[0]), shelf.length);
    entries.splice(first, 0, ...shelf);
  }
  return entries;
}

// A section keeps its own headings, filters and grid. Only siblings move.
export const cardSections: Partial<Record<CardPage, CardId[][]>> = {
  "/": [
    ["fiction-now", "fiction-last", "fiction-next", "fiction-best"],
    ["nonfiction-now", "nonfiction-last", "nonfiction-next", "nonfiction-best"],
    ["top", "bet", "year", "series", "accuracy", "continue"],
  ],
  "/stats": [
    ["books", "words", "avg", "authors"],
    ["pace", "goal"],
    ["month", "year", "leaders"],
  ],
  "/profile": [
    ["top", "high", "genre"],
    ["books", "words", "year", "avg"],
    ["fiction", "nonfiction"],
  ],
  "/analytics": [
    ["favorite", "sharp", "radar", "genre", "authors", "length", "links"],
  ],
  "/track-record": [
    ["raw", "baseline"],
    ["rolling", "actual", "genre", "band", "caveats"],
  ],
  "/calibration": [
    ["fit", "sd", "books"],
    ["coef", "bias"],
    ["mae", "naive", "half", "one"],
    ["correction", "accuracy", "components"],
    ["memory", "grounded", "sample", "crowd"],
    ["online", "reader"],
  ],
  "/methodology": [
    ["reviews", "taste", "move", "spread"],
    ["genreWeight", "authorWeight"],
    ["honest", "raw", "baseline", "books"],
  ],
  "/series-breakdown": [
    ["consistency", "peak", "finale", "trajectory", "unfinished", "evidence"],
    ["length", "deviations", "table", "raw"],
  ],
  "/delta-log": [
    ["history", "trend", "drift"],
  ],
  "/year-in-review": [
    ["books", "pages", "words", "avg", "long"],
    ["covers", "top", "high"],
    ["tiers", "genres"],
    ["surprise", "letdown"],
  ],
  "/wrapped": [Object.keys(cardsByPage["/wrapped"]) as CardId[]],
};

// Persist only changed sections. Unknown, duplicate or retired IDs never
// create cards, and new cards keep their original positions.
export function cardOrder(page: CardPage, value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const group of cardSections[page] ?? []) {
    const known = [...new Set(value.filter(id => group.includes(id)))];
    let i = 0;
    const ordered = group.map(id => known.includes(id) ? known[i++] : id);
    if (ordered.some((id, j) => id !== group[j])) result.push(...ordered);
  }
  return result;
}

export function inCardOrder<T>(items: readonly T[], order: string[], id: (item: T) => string): T[] {
  const positions = new Map(order.map((key, index) => [key, index]));
  const moved = items.filter(item => positions.has(id(item)))
    .sort((a, b) => positions.get(id(a))! - positions.get(id(b))!);
  let i = 0;
  return items.map(item => positions.has(id(item)) ? moved[i++] : item);
}
