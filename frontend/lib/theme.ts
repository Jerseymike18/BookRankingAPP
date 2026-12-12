/**
 * THEME — the reader's Light / Dark / Auto choice.
 *
 * The colours live in globals.css: `:root` is light, `:root[data-theme="dark"]`
 * is dark. This module decides which one <html> carries. "auto" follows the
 * device (prefers-color-scheme) and keeps following it live.
 *
 * The same logic runs twice: as THEME_BOOT_SCRIPT, inlined in <head> so the
 * page paints in the right theme with no light flash, and as the functions
 * below, which the toggle calls. Keep the two in step.
 *
 * localStorage, not session: a display preference should outlive the tab
 * (like the notification mute in lib/notify.ts). It is a device setting, so
 * sign-out leaves it alone. Nothing sensitive lives under this key.
 */

export type ThemePref = "light" | "dark" | "auto";

export const THEME_KEY = "trl:theme";

/** --color-surface in each theme: the browser / OS chrome colour. */
const CHROME = { light: "#FFFFFF", dark: "#1C1916" } as const;

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function parseThemePref(raw: string | null | undefined): ThemePref {
  return raw === "light" || raw === "dark" ? raw : "auto";
}

export function resolveTheme(pref: ThemePref, deviceDark: boolean): "light" | "dark" {
  return pref === "auto" ? (deviceDark ? "dark" : "light") : pref;
}

/** Inlined in <head> by app/layout.tsx. Must stay self-contained ES5. */
export const THEME_BOOT_SCRIPT = `(function(){try{
var k=${JSON.stringify(THEME_KEY)},m=window.matchMedia(${JSON.stringify(DARK_QUERY)});
function a(){var p=null;try{p=localStorage.getItem(k)}catch(e){}
var t=p==="light"||p==="dark"?p:(m.matches?"dark":"light");
var r=document.documentElement;if(t==="dark")r.setAttribute("data-theme","dark");else r.removeAttribute("data-theme");
r.style.colorScheme=t;
var c=t==="dark"?${JSON.stringify(CHROME.dark)}:${JSON.stringify(CHROME.light)};
var ms=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<ms.length;i++)ms[i].setAttribute("content",c);}
a();window.__trlApplyTheme=a;document.addEventListener("DOMContentLoaded",a);
if(m.addEventListener)m.addEventListener("change",a);else if(m.addListener)m.addListener(a);
}catch(e){}})();`;

/* A tiny store so the toggle can read the choice through useSyncExternalStore
   (SSR-safe: the server snapshot is "auto"). */
const listeners = new Set<() => void>();

export function subscribeTheme(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getThemePref(): ThemePref {
  try {
    return parseThemePref(localStorage.getItem(THEME_KEY));
  } catch {
    return "auto";
  }
}

export function setThemePref(pref: ThemePref): void {
  try {
    if (pref === "auto") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* private mode etc. — still apply it for this page */
  }
  applyTheme(pref);
  listeners.forEach((l) => l());
}

function applyTheme(pref: ThemePref): void {
  const boot = (window as unknown as { __trlApplyTheme?: () => void }).__trlApplyTheme;
  if (boot && getThemePref() === pref) {
    boot();
    return;
  }
  const t = resolveTheme(pref, window.matchMedia(DARK_QUERY).matches);
  const root = document.documentElement;
  if (t === "dark") root.setAttribute("data-theme", "dark");
  else root.removeAttribute("data-theme");
  root.style.colorScheme = t;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", CHROME[t]));
}
