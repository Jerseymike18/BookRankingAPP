/** To-Read series filter: the series on a list, and who belongs to one. */

export const ALL_SERIES = "All series";

type HasSeries = { series: string; series_number?: number | null };

/** Every series on the list, A→Z, with how many of its books are on it. */
export function seriesOptions(recs: HasSeries[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of recs) {
    const s = r.series.trim();
    if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Reading order within one series; unnumbered entries go last. */
export function bySeriesNumber(a: HasSeries, b: HasSeries): number {
  return (a.series_number ?? Infinity) - (b.series_number ?? Infinity);
}
