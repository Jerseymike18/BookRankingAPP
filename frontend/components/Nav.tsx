"use client";

/**
 * APP SHELL CHROME — the navigation that makes the Ledger read as an app rather
 * than a website. Three pieces, all fed by `nav-config.ts`:
 *
 *   <DesktopTopBar /> desktop (md+): slim top bar — wordmark, sections, a More
 *                    menu — with Back underneath on detail routes.
 *   <MobileTopBar /> phone (<md): Back on detail routes. No row of sibling
 *                    tabs anywhere: a multi-page section opens a menu of its
 *                    pages, exactly like More.
 *   <TabBar />       phone (<md): fixed bottom tab bar, one tab per primary group
 *                    plus "More". A section with several pages (Reading,
 *                    Predict, Explore) opens a sheet of its pages exactly like
 *                    More does; on desktop, a menu exactly like More's.
 *
 * No new visual language: surfaces, rules, sage active states and the
 * surface-2 pill track are the existing Fable tokens / SubTabs pattern.
 * Every piece renders nothing on chromeless routes (/login, /try).
 */

import { reducedMotion } from "@/lib/appearance";
import { AppearanceRow } from "@/components/AppearanceSheet";
import { SearchButton, openSearch } from "@/components/SearchOverlay";
import Glyph from "@/components/Glyph";
import Link from "next/link";
import { useSelectedLayoutSegment, usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { READONLY } from "@/lib/readonly";
import { PredictJobPill } from "@/components/PredictJobStatus";
import { clearPredictJobs } from "@/lib/predict-jobs";
import { clearAllDrafts } from "@/lib/draft-storage";
import {
  NAV_GROUPS,
  activeGroup,
  activeItemHref,
  isChromeless,
  isDetailRoute,
  isRememberablePath,
  navSections,
  type IconName,
  type NavGroup,
} from "@/components/nav-config";

// Re-exported so existing imports (tests/nav-active.test.ts) keep working.
export { activeItemHref } from "@/components/nav-config";

/** The Sign-out affordance renders only when Supabase is configured — i.e. the
 * hosted multi-tenant build. Local dev + the static public build leave the env
 * unset. */
const AUTH_CONFIGURED =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
  !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

async function signOut() {
  // Drop the tab's stored prediction run and every page draft first: all of it
  // is sessionStorage, so it would otherwise outlive the sign-out and greet the
  // next person to use this tab with the previous reader's predictions, their
  // onboarding answers, or the book they were half-way through rating.
  clearPredictJobs();
  clearAllDrafts();
  try {
    await createSupabaseBrowserClient().auth.signOut();
  } catch {
    /* ignore — navigate to /login regardless */
  }
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load, so nothing of the signed-out reader stays in memory
  window.location.assign("/login");
}

const TAB_GROUPS = NAV_GROUPS.filter((g) => g.tab);
const MORE_GROUPS = NAV_GROUPS.filter((g) => !g.tab);

/* ───────────────────────────── icons ───────────────────────────── */

const ICON_PATHS: Record<IconName, string> = {
  stats: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  reading: "M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5zM4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5",
  predict: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  explore: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM16.2 7.8l-2.1 6.3-6.3 2.1 2.1-6.3z",
  community: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  library: "M4 21V4M9 21V4M14 21l-1-17 4-.5 4 17.5zM2 21h20",
  nerds: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v4M12 16h.01",
  more: "M5 12h.01M12 12h.01M19 12h.01",
};

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={ICON_PATHS[name]}
        stroke="currentColor"
        strokeWidth={name === "more" ? 3 : 1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ───────────────────────────── shared bits ───────────────────────────── */

export function LedgerMain({ children }: { children: React.ReactNode }) {
  const segment = useSelectedLayoutSegment();
  return <main id="ledger-content" tabIndex={-1} data-page={segment} className="ledger-main flex-1 mx-auto w-full min-w-0 overflow-x-clip pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-6 pb-[calc(9rem+env(safe-area-inset-bottom))] md:px-8 md:pt-8 md:pb-24">{children}</main>;
}

function Wordmark() {
  return (
    <Link href="/" className="app-bar-link ledger-mark no-underline rounded-md">
      <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinejoin="round">
        <path d="M15 8Q10 4 3 5v17q7-1 12 3 5-4 12-3V5Q20 4 15 8v17"/>
        <path d="M7 10q2 0 5 1.5M7 15q2 0 5 1.5M19 7v9l2-2 2 1V5"/>
      </svg>
      <span
        className="font-display text-xl font-semibold leading-none"
        style={{ color: "var(--color-on-forest)" }}
      >
        The Reading Ledger
      </span>
    </Link>
  );
}

/** A full-width list link — a menu or More-sheet row: the page name, its
 *  one-line description under it, and a check on the page you're on. */
function RowLink({
  href,
  label,
  blurb,
  active,
  icon,
  onNavigate,
}: {
  href: string;
  label: string;
  blurb?: string;
  active: boolean;
  icon?: IconName;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className="nav-row flex items-center gap-3 rounded-lg px-3 py-2.5 no-underline"
    >
      {icon && (
        <span className="nav-row-icon" aria-hidden="true">
          <Icon name={icon} size={17} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="nav-row-label block text-sm font-semibold leading-snug">{label}</span>
        {blurb && (
          <span className="block text-xs leading-snug mt-0.5 truncate" style={{ color: "var(--color-faint)" }}>
            {blurb}
          </span>
        )}
      </span>
      {active && (
        <span className="shrink-0" style={{ color: "var(--color-sage)" }} aria-hidden="true">
          <Glyph name="check" size={16} strokeWidth={2.5} />
        </span>
      )}
    </Link>
  );
}

/** A section's name over its pages. `title` is the large form that heads a menu
 *  of just that one section; the small caps form separates sections in More. */
function GroupHeader({ group, title = false }: { group: NavGroup; title?: boolean }) {
  if (title) {
    return (
      <div className="flex items-center gap-2.5 px-3 pt-2 pb-2 mb-1 border-b" style={{ borderColor: "var(--color-rule)" }}>
        <span className="nav-row-icon is-lit" aria-hidden="true">
          <Icon name={group.icon} size={17} />
        </span>
        <span className="font-display text-lg font-semibold leading-none" style={{ color: "var(--color-ink)" }}>
          {group.label}
        </span>
      </div>
    );
  }
  return (
    <div
      className="flex items-center gap-2 px-3 pt-4 pb-1 text-xs font-semibold uppercase tracking-wider"
      style={{ color: "var(--color-faint)" }}
    >
      <Icon name={group.icon} size={14} />
      {group.label}
    </div>
  );
}

/** One group as a list: single-item groups are a plain row with the group
 *  icon; multi-item groups get a header over their pages (`title` = the large
 *  header, for a menu that holds only this group). */
function GroupList({
  group,
  path,
  onNavigate,
  title = false,
}: {
  group: NavGroup;
  path: string;
  onNavigate?: () => void;
  title?: boolean;
}) {
  const activeHref = activeItemHref(group.items, path);
  if (group.items.length === 1) {
    const item = group.items[0];
    return (
      <RowLink
        href={item.href}
        label={group.label}
        blurb={item.blurb}
        icon={group.icon}
        active={activeHref === item.href}
        onNavigate={onNavigate}
      />
    );
  }
  return (
    <div>
      <GroupHeader group={group} title={title} />
      {/* A long group (Explore) is sorted into labelled runs; a group with no
          sections comes back as one unlabelled run and draws as a plain list. */}
      {navSections(group.items).map((run, i) => (
        <div key={i}>
          {run.label && (
            <div
              className={`px-3 ${i === 0 ? "pt-1" : "pt-3"} pb-1 text-xs font-semibold uppercase tracking-wider`}
              style={{ color: "var(--color-faint)" }}
            >
              {run.label}
            </div>
          )}
          <div className="space-y-0.5">
            {run.items.map((item) => (
              <RowLink
                key={item.href}
                href={item.href}
                label={item.label}
                blurb={item.blurb}
                active={activeHref === item.href}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function SignOutButton({ onClick }: { onClick?: () => void }) {
  if (!AUTH_CONFIGURED) return null;
  return (
    <button
      onClick={() => {
        onClick?.();
        signOut();
      }}
      className="w-full text-left rounded-md px-3 py-2 text-sm font-medium transition-colors"
      style={{ color: "var(--color-muted)" }}
    >
      Sign out
    </button>
  );
}

/* ───────────────────────────── phone top bar ───────────────────────────── */

/** Phone top bar. No title of its own — every page already opens with its own
 *  large heading, so repeating the section name here doubled it. What remains:
 *  Back on detail routes, the section's page tabs, and the background-run pill
 *  (only while something is running). */
export function MobileTopBar() {
  const path = usePathname();
  const router = useRouter();
  if (isChromeless(path)) return null;

  const group = activeGroup(NAV_GROUPS, path);
  const detail = isDetailRoute(NAV_GROUPS, path);

  return (
    <>
    <div className="app-chrome md:hidden bg-(--color-forest) flex justify-between items-center px-4 pt-[env(safe-area-inset-top)]">
      <div className="flex items-center min-h-12"><Wordmark /></div>
      <SearchButton tone="forest" />
    </div>
    <header
      className="app-chrome md:hidden sticky top-0 z-50"
      style={{
        background: "var(--color-surface)",
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
      }}
    >
      {detail && (
        <div className="h-11 px-4 flex items-center border-b" style={{ borderColor: "var(--color-rule)" }}>
          <button
            onClick={() => router.back()}
            aria-label="Back"
            className="-ml-2 flex items-center gap-0.5 rounded-md py-1.5 pl-1 pr-2 text-sm font-medium"
            style={{ color: "var(--color-sage)" }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {group?.label ?? "Back"}
          </button>
        </div>
      )}
      {/* Collapses to nothing when no run is in flight (the pill renders null). */}
      <div className="px-4 py-1.5 flex justify-end empty:hidden">
        <PredictJobPill />
      </div>
    </header>
    </>
  );
}

/* ───────────────────────────── phone tab bar ───────────────────────────── */

/** The last page visited in each group, so a tab returns you where you were
 *  (in-memory only — it resets on reload, which is fine for a nav nicety). */
const lastInGroup: Record<string, string> = {};

function TabButton({
  label,
  icon,
  active,
  href,
  onClick,
  scroll = true,
  expanded,
}: {
  label: string;
  icon: IconName;
  active: boolean;
  /** For a tab that opens a sheet: whether that sheet is open. */
  expanded?: boolean;
  href?: string;
  onClick?: (e: React.MouseEvent) => void;
  /** Passed to Link: false when the tab restores its own scroll position. */
  scroll?: boolean;
}) {
  const cls = "flex flex-col items-center justify-center gap-0.5 h-14 min-w-0 px-0.5 text-[11px] font-medium no-underline";
  const style = { color: active ? "var(--color-sage)" : "var(--color-muted)" };
  const body = (
    <>
      <Icon name={icon} size={22} />
      {/* One centred line: on the narrowest phones a long label truncates
          instead of wrapping into a left-aligned second line. */}
      <span className="block max-w-full truncate text-center leading-tight">{label}</span>
    </>
  );
  return href ? (
    <Link
      href={href}
      scroll={scroll}
      onClick={onClick}
      className={cls}
      style={style}
      aria-current={active ? "page" : undefined}
    >
      {body}
    </Link>
  ) : (
    <button onClick={onClick} className={cls} style={style} aria-expanded={expanded ?? active} aria-haspopup="dialog">
      {body}
    </button>
  );
}

/* Per-page scroll memory for the tab bar, like a native tab bar: switching
   tabs returns each one to where you left it. In-memory only (resets on
   reload). `pendingRestore` is captured at tap time — before the new page can
   clamp window.scrollY and overwrite the saved value. */
const scrollByPath: Record<string, number> = {};
let pendingRestore: { path: string; y: number } | null = null;
let restoring = false;

/** Where a primary tab points and what tapping it does — shared by the phone
 *  tab bar and the desktop top bar. Tapping the tab you're on scrolls to the
 *  top (or pops to the section root); switching tabs returns to the last page
 *  and scroll position you left that section at. */
function tabLink(g: NavGroup, active: boolean, path: string) {
  // Only one-page sections are plain links (the rest open a menu, like More).
  const href = active ? g.items[0].href : lastInGroup[g.id] ?? g.items[0].href;
  const onClick = (e: React.MouseEvent) => {
    if (active && path === href) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
    } else if (!active) {
      pendingRestore = { path: href, y: scrollByPath[href] ?? 0 };
    }
  };
  return { href, onClick, scroll: active };
}

function useTabScrollMemory(path: string) {
  // Record the current page's offset as the reader scrolls.
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      if (restoring || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        scrollByPath[path] = window.scrollY;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [path]);

  // After a tab switch lands, restore that page's offset. The page may still be
  // streaming in, so wait (up to ~1s) until it is tall enough to scroll there.
  useEffect(() => {
    const target = pendingRestore;
    if (!target || target.path !== path) return;
    pendingRestore = null;
    restoring = true;
    let tries = 0;
    let raf = 0;
    const step = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (max >= target.y || tries++ > 60) {
        window.scrollTo(0, Math.max(0, Math.min(target.y, max)));
        restoring = false;
      } else {
        raf = requestAnimationFrame(step);
      }
    };
    step();
    return () => {
      cancelAnimationFrame(raf);
      restoring = false;
    };
  }, [path]);
}

export function TabBar() {
  const path = usePathname();
  // The sheet is open only on the path it was opened from, so ANY navigation
  // (a row tap, browser Back) closes it without a state-syncing effect.
  // Which sheet is open — a multi-page section's or "more" — only on the path
  // it was opened from.
  const [sheetAt, setSheetAt] = useState<{ id: string; path: string } | null>(null);
  const sheetId = sheetAt?.path === path ? sheetAt.id : null;
  const moreOpen = sheetId !== null;
  const setMoreOpen = (open: boolean) => setSheetAt(open ? { id: "more", path } : null);
  const toggleSheet = (id: string) => setSheetAt(sheetId === id ? null : { id, path });
  const sheetGroup = sheetId && sheetId !== "more" ? NAV_GROUPS.find((g) => g.id === sheetId) ?? null : null;
  const group = activeGroup(NAV_GROUPS, path);

  // Remember where the reader is inside each group, and how far down each page.
  useEffect(() => {
    if (group && isRememberablePath(NAV_GROUPS, group, path)) lastInGroup[group.id] = path;
  }, [group, path]);
  useTabScrollMemory(path);

  // Close the sheet on Escape; lock page scroll while it is open.
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setSheetAt(null);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [moreOpen]);

  if (isChromeless(path)) return null;

  const moreActive = sheetId === "more" || (!sheetId && !!group && !group.tab);

  return (
    <>
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-[55]" role="dialog" aria-modal="true" aria-label={sheetGroup?.label ?? "More"}>
          <button
            aria-label="Close"
            className="absolute inset-0 w-full h-full cursor-default"
            style={{ background: "var(--backdrop)" }}
            onClick={() => setMoreOpen(false)}
          />
          <div
            className="app-chrome absolute inset-x-0 bottom-0 rounded-t-2xl border-t max-h-[80vh] overflow-y-auto overscroll-contain px-2 pt-2"
            style={{
              background: "var(--color-surface)",
              borderColor: "var(--color-rule)",
              paddingBottom: "calc(4.5rem + env(safe-area-inset-bottom))",
            }}
          >
            <div className="mx-auto mb-1 mt-1 h-1 w-10 rounded-full" style={{ background: "var(--color-rule)" }} />
            {sheetGroup ? (
              <GroupList group={sheetGroup} path={path} onNavigate={() => setMoreOpen(false)} title />
            ) : (<>
            <button
              type="button"
              onClick={() => { setMoreOpen(false); openSearch(); }}
              className="w-full flex items-center gap-2.5 mx-1 my-2 px-3 h-11 rounded-xl text-sm text-left"
              style={{ background: "var(--color-surface-2)", color: "var(--color-muted)", width: "calc(100% - 0.5rem)" }}
            >
              <Glyph name="search" size={17} strokeWidth={2} />
              Search your books
            </button>
            {MORE_GROUPS.map((g) => (
              <GroupList key={g.id} group={g} path={path} onNavigate={() => setMoreOpen(false)} />
            ))}
            <div className="mt-3 border-t pt-2" style={{ borderColor: "var(--color-rule)" }}>
              <AppearanceRow onOpen={() => setMoreOpen(false)} />
              <SignOutButton onClick={() => setMoreOpen(false)} />
            </div>
            </>)}
          </div>
        </div>
      )}

      <nav
        aria-label="Main"
        className="app-chrome md:hidden fixed inset-x-0 bottom-0 z-[56] border-t"
        style={{
          background: "var(--color-surface)",
          borderColor: "var(--color-rule)",
          paddingBottom: "env(safe-area-inset-bottom)",
          paddingLeft: "env(safe-area-inset-left)",
          paddingRight: "env(safe-area-inset-right)",
        }}
      >
        <div
          className="grid"
          style={{ gridTemplateColumns: `repeat(${TAB_GROUPS.length + 1}, minmax(0, 1fr))` }}
        >
          {TAB_GROUPS.map((g) => {
            // A section with several pages opens a sheet of them, exactly like More.
            if (g.items.length > 1) {
              return (
                <TabButton
                  key={g.id}
                  label={g.label}
                  icon={g.icon}
                  active={sheetId === g.id || (!sheetId && group?.id === g.id)}
                  onClick={() => toggleSheet(g.id)}
                  expanded={sheetId === g.id}
                />
              );
            }
            const active = !moreOpen && group?.id === g.id;
            // Tapping the tab you're on pops back to the group's root, like a
            // native tab bar; otherwise it returns to where you left off.
            const t = tabLink(g, active, path);
            return (
              <TabButton
                key={g.id}
                label={g.label}
                icon={g.icon}
                active={active}
                href={t.href}
                onClick={t.onClick}
                scroll={t.scroll}
              />
            );
          })}
          <TabButton label="More" icon="more" active={moreActive} onClick={() => toggleSheet("more")} />
        </div>
      </nav>
    </>
  );
}

/* ───────────────────────────── desktop top bar ───────────────────────────── */

/** Desktop (md+) navigation: one slim bar across the top — wordmark, the
 *  primary sections as tabs, a More menu for the rest — with the current
 *  section's pages as tabs underneath (or Back on a detail route). Content
 *  keeps the full width; phones use the bottom tab bar instead. */
export function DesktopTopBar() {
  const path = usePathname();
  const router = useRouter();
  // Which menu is open (a multi-page section or "more") — only on the path it
  // was opened from, so any navigation closes it.
  const [menuAt, setMenuAt] = useState<{ id: string; path: string } | null>(null);
  const openId = menuAt?.path === path ? menuAt.id : null;
  const moreOpen = openId === "more";
  const toggle = (id: string) => setMenuAt(openId === id ? null : { id, path });
  const close = () => setMenuAt(null);

  useEffect(() => {
    if (!openId) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest?.("[data-nav-menu]")) setMenuAt(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuAt(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openId]);

  if (isChromeless(path)) return null;

  const group = activeGroup(NAV_GROUPS, path);
  const detail = isDetailRoute(NAV_GROUPS, path);
  const moreActive = moreOpen || (!!group && !group.tab);

  // Direction A's forest bar: light tabs, the active one on a light wash
  // (.app-bar-tab in globals.css); the menus below stay on the surface.
  const tabCls = (active: boolean) =>
    `app-bar-tab${active ? " is-on" : ""} flex items-center justify-center gap-1.5 px-3 h-9 rounded-lg text-sm font-medium no-underline transition-colors`;

  return (
    <header className="app-chrome app-bar hidden md:block sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-6 h-14 flex items-center gap-4">
        <Wordmark />
        <nav aria-label="Main" className="ml-auto flex items-center gap-1">
          <SearchButton label tone="forest" className="mr-1" />
          {TAB_GROUPS.map((g) => {
            const active = group?.id === g.id;
            // A section with several pages opens a menu of them, exactly like More.
            if (g.items.length > 1) {
              const open = openId === g.id;
              return (
                <div key={g.id} data-nav-menu className="relative">
                  <button
                    type="button"
                    onClick={() => toggle(g.id)}
                    aria-expanded={open}
                    aria-haspopup="menu"
                    aria-label={g.label}
                    title={g.label}
                    className={tabCls(active || open)}
                  >
                    <Icon name={g.icon} size={18} />
                    <span className="hidden lg:inline">{g.label}</span>
                  </button>
                  {open && (
                    <div
                      role="menu"
                      className="nav-menu absolute right-0 top-full mt-2 w-72 rounded-xl p-2 max-h-[70vh] overflow-y-auto"
                      style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card-hover)" }}
                    >
                      <GroupList group={g} path={path} onNavigate={close} title />
                    </div>
                  )}
                </div>
              );
            }
            const t = tabLink(g, active, path);
            return (
              <Link
                key={g.id}
                href={t.href}
                scroll={t.scroll}
                onClick={t.onClick}
                aria-current={active ? "page" : undefined}
                aria-label={g.label}
                title={g.label}
                className={tabCls(active)}
              >
                <Icon name={g.icon} size={18} />
                {/* Icons only on tablet widths, where five labels + the wordmark don't fit. */}
                <span className="hidden lg:inline">{g.label}</span>
              </Link>
            );
          })}
          <div data-nav-menu className="relative">
            <button
              type="button"
              onClick={() => toggle("more")}
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              aria-label="More"
              title="More"
              className={tabCls(moreActive)}
            >
              <Icon name="more" size={18} />
              <span className="hidden lg:inline">More</span>
            </button>
            {moreOpen && (
              <div
                role="menu"
                className="nav-menu absolute right-0 top-full mt-2 w-72 rounded-xl p-2 max-h-[70vh] overflow-y-auto"
                style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card-hover)" }}
              >
                {MORE_GROUPS.map((g) => (
                  <GroupList key={g.id} group={g} path={path} onNavigate={close} />
                ))}
                <div className="mt-2 border-t pt-2" style={{ borderColor: "var(--color-rule)" }}>
                  <AppearanceRow onOpen={close} />
                  <SignOutButton onClick={close} />
                </div>
              </div>
            )}
          </div>
          {!fabHidden(path) && <div className="header-actions">
            <Link href="/predict" aria-label="Predict a book">Predict</Link>
            <Link href="/add-book" aria-label="Add a book">+ Add book</Link>
          </div>}
          {!READONLY && <Link href="/profile" aria-label="My profile" title="My profile" className="app-bar-tab header-profile">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 6 0 0 1 16 0v1"/>
            </svg>
          </Link>}
        </nav>
        <div className="empty:hidden">
          <PredictJobPill />
        </div>
      </div>

      {detail && (
        <div className="max-w-7xl mx-auto px-6">
          <button
            onClick={() => router.back()}
            className="app-bar-link -ml-2 flex items-center gap-0.5 rounded-md h-10 pl-1 pr-2 text-sm font-medium"
            style={{ color: "var(--color-on-forest)" }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M15 5l-7 7 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {group?.label ?? "Back"}
          </button>
        </div>
      )}
    </header>
  );
}

/* ──────────────────────── add-a-book + predict buttons ──────────────────────── */

/** Routes where the floating buttons would be redundant or in the way: the add
 *  and predict flows themselves (their sheet or full page), the import flow,
 *  and the onboarding wizard. */
const NO_FAB_PREFIXES = ["/add-book", "/import", "/welcome"];
const NO_FAB_EXACT = ["/predict"];

function fabHidden(path: string): boolean {
  if (READONLY || isChromeless(path)) return true;
  if (NO_FAB_EXACT.includes(path)) return true;
  return NO_FAB_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));
}

const FAB_POSITION =
  "[--fab-bottom:calc(4.5rem+env(safe-area-inset-bottom))] md:[--fab-bottom:1.5rem] [--fab-right:max(1rem,env(safe-area-inset-right))] md:[--fab-right:1.5rem]";

/** The floating buttons step aside while the reader scrolls DOWN a page —
 *  otherwise they sit over the right edge of every row they pass (scores, the
 *  Up Next remove control), which the page's bottom padding can't help with —
 *  and come back on any scroll up, near the top, and at the very bottom (where
 *  that padding keeps the last row clear). A route change brings them back.
 *  Both buttons run this on the same scroll, so they move together. */
function useHideOnScroll(path: string): boolean {
  const [hidden, setHidden] = useState(false);
  const [shownOn, setShownOn] = useState(path);
  if (shownOn !== path) {     // a new page: show them again (during render, no effect)
    setShownOn(path);
    setHidden(false);
  }
  useEffect(() => {
    let anchor = window.scrollY;   // where the current scroll run started
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const y = window.scrollY;
        const doc = document.documentElement;
        const nearTop = y < 96;
        const atBottom = window.innerHeight + y >= doc.scrollHeight - 8;
        if (nearTop || atBottom) {
          anchor = y;
          setHidden(false);
          return;
        }
        // A few pixels either way is a jitter or a momentum tail, not intent.
        if (Math.abs(y - anchor) < 12) return;
        setHidden(y > anchor);
        anchor = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return hidden;
}

/** Floating action button for the most common write: Add a Book. It opens the
 *  form as a slide-up sheet over the current page (app/@modal/(.)add-book) —
 *  it is the only way in now that Add a Book has left the nav. Above the tab
 *  bar on phones; bottom-right corner on desktop. Dropped on the read-only
 *  build (where /add-book doesn't exist). */
export function AddBookFab() {
  const path = usePathname();
  const away = useHideOnScroll(path);
  if (fabHidden(path)) return null;
  return (
    <Link
      href="/add-book"
      aria-label="Add a book"
      className={`app-chrome fab fixed z-50 flex items-center justify-center w-14 h-14 rounded-full no-underline${away ? " is-away" : ""} ${FAB_POSITION}`}
      style={{
        right: "var(--fab-right)",
        bottom: "var(--fab-bottom)",
        background: "var(--color-sage)",
        color: "var(--color-surface)",
        boxShadow: "0 4px 14px color-mix(in srgb, var(--color-sage) 35%, transparent), 0 1px 3px rgba(26, 23, 20, 0.12)",
      }}
    >
      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
      </svg>
    </Link>
  );
}

/** The secondary floating button, stacked above the "+": Predict a book. Opens
 *  the Predict flow as a sheet over the current page (app/@modal/(.)predict) —
 *  Predict has no nav tab. A size smaller than the "+", on the surface colour so
 *  the "+" stays the primary action. Dropped on the read-only build. */
export function PredictFab() {
  const path = usePathname();
  const away = useHideOnScroll(path);
  if (fabHidden(path)) return null;
  return (
    <Link
      href="/predict"
      aria-label="Predict a book"
      className={`app-chrome fab fixed z-50 flex items-center justify-center w-12 h-12 rounded-full no-underline${away ? " is-away" : ""} ${FAB_POSITION}`}
      style={{
        // A size down from the "+" (the secondary action, a smaller footprint
        // over the rows), centred on the same axis, 0.75rem above it.
        right: "calc(var(--fab-right) + 0.25rem)",
        bottom: "calc(var(--fab-bottom) + 4.25rem)",
        background: "var(--color-surface)",
        color: "var(--color-sage)",
        boxShadow: "var(--shadow-card)",
      }}
    >
      <Icon name="predict" size={22} />
    </Link>
  );
}
