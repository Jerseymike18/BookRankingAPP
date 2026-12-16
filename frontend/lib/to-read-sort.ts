type Item = {
  rec: {
    title: string;
    wa: number | null;
    predicted_rank: number | null;
    upside?: number;
    components: Record<string, number | null>;
    category_avgs: Record<string, number>;
  };
  moodScore: number | null;
};

export function bookSortValue({ rec, moodScore }: Item, field: string) {
  if (field === "mood") return moodScore;
  if (field === "wa") return rec.wa;
  if (field === "upside") return rec.upside ?? rec.wa;
  if (field.startsWith("comp:")) return rec.components[field.slice(5)] ?? null;
  return rec.category_avgs[field] ?? null;
}

export function sortBooks<T extends Item>(items: T[], field: string, dir: "asc" | "desc", hasMoods: boolean) {
  const byRank = field === "mood" && !hasMoods;
  const key = byRank ? "wa" : field;
  const sign = dir === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const x = bookSortValue(a, key);
    const y = bookSortValue(b, key);
    const title = () => a.rec.title.localeCompare(b.rec.title);
    if (x == null || !Number.isFinite(x)) return Number.isFinite(y) ? 1 : title();
    if (y == null || !Number.isFinite(y)) return -1;
    if (byRank) {
      // A smaller rank means a higher prediction. Unranked scores follow ranked ones.
      const ra = a.rec.predicted_rank;
      const rb = b.rec.predicted_rank;
      if (ra == null && rb != null) return 1;
      if (rb == null && ra != null) return -1;
      if (ra != null && rb != null && ra !== rb) return sign * (rb - ra);
    }
    return sign * (x - y) || title();
  });
}
