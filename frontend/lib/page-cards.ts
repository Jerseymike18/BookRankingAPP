// Stable keys are saved per page. Labels may change without resetting preferences.
export const cardsByPage = {
  "/": {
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
    "year": "Books this year",
    "bet": "Best bet to read",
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
    "profile": "Your reading profile",
    "favorite": "What drives a favorite",
    "sharp": "Where you rate sharply",
    "radar": "Your taste in five dimensions",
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
    "champions": "Category champions",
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
export function cardChoices(page: CardPage, nonfictionFirst: boolean, visible: string[], hidden: string[]) {
  const entries = Object.entries(cardsByPage[page]);
  if (page === "/" && nonfictionFirst) {
    const shelf = entries.filter(([id]) => id.startsWith("nonfiction-"));
    const first = entries.findIndex(([id]) => id.startsWith("fiction-"));
    entries.splice(entries.indexOf(shelf[0]), shelf.length);
    entries.splice(first, 0, ...shelf);
  }
  // Wrapped shows a single slide at a time. Its registry follows the story.
  if (page === "/wrapped") return entries;
  const active = new Set([...visible, ...hidden]);
  const live = [...new Set(visible)].filter(id => !hidden.includes(id) && entries.some(([key]) => key === id));
  const labels: Record<string, string> = cardsByPage[page];
  let index = 0;
  return [
    ...entries.filter(([id]) => active.has(id)).map(([id]) => {
      const key = hidden.includes(id) ? id : live[index++];
      return [key, labels[key]] as const;
    }),
    ...entries.filter(([id]) => !active.has(id)),
  ];
}
