"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  APPEARANCE,
  formatScore,
  getSetting,
  subscribeAppearance,
  type AppearanceSetting,
  type AppearanceValue,
} from "@/lib/appearance";

/** One Appearance setting, live (SSR snapshot = its default). */
export function useSetting<S extends AppearanceSetting>(setting: S): AppearanceValue<S> {
  return useSyncExternalStore(subscribeAppearance, () => getSetting(setting), () => APPEARANCE[setting].fallback);
}

/** Formats a book score per the reader's Score format ("8.74" / "8.7"). For
 *  book scores on badges, rows and headline numbers only; analysis figures
 *  (intervals, deltas, MAE, weights, tables) keep two decimals. */
export function useFmtScore(): (v: number) => string {
  const format = useSetting("score");
  return useCallback((v: number) => formatScore(v, format), [format]);
}
