/**
 * APPEARANCE — the reader's display settings, set in the Appearance sheet
 * (components/AppearanceSheet.tsx):
 *
 *   theme    light | dark | auto      → data-theme="dark" on <html>
 *   tint     full | subtle | off       → data-tint (cover-tint strength)
 *   density  comfortable | compact     → data-density (list-row height)
 *   text     small | default | large   → data-text (root font size)
 *   motion   reduced | auto | more     → data-motion="reduce" | "more"
 *   covers   covers | plain            → data-covers="plain": the title-initial
 *                                        tile instead of cover art, no cover
 *                                        lookups, and no cover tint
 *   score    hundredths | tenths       → useFmtScore() (8.74 vs 8.7 on book
 *                                        badges and rows; display only)
 *   rankings list | grid | table      → the Rankings layout, set by the
 *                                        Rankings page's own List / Grid /
 *                                        Table switch (no <html> attribute)
 *   shelf    auto | fiction | nonfiction → the shelf two-way pages open on
 *                                        when the URL names none. Kept in a
 *                                        COOKIE (SHELF_COOKIE), not
 *                                        localStorage, because those pages
 *                                        are server-rendered and pick the
 *                                        shelf before any script runs
 *                                        (lib/shelf.server.ts).
 *
 * The colours and sizes live in globals.css, keyed off those attributes. This
 * module only decides which attributes <html> carries. "auto" follows the
 * device (prefers-color-scheme) and keeps following it live; motion "auto"
 * likewise follows prefers-reduced-motion. JS that animates asks
 * reducedMotion() rather than the media query, so the choice wins there too.
 *
 * The same logic runs twice: as APPEARANCE_BOOT_SCRIPT, inlined in <head> so
 * the page paints right with no flash, and as the functions below, which the
 * sheet calls (they re-run the boot script's apply function). Keep the
 * defaults here and in the script in step.
 *
 * localStorage, not session: display preferences should outlive the tab (like
 * the notification mute in lib/notify.ts). They are device settings, so
 * sign-out leaves them alone. Nothing sensitive lives under these keys.
 */

export const APPEARANCE = {
  theme: { key: "trl:theme", options: ["light", "dark", "auto"], fallback: "auto" },
  tint: { key: "trl:tint", options: ["full", "subtle", "off"], fallback: "full" },
  density: { key: "trl:density", options: ["comfortable", "compact"], fallback: "comfortable" },
  text: { key: "trl:text", options: ["small", "default", "large"], fallback: "default" },
  motion: { key: "trl:motion", options: ["reduced", "auto", "more"], fallback: "auto" },
  covers: { key: "trl:covers", options: ["covers", "plain"], fallback: "covers" },
  score: { key: "trl:score", options: ["hundredths", "tenths"], fallback: "hundredths" },
  rankings: { key: "trl:rankings", options: ["list", "grid", "table"], fallback: "list" },
  shelf: { key: "trl-shelf", options: ["auto", "fiction", "nonfiction"], fallback: "auto" },
} as const;

export type AppearanceSetting = keyof typeof APPEARANCE;
export type AppearanceValue<S extends AppearanceSetting> = (typeof APPEARANCE)[S]["options"][number];
export type ThemePref = AppearanceValue<"theme">;

/** The one setting stored as a cookie (see the header). */
export const SHELF_COOKIE = APPEARANCE.shelf.key;

function readCookie(name: string): string | null {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : null;
}

function writeCookie(name: string, value: string | null): void {
  document.cookie = value == null
    ? `${name}=; path=/; max-age=0; SameSite=Lax`
    : `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; SameSite=Lax`;
}

/** A book score as the reader wants it shown: "8.74" or "8.7". */
export function formatScore(v: number, format: AppearanceValue<"score">): string {
  return v.toFixed(format === "tenths" ? 1 : 2);
}

export function parseSetting<S extends AppearanceSetting>(setting: S, raw: string | null | undefined): AppearanceValue<S> {
  const spec = APPEARANCE[setting];
  return ((spec.options as readonly string[]).includes(raw ?? "") ? raw : spec.fallback) as AppearanceValue<S>;
}

export function resolveTheme(pref: ThemePref, deviceDark: boolean): "light" | "dark" {
  return pref === "auto" ? (deviceDark ? "dark" : "light") : pref;
}

/** "reduce" | "more" | null — what data-motion should be. */
export function resolveMotion(pref: AppearanceValue<"motion">, deviceReduce: boolean): "reduce" | "more" | null {
  if (pref === "reduced" || (pref === "auto" && deviceReduce)) return "reduce";
  return pref === "more" ? "more" : null;
}

/** Whether JS animations (count-ups, chart reveals, FLIP, smooth scrolls)
 *  should be skipped: the resolved data-motion, set by the boot script. */
export function reducedMotion(): boolean {
  return typeof document !== "undefined" && document.documentElement.getAttribute("data-motion") === "reduce";
}

