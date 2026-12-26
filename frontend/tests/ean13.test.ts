import { describe, expect, it } from "vitest";
import { decodeBlurredRow, decodeImage, decodeRow, validEan13 } from "../lib/ean13";

// A separate, bit-string encoder: the standard's own tables, not the reader's run widths.
const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const FIRST = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
const flip = (s: string) => [...s].map((c) => (c === "1" ? "0" : "1")).join("");
const encode = (c: string) =>
  "101" + [...c.slice(1, 7)].map((d, i) => (FIRST[+c[0]][i] === "L" ? L[+d] : [...flip(L[+d])].reverse().join(""))).join("") +
  "01010" + [...c.slice(7)].map((d) => flip(L[+d])).join("") + "101";

/** One row: quiet margins, `px` pixels a module (fractions blend like a camera's), blurred. */
function row(code: string, px: number, { paper = 230, ink = 40, blur = 1, shade = 0 } = {}): number[] {
  const bits = "0".repeat(11) + encode(code) + "0".repeat(11);
  const n = Math.floor(bits.length * px);
  const sharp = Array.from({ length: n }, (_, i) => {
    let v = 0;
    for (let s = 0; s < 8; s++) v += bits[Math.floor((i + (s + 0.5) / 8) / px)] === "1" ? ink : paper;
    return (v / 8) * (1 - (shade * i) / n);
  });
  return sharp.map((_, i) => {
    let t = 0, k = 0;
    for (let d = -blur; d <= blur; d++) if (sharp[i + d] !== undefined) { t += sharp[i + d]; k++; }
    return t / k;
  });
}

const CODES = ["9780441013593", "9780765326355", "9781635575637", "9791032305690", "9780679734505"];

describe("decodeRow", () => {
  it("reads book barcodes, large and small, and upside down", () => {
    for (const code of CODES) {
      for (const px of [2.37, 3.1, 6]) {
        expect(decodeRow(row(code, px))).toBe(code);
        expect(decodeRow(row(code, px).reverse())).toBe(code);
      }
    }
  });
  it("reads a small sharp one", () => {
    for (const code of CODES) expect(decodeRow(row(code, 1.5, { blur: 0 }))).toBe(code);
  });
  it("copes with a shadow, faint ink and a dark cover beside it", () => {
    expect(decodeRow(row(CODES[0], 2.6, { shade: 0.5 }))).toBe(CODES[0]);
    expect(decodeRow(row(CODES[1], 2.6, { ink: 120, paper: 180 }))).toBe(CODES[1]);
    expect(decodeRow([...Array(80).fill(20), ...row(CODES[2], 2.6), ...Array(80).fill(20)])).toBe(CODES[2]);
  });
  it("reads a shop barcode as its 13 digits, so the sheet can say it isn't the book's", () => {
    expect(decodeRow(row("0076783007994", 3))).toBe("0076783007994");
  });
  it("finds nothing in blank paper, a cut-off barcode or a wrong check digit", () => {
    expect(decodeRow(Array(600).fill(200))).toBeNull();
    expect(decodeRow(row(CODES[0], 3).slice(0, 250))).toBeNull();
    expect(decodeRow(row("9780441013594", 3))).toBeNull();
  });
  it("makes nothing up from random stripes", () => {
    let seed = 1;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let k = 0; k < 3000; k++) {
      const stripes: number[] = [];
      for (let on = 0; stripes.length < 500; on ^= 1) stripes.push(...Array(2 + Math.floor(rnd() * 7)).fill(on ? 30 : 220));
      expect(decodeRow(stripes)).toBeNull();
      expect(decodeBlurredRow(stripes)).toBeNull();
    }
  });
});

describe("decodeImage", () => {
  const picture = (r: number[], sideways: boolean) => {
    const long = r.length, short = 60, [w, h] = sideways ? [short, long] : [long, short];
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.fill(r[sideways ? y : x], (y * w + x) * 4, (y * w + x) * 4 + 3);
    return { data, width: w, height: h };
  };
  it("reads it level or sideways", () => {
    expect(decodeImage(picture(row(CODES[0], 2.5), false))).toBe(CODES[0]);
    expect(decodeImage(picture(row(CODES[0], 2.5), true))).toBe(CODES[0]);
  });
  it("reads one too blurred to read as it is", () => {
    const soft = row(CODES[2], 2.1);
    expect(decodeRow(soft)).toBeNull();
    expect(decodeImage(picture(soft, false))).toBe(CODES[2]);
  });
});

it("checks the check digit", () => {
  expect(CODES.every(validEan13)).toBe(true);
  expect(validEan13("9780441013590")).toBe(false);
  expect(validEan13("978044101359")).toBe(false);
});
