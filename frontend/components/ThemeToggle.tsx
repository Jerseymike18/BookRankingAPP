"use client";

import { useSyncExternalStore } from "react";
import { ViewModeButtons } from "@/components/Switches";
import { getThemePref, setThemePref, subscribeTheme, type ThemePref } from "@/lib/theme";

const MODES = [
  { id: "light", label: "Light", icon: "sun" },
  { id: "dark", label: "Dark", icon: "moon" },
  { id: "auto", label: "Auto", icon: "auto" },
] as const satisfies readonly { id: ThemePref; label: string; icon: "sun" | "moon" | "auto" }[];

/** Light / Dark / Auto, in the More sheet and the desktop More menu. */
export default function ThemeToggle() {
  const pref = useSyncExternalStore(subscribeTheme, getThemePref, () => "auto" as ThemePref);
  return (
    <div className="px-3 py-2">
      <div className="text-xs font-medium mb-2" style={{ color: "var(--color-muted)" }}>Appearance</div>
      <ViewModeButtons modes={MODES} value={pref} onChange={setThemePref} className="" ariaLabel="Appearance" />
    </div>
  );
}
