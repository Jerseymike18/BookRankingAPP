/**
 * Reads a book's barcode (EAN-13) from a greyscale picture.
 *
 * iPhones have no built-in web barcode reader, and one that behaves the same on every
 * phone is small: a book barcode is 13 digits, each a fixed pattern of bars, with a check
 * digit. Pure (no camera, no DOM); components/BarcodeScanner.tsx feeds it video frames.
 */

/** Widths of the four runs (bar/space) of each digit, in the left-hand "L" pattern. The
 *  right half uses the same widths; the "G" pattern is the same widths reversed. */
const WIDTHS = [
  [3, 2, 1, 1], [2, 2, 2, 1], [2, 1, 2, 2], [1, 4, 1, 1], [1, 1, 3, 2],
  [1, 2, 3, 1], [1, 1, 1, 4], [1, 3, 1, 2], [1, 2, 1, 3], [3, 1, 1, 2],
];
/** Which of the six left digits use the "G" pattern spells the first digit. */
const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

/** Are these 13 digits a valid EAN-13 (check digit included)? */
export function validEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  const sum = [...code].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0;
}

/** Where a row of brightness crosses from light to dark and back, to a fraction of a pixel.
 *  Compared with the local mid-brightness, so a shadow across the page is no trouble. */
function edges(row: ArrayLike<number>): { at: number[]; firstDark: boolean } {
  const n = row.length;
  const reach = Math.max(8, Math.round(n / 24));
  // The darkest / brightest value within `reach` either side, block by block.
  const blocks = Math.ceil(n / reach);
  const lo = new Array<number>(blocks).fill(255);
  const hi = new Array<number>(blocks).fill(0);
  for (let i = 0; i < n; i++) {
    const b = Math.floor(i / reach);
    if (row[i] < lo[b]) lo[b] = row[i];
    if (row[i] > hi[b]) hi[b] = row[i];
  }
  const mids = lo.map((_, b) => {
    const from = Math.max(0, b - 1), to = Math.min(blocks, b + 2);
    const min = Math.min(...lo.slice(from, to)), max = Math.max(...hi.slice(from, to));
    // Too flat to hold bars: call it paper.
    return max - min < 24 ? min - 1 : (min + max) / 2;
  });
  const mid = (i: number) => {      // straight line between block centres
    const p = Math.min(Math.max(i / reach - 0.5, 0), blocks - 1);
    const b = Math.min(Math.floor(p), blocks - 1);
    return mids[b] + (mids[Math.min(b + 1, blocks - 1)] - mids[b]) * (p - b);
  };
  const at: number[] = [];
  let prev = row[0] - mid(0);
  const firstDark = prev < 0;
  for (let i = 1; i < n; i++) {
    const cur = row[i] - mid(i);
    if (prev < 0 !== cur < 0) at.push(i - 1 + prev / (prev - cur));
    prev = cur;
  }
  return { at, firstDark };
}

/** The digit whose four runs these are, and how far off it was; null when none is close. */
function digit(e: number[], from: number, reversed: boolean): { d: number; off: number } | null {
  const unit = (e[from + 4] - e[from]) / 7;
  let best = -1, bestOff = Infinity, second = Infinity;
  for (let d = 0; d < 10; d++) {
    let off = 0;
    for (let k = 0; k < 4; k++) {
      const want = WIDTHS[d][reversed ? 3 - k : k];
      off += Math.abs((e[from + k + 1] - e[from + k]) / unit - want);
    }
    if (off < bestOff) { second = bestOff; bestOff = off; best = d; } else if (off < second) second = off;
  }
  return bestOff < 1.7 && second - bestOff > 0.25 ? { d: best, off: bestOff } : null;
}

/** Are the runs from `from` all about one module wide? (the guard bars) */
function guard(e: number[], from: number, count: number, unit: number): boolean {
  for (let k = 0; k < count; k++) {
    const w = (e[from + k + 1] - e[from + k]) / unit;
    if (w < 0.35 || w > 1.75) return false;
  }
  return true;
}

