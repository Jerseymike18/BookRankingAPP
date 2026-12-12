/**
 * APPEARANCE — the reader's display settings, set in the Appearance sheet
 * (components/AppearanceSheet.tsx):
 *
 *   theme    light | dark | auto      → data-theme="dark" on <html>
 *   tint     full | subtle | off       → data-tint (cover-tint strength)
 *   density  comfortable | compact     → data-density (list-row height)
 *
 * The colours and sizes live in globals.css, keyed off those attributes. This
 * module only decides which attributes <html> carries. "auto" follows the
 * device (prefers-color-scheme) and keeps following it live.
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
} as const;

export type AppearanceSetting = keyof typeof APPEARANCE;
export type AppearanceValue<S extends AppearanceSetting> = (typeof APPEARANCE)[S]["options"][number];
export type ThemePref = AppearanceValue<"theme">;

export function parseSetting<S extends AppearanceSetting>(setting: S, raw: string | null | undefined): AppearanceValue<S> {
  const spec = APPEARANCE[setting];
  return ((spec.options as readonly string[]).includes(raw ?? "") ? raw : spec.fallback) as AppearanceValue<S>;
}

export function resolveTheme(pref: ThemePref, deviceDark: boolean): "light" | "dark" {
  return pref === "auto" ? (deviceDark ? "dark" : "light") : pref;
}

/** Inlined in <head> by app/layout.tsx. Must stay self-contained ES5. Sets
 *  data-theme / data-tint / data-density only when they differ from the
 *  default, so a reader who never opens the sheet gets byte-identical CSS. */
export const APPEARANCE_BOOT_SCRIPT = `(function(){try{
var S=${JSON.stringify(APPEARANCE)},m=window.matchMedia("(prefers-color-scheme: dark)");
function g(s){var v=null;try{v=localStorage.getItem(S[s].key)}catch(e){}return S[s].options.indexOf(v)>=0?v:S[s].fallback}
function a(){var r=document.documentElement,p=g("theme"),t=p==="auto"?(m.matches?"dark":"light"):p;
if(t==="dark")r.setAttribute("data-theme","dark");else r.removeAttribute("data-theme");
r.style.colorScheme=t;
var n=g("tint");if(n!==S.tint.fallback)r.setAttribute("data-tint",n);else r.removeAttribute("data-tint");
var d=g("density");if(d!==S.density.fallback)r.setAttribute("data-density",d);else r.removeAttribute("data-density");
var c="";try{c=getComputedStyle(r).getPropertyValue("--color-surface").trim()}catch(e){}
if(c){var ms=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<ms.length;i++)ms[i].setAttribute("content",c)}}
a();window.__trlApplyAppearance=a;document.addEventListener("DOMContentLoaded",a);
if(m.addEventListener)m.addEventListener("change",a);else if(m.addListener)m.addListener(a);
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
    return parseSetting(setting, localStorage.getItem(APPEARANCE[setting].key));
  } catch {
    return APPEARANCE[setting].fallback;
  }
}

export function setSetting<S extends AppearanceSetting>(setting: S, value: AppearanceValue<S>): void {
  const spec = APPEARANCE[setting];
  try {
    if (value === spec.fallback) localStorage.removeItem(spec.key);
    else localStorage.setItem(spec.key, value);
  } catch {
    /* private mode etc. — nothing persisted; the page keeps its current look */
  }
  (window as unknown as { __trlApplyAppearance?: () => void }).__trlApplyAppearance?.();
  listeners.forEach((l) => l());
}