/** Sets the <html> attributes from the saved settings and the device — the
 *  same work as the boot script's a(), in TypeScript. Called by the Appearance
 *  switches and on every page load from the root layout (AppearanceSheet), so
 *  the settings take effect even where the inline boot script doesn't run
 *  (seen on signed-in pages in the owner's browsers, 2026-12-12; cause not
 *  pinned down). The boot script stays as the no-flash fast path. */
export function applyAppearance(): void {
  if (typeof document === "undefined") return;
  const r = document.documentElement;
  const deviceDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const deviceReduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const set = (name: string, value: string | null) => {
    if (value == null) r.removeAttribute(name);
    else if (r.getAttribute(name) !== value) r.setAttribute(name, value);
  };
  const t = resolveTheme(getSetting("theme"), deviceDark);
  set("data-theme", t === "dark" ? "dark" : null);
  r.style.colorScheme = t;
  const tint = getSetting("tint");
  set("data-tint", tint === APPEARANCE.tint.fallback ? null : tint);
  const density = getSetting("density");
  set("data-density", density === APPEARANCE.density.fallback ? null : density);
  const covers = getSetting("covers");
  set("data-covers", covers === APPEARANCE.covers.fallback ? null : covers);
  const text = getSetting("text");
  set("data-text", text === APPEARANCE.text.fallback ? null : text);
  set("data-motion", resolveMotion(getSetting("motion"), deviceReduce));
  const surface = getComputedStyle(r).getPropertyValue("--color-surface").trim();
  if (surface) document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", surface));
}

/** Keeps the attributes in step for the life of the page: applies now, and
 *  again when the device's dark / reduced-motion setting changes. Returns the
 *  cleanup. */
export function watchAppearance(): () => void {
  applyAppearance();
  const queries = ["(prefers-color-scheme: dark)", "(prefers-reduced-motion: reduce)"].map((q) => window.matchMedia(q));
  queries.forEach((q) => q.addEventListener?.("change", applyAppearance));
  return () => queries.forEach((q) => q.removeEventListener?.("change", applyAppearance));
}

/** Inlined in <head> by app/layout.tsx. Must stay self-contained ES5. Sets
 *  each data-* attribute only when it differs from the default, so a reader
 *  who never opens the sheet gets the same page as before (motion "auto"
 *  still sets data-motion="reduce" on a reduced-motion device). */
export const APPEARANCE_BOOT_SCRIPT = `(function(){try{
var S=${JSON.stringify(APPEARANCE)},m=window.matchMedia("(prefers-color-scheme: dark)"),q=window.matchMedia("(prefers-reduced-motion: reduce)");
function g(s){var v=null;try{v=localStorage.getItem(S[s].key)}catch(e){}return S[s].options.indexOf(v)>=0?v:S[s].fallback}
function a(){var r=document.documentElement,p=g("theme"),t=p==="auto"?(m.matches?"dark":"light"):p;
if(t==="dark")r.setAttribute("data-theme","dark");else r.removeAttribute("data-theme");
r.style.colorScheme=t;
var n=g("tint");if(n!==S.tint.fallback)r.setAttribute("data-tint",n);else r.removeAttribute("data-tint");
var d=g("density");if(d!==S.density.fallback)r.setAttribute("data-density",d);else r.removeAttribute("data-density");
var cv=g("covers");if(cv!==S.covers.fallback)r.setAttribute("data-covers",cv);else r.removeAttribute("data-covers");
var x=g("text");if(x!==S.text.fallback)r.setAttribute("data-text",x);else r.removeAttribute("data-text");
var o=g("motion"),v=o==="reduced"||(o==="auto"&&q.matches)?"reduce":o==="more"?"more":null;if(v)r.setAttribute("data-motion",v);else r.removeAttribute("data-motion");
var c="";try{c=getComputedStyle(r).getPropertyValue("--color-surface").trim()}catch(e){}
if(c){var ms=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<ms.length;i++)ms[i].setAttribute("content",c)}}
window.__trlApplyAppearance=a;try{a()}catch(e){}document.addEventListener("DOMContentLoaded",a);
function w(l){if(l.addEventListener)l.addEventListener("change",a);else if(l.addListener)l.addListener(a)}w(m);w(q);
}catch(e){}})();`;

/* A tiny store so the sheet can read settings through useSyncExternalStore
   (SSR-safe: the server snapshot is each setting's default). */
const listeners = new Set<() => void>();

export function subscribeAppearance(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getSetting<S extends AppearanceSetting>(setting: S): AppearanceValue<S> {
  try {
    if (setting === "shelf") return parseSetting(setting, readCookie(SHELF_COOKIE));
    return parseSetting(setting, localStorage.getItem(APPEARANCE[setting].key));
  } catch {
    return APPEARANCE[setting].fallback;
  }
}

export function setSetting<S extends AppearanceSetting>(setting: S, value: AppearanceValue<S>): void {
  const spec = APPEARANCE[setting];
  try {
    if (setting === "shelf") writeCookie(spec.key, value === spec.fallback ? null : value);
    else if (value === spec.fallback) localStorage.removeItem(spec.key);
    else localStorage.setItem(spec.key, value);
  } catch {
    /* private mode etc. — nothing persisted; the page keeps its current look */
  }
  applyAppearance();
  listeners.forEach((l) => l());
}
