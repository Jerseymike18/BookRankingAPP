"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BottomSheet from "@/components/BottomSheet";
import Glyph from "@/components/Glyph";
import { ViewModeButtons } from "@/components/Switches";
import { setSetting, watchAppearance } from "@/lib/appearance";
import { useSetting } from "@/lib/use-appearance";

/**
 * APPEARANCE — one "Appearance" row in the More menu opens this sheet of
 * display settings (lib/appearance.ts). Each change applies at once, behind
 * the sheet, and is remembered on this device.
 *
 * The sheet is mounted once in the root layout and opened by an event (like
 * Search), because the More sheet that holds the row closes as it opens.
 * Being in the root layout, it also re-applies the settings on every page
 * load (watchAppearance), as a backstop to the inline boot script.
 */

const OPEN_EVENT = "trl:open-appearance";

export function openAppearance() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

const THEME_MODES = [
  { id: "light", label: "Light", icon: "sun" },
  { id: "dark", label: "Dark", icon: "moon" },
  { id: "auto", label: "Auto", icon: "auto" },
] as const;
const TINT_MODES = [
  { id: "full", label: "Full" },
  { id: "subtle", label: "Subtle" },
  { id: "off", label: "Off" },
] as const;
const TEXT_MODES = [
  { id: "small", label: "Small" },
  { id: "default", label: "Default" },
  { id: "large", label: "Large" },
] as const;
const MOTION_MODES = [
  { id: "reduced", label: "Reduced" },
  { id: "auto", label: "Auto" },
  { id: "more", label: "More" },
] as const;
const COVER_MODES = [
  { id: "covers", label: "Covers" },
  { id: "plain", label: "Plain" },
] as const;
const SCORE_MODES = [
  { id: "hundredths", label: "8.74" },
  { id: "tenths", label: "8.7" },
] as const;
const SHELF_MODES = [
  { id: "auto", label: "Auto" },
  { id: "fiction", label: "Fiction" },
  { id: "nonfiction", label: "Nonfiction" },
] as const;
const DENSITY_MODES = [
  { id: "comfortable", label: "Comfortable" },
  { id: "compact", label: "Compact" },
] as const;

function Setting({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <section className="py-4 border-b last:border-b-0" style={{ borderColor: "var(--color-rule)" }}>
      <h3 className="text-sm font-semibold" style={{ fontFamily: "var(--font-body)", letterSpacing: 0, color: "var(--color-ink)" }}>{title}</h3>
      <p className="text-xs mt-0.5 mb-3" style={{ color: "var(--color-muted)" }}>{hint}</p>
      {children}
    </section>
  );
}

export default function AppearanceSheet() {
  const [open, setOpen] = useState(false);
  const theme = useSetting("theme");
  const tint = useSetting("tint");
  const density = useSetting("density");
  const text = useSetting("text");
  const motion = useSetting("motion");
  const covers = useSetting("covers");
  const score = useSetting("score");
  const shelf = useSetting("shelf");
  const router = useRouter();

  // Apply the saved settings on every page load (and follow device changes),
  // whether or not the inline boot script in <head> already did.
  useEffect(() => watchAppearance(), []);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  if (!open) return null;
  return (
    <BottomSheet label="Appearance" onClose={() => setOpen(false)}>
      <h2 className="text-2xl font-bold" style={{ color: "var(--color-ink)" }}>Appearance</h2>
      <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>Saved on this device.</p>
      <div className="mt-2">
        <Setting title="Theme" hint="Auto follows your device's light or dark setting.">
          <ViewModeButtons modes={THEME_MODES} value={theme} onChange={(v) => setSetting("theme", v)} className="" ariaLabel="Theme" />
        </Setting>
        <Setting title="Text size" hint="Scales the whole app: text, spacing and covers.">
          <ViewModeButtons modes={TEXT_MODES} value={text} onChange={(v) => setSetting("text", v)} className="" ariaLabel="Text size" />
        </Setting>
        <Setting
          title="Cover style"
          hint={covers === "plain" ? "No cover art: each book shows its initial, and cards aren't tinted." : "Each book's cover art, looked up as you scroll."}
        >
          <ViewModeButtons modes={COVER_MODES} value={covers} onChange={(v) => setSetting("covers", v)} className="" ariaLabel="Cover style" />
        </Setting>
        <Setting title="Cover colour" hint={covers === "plain" ? "Off while the cover style is Plain." : "How strongly each book's cover tints its card."}>
          <ViewModeButtons modes={TINT_MODES} value={tint} onChange={(v) => setSetting("tint", v)} className="" ariaLabel="Cover colour" />
        </Setting>
        <Setting title="Rows" hint="Compact fits more books on screen in every list.">
          <ViewModeButtons modes={DENSITY_MODES} value={density} onChange={(v) => setSetting("density", v)} className="" ariaLabel="Rows" />
        </Setting>
        <Setting title="Scores" hint="How book scores show on badges, rows and highlights. Analysis pages keep two decimals.">
          <ViewModeButtons modes={SCORE_MODES} value={score} onChange={(v) => setSetting("score", v)} className="" ariaLabel="Scores" />
        </Setting>
        <Setting title="Default shelf" hint="Which shelf pages open on. Auto picks the one you've read more of.">
          <ViewModeButtons
            modes={SHELF_MODES}
            value={shelf}
            onChange={(v) => {
              setSetting("shelf", v);
              // The shelf is picked on the server: re-render the page under the sheet.
              router.refresh();
            }}
            className=""
            ariaLabel="Default shelf"
          />
        </Setting>
        <Setting
          title="Motion"
          hint={
            motion === "reduced"
              ? "Animations off: rows, sheets, counters and charts appear at once."
              : motion === "more"
                ? "Livelier: longer, springier animations, even if your device asks for less."
                : "Follows your device's reduce-motion setting."
          }
        >
          <ViewModeButtons modes={MOTION_MODES} value={motion} onChange={(v) => setSetting("motion", v)} className="" ariaLabel="Motion" />
        </Setting>
      </div>
    </BottomSheet>
  );
}

const THEME_LABEL = { light: "Light", dark: "Dark", auto: "Auto" } as const;

/** The More-menu row that opens the sheet; its second line says the theme. */
export function AppearanceRow({ onOpen }: { onOpen?: () => void }) {
  const theme = useSetting("theme");
  return (
    <button
      type="button"
      onClick={() => {
        onOpen?.();
        openAppearance();
      }}
      className="nav-row w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-left"
    >
      <span className="nav-row-icon" aria-hidden="true">
        <Glyph name={theme === "dark" ? "moon" : theme === "light" ? "sun" : "auto"} size={17} strokeWidth={2} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="nav-row-label block text-sm font-semibold leading-snug">Appearance</span>
        <span className="block text-xs leading-snug mt-0.5 truncate" style={{ color: "var(--color-faint)" }}>
          Theme {THEME_LABEL[theme]} · text · covers · rows · scores · shelf · motion
        </span>
      </span>
      <span className="shrink-0" style={{ color: "var(--color-faint)" }} aria-hidden="true">
        <Glyph name="chevron-right" size={14} />
      </span>
    </button>
  );
}
