import type { Recommendation } from "./types";

/** A To-Read row as the lists need it, from a full snapshot row: the same shape the
 *  server's `/api/read-queue?lean=1` sends (no blurb, no `why`, components to 4 decimals).
 *  The read-only build has no server to ask, so it trims its own file before the page
 *  is sent. */
export function leanRecommendation(rec: Recommendation): Recommendation {
  const lean: Recommendation = {
    ...rec,
    components: Object.fromEntries(Object.entries(rec.components).map(
      ([name, v]) => [name, v == null ? v : Math.round(v * 1e4) / 1e4])),
  };
  delete lean.blurb;
  delete lean.why;
  return lean;
}
