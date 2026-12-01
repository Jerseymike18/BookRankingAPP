/** An Amazon books search for a title + author — a plain search link, no
 *  affiliate tag and nothing about the reader in it. A search rather than a
 *  product page because the app has no ASINs, and a search lands on the right
 *  book (and its editions) without guessing one. */
export function amazonSearchUrl(title: string, author: string): string {
  const q = [title, author].map((s) => s.trim()).filter(Boolean).join(" ");
  return `https://www.amazon.com/s?${new URLSearchParams({ k: q, i: "stripbooks" })}`;
}
