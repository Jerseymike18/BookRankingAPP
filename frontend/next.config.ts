import type { NextConfig } from "next";

// Baseline security headers applied to every response. CSP is intentionally
// permissive on styles/images ('unsafe-inline' for Tailwind's injected styles and
// KaTeX CSS; data: for inline SVG/PNG) but blocks framing and object embeds. Tune
// `connect-src` if the API/Supabase origins change.
//
// `next dev` (HMR + React Refresh) needs 'unsafe-eval', so it's added only in
// development — production keeps the tighter script-src.
const isDev = process.env.NODE_ENV !== "production";
const scriptSrc = isDev
  ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
  : "script-src 'self' 'unsafe-inline'";

// In local dev the API is a DIFFERENT ORIGIN from the page (uvicorn on :8000,
// next on :3000), so every browser-side call to it — every write flow, and the
// export download — is blocked by `connect-src 'self'` unless the local backend
// is named. The hosted build never showed this because its API is on
// *.up.railway.app, which is listed. Development only: production keeps exactly
// the origins it had.
const connectSrc =
  // openlibrary.org + itunes.apple.com: the browser looks book covers up itself
  // (lib/covers.ts) — Open Library first, Apple Books for what it lacks.
  "connect-src 'self' https://*.supabase.co https://*.up.railway.app https://openlibrary.org https://itunes.apple.com" +
  (isDev ? " http://localhost:* http://127.0.0.1:*" : "");

// The camera is for our own pages only, to scan a book's barcode (BarcodeScanner). The
// read-only showcase has nothing to scan into, so it stays off there.
const camera = process.env.NEXT_PUBLIC_STATIC_DATA === "1" ? "camera=()" : "camera=(self)";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: `${camera}, microphone=(), geolocation=()` },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      // Book covers: Open Library (redirecting to archive.org storage), and Apple
      // Books' artwork CDN for the ones Open Library lacks.
      "img-src 'self' data: https://covers.openlibrary.org https://archive.org https://*.archive.org https://*.mzstatic.com",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      // Both already fall back to default-src 'self'; stated explicitly so a
      // future tightening of default-src can't silently break PWA install or
      // service-worker registration.
      "manifest-src 'self'",
      "worker-src 'self'",
      scriptSrc,
      connectSrc,
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  // Client-side router cache. Every page here is `force-dynamic`, and Next's
  // default for a dynamic route is `staleTimes.dynamic: 0` — so switching BACK to
  // a tab you were just on discards the rendered payload and refetches the whole
  // page (SSR + several backend calls) from scratch. 30s means a revisit inside
  // that window renders instantly from memory and revalidates in the background.
  //
  // Chosen at 30s because the data behind these pages only changes when the reader
  // themselves writes something, and every mutation path already calls
  // `router.refresh()`, which busts this cache regardless of age. So the staleness
  // this can actually show is limited to a change made in ANOTHER tab or on another
  // device within the last 30 seconds.
  experimental: {
    staleTimes: {
      dynamic: 30,
      static: 180,
    },
  },

  // The showcase reads its snapshot from disk on the server (`getJSON` in
  // lib/api/http.ts) through an import the bundler is told to ignore, so file
  // tracing can't see it. Next 16.2 happened to include public/data anyway;
  // 16.5 doesn't, and every showcase page failed on Vercel. Only the static
  // build needs it. `next start` never shows this: locally the files are there.
  ...(process.env.NEXT_PUBLIC_STATIC_DATA === "1" && {
    outputFileTracingIncludes: { "/*": ["./public/data/**/*"] },
  }),

  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },

  // The Fiction / Nonfiction section split was collapsed into an in-page
  // Fiction / Nonfiction / All toggle on each view (2026 nav redesign). The old
  // per-type paths now redirect to the single canonical route, seeding the
  // toggle via ?type=. Read Queue is de-duplicated to one route (under Reading);
  // the old `/nonfiction/read-queue` folds in with ?type=nonfiction.
  async redirects() {
    return [
      // Rankings is its own page again (app/rankings), split from Stats.
      { source: "/fiction/rankings", destination: "/rankings?type=fiction", permanent: false },
      { source: "/nonfiction/rankings", destination: "/rankings?type=nonfiction", permanent: false },
      { source: "/fiction/tier-list", destination: "/tier-list?type=fiction", permanent: false },
      { source: "/nonfiction/tier-list", destination: "/tier-list?type=nonfiction", permanent: false },
      { source: "/fiction/series", destination: "/series?type=fiction", permanent: false },
      { source: "/nonfiction/series", destination: "/series?type=nonfiction", permanent: false },
      { source: "/fiction/timeline", destination: "/timeline?type=fiction", permanent: false },
      { source: "/nonfiction/timeline", destination: "/timeline?type=nonfiction", permanent: false },
      { source: "/fiction/reading", destination: "/", permanent: false },
      { source: "/nonfiction/reading", destination: "/", permanent: false },
      { source: "/nonfiction/read-queue", destination: "/read-queue?type=nonfiction", permanent: false },
      // Genre Prediction is Predict's Genres view now, not a page of its own.
      { source: "/predict/genres", destination: "/predict?view=genres", permanent: false },
    ];
  },
};

export default nextConfig;