/** `strict` is the most the digits may be off on average (each is allowed up to 1.7). */
function decodeEdges(e: number[], firstDark: boolean, strict: number): string | null {
  // 3 guard + 24 + 5 middle + 24 + 3 guard runs = 59 runs, 60 edges, 95 modules.
  for (let s = firstDark ? 1 : 0; s + 59 < e.length; s += 2) {
    const unit = (e[s + 59] - e[s]) / 95;
    if (unit < 0.8 || !guard(e, s, 3, unit) || !guard(e, s + 27, 5, unit) || !guard(e, s + 56, 3, unit)) continue;
    let left = "", parity = "", right = "", ok = true, off = 0;
    for (let i = 0; i < 6 && ok; i++) {
      const at = s + 3 + i * 4;
      const l = digit(e, at, false), g = digit(e, at, true);
      const useG = !l || (g !== null && g.off < l.off);
      const hit = useG ? g : l;
      if (!hit) ok = false;
      else { left += hit.d; parity += useG ? "G" : "L"; off += hit.off; }
    }
    for (let i = 0; i < 6 && ok; i++) {
      const hit = digit(e, s + 32 + i * 4, false);
      if (!hit) ok = false; else { right += hit.d; off += hit.off; }
    }
    if (!ok || off / 12 > strict) continue;
    const first = FIRST.indexOf(parity);
    const code = `${first}${left}${right}`;
    if (first >= 0 && validEan13(code)) return code;
  }
  return null;
}

/** Undo some blur: push each point away from the average of its surroundings. Soft focus
 *  is what a phone held close gives, and it hides the one-module bars first. */
function sharpen(row: ArrayLike<number>, reach: number, amount: number): Float32Array {
  const n = row.length;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = row[Math.max(0, i - reach)], b = row[Math.min(n - 1, i + reach)];
    out[i] = row[i] + amount * (2 * row[i] - a - b);
  }
  return out;
}

function decodeEitherWay(row: ArrayLike<number>, strict: number): string | null {
  const { at, firstDark } = edges(row);
  if (at.length < 60) return null;
  const forward = decodeEdges(at, firstDark, strict);
  if (forward) return forward;
  const end = row.length - 1;
  const lastDark = firstDark !== (at.length % 2 === 1);
  return decodeEdges(at.map((x) => end - x).reverse(), lastDark, strict);
}

/** The EAN-13 along one row of brightness values (0–255), read either way round. */
export function decodeRow(row: ArrayLike<number>): string | null {
  return decodeEitherWay(row, 1.7);
}

/** The same for a blurred row, sharpened first. Sharpening can also invent bars, so the
 *  digits must be cleaner, and decodeImage wants a second row to agree. */
export function decodeBlurredRow(row: ArrayLike<number>): string | null {
  return decodeEitherWay(sharpen(row, 2, 0.7), 0.9) ?? decodeEitherWay(sharpen(row, 4, 0.7), 0.9);
}

const LINES = 15;
const SLOPES = [0, 0.12, -0.12, 0.25, -0.25];

/** The first barcode found in an RGBA picture (a canvas's ImageData), or null. Tries rows
 *  from the middle outwards, level and tilted, then the same for a sideways barcode. */
export function decodeImage(img: { data: ArrayLike<number>; width: number; height: number }): string | null {
  const { data, width: w, height: h } = img;
  const grey = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    return (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  };
  const seen = new Set<string>();      // read once from a sharpened row
  for (const across of [true, false]) {
    const long = across ? w : h, short = across ? h : w;
    if (long < 96 || short < 3) continue;
    const row = new Float32Array(long);
    for (const slope of SLOPES) {
      for (let n = 0; n < LINES; n++) {
        const step = Math.ceil(n / 2) * (n % 2 ? 1 : -1);
        const mid = short / 2 + (step * short) / (LINES + 1);
        for (let i = 0; i < long; i++) {
          // Three neighbouring pixels averaged: the bars run that way, noise doesn't.
          const y = Math.min(Math.max(Math.round(mid + (i - long / 2) * slope), 1), short - 2);
          row[i] = across
            ? (grey(i, y - 1) + grey(i, y) + grey(i, y + 1)) / 3
            : (grey(y - 1, i) + grey(y, i) + grey(y + 1, i)) / 3;
        }
        const code = decodeRow(row);
        if (code) return code;
        const maybe = decodeBlurredRow(row);
        if (maybe && seen.has(maybe)) return maybe;
        if (maybe) seen.add(maybe);
      }
    }
  }
  return null;
}
