// Only the fallback design is shared by series. Image lookup stays title + author.
export function jacketDesign(title: string, author: string, series?: string | null) {
  const key = (series?.trim() || author.trim() || title.trim())
    .normalize("NFC").toLowerCase().replace(/\s+/g, " ");
  let hash = 0;
  for (const char of key) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  return (hash % 6) + 1;
}

export function volumeLabel(value?: string | number | null) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 99) return raw;
  return ["", "X", "XX", "XXX", "XL", "L", "LX", "LXX", "LXXX", "XC"][Math.floor(n / 10)]
    + ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][n % 10];
}

// Leave other providers and the shared cache untouched. Request a real 404
// for missing large images instead of Open Library's blank pixel.
export function largeCover(url: string) {
  return /^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-M\.jpg$/.test(url)
    ? url.replace("-M.jpg", "-L.jpg?default=false") : null;
}
