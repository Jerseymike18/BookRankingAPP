/** Pure parsing/formatting behind components/CountUp.tsx (unit-tested). */

const NUM = /^([^\d-]*)(-?[\d,]*\d(?:\.\d+)?)(.*)$/;

export type Countable = { pre: string; value: number; decimals: number; grouped: boolean; post: string };

/** Split "1,204 books" into prefix / number / suffix, keeping the number's
 *  decimals and grouping so every frame is formatted like the final text. */
export function parseCountable(text: string): Countable | null {
  const m = NUM.exec(text);
  if (!m) return null;
  const raw = m[2];
  const value = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(value)) return null;
  const dot = raw.indexOf(".");
  return { pre: m[1], value, decimals: dot < 0 ? 0 : raw.length - dot - 1, grouped: raw.includes(","), post: m[3] };
}

export function formatFrame(p: Countable, v: number): string {
  const n = p.grouped
    ? v.toLocaleString("en-US", { minimumFractionDigits: p.decimals, maximumFractionDigits: p.decimals })
    : v.toFixed(p.decimals);
  return `${p.pre}${n}${p.post}`;
}
