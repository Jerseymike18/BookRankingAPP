import { useMemo, useSyncExternalStore } from "react";

/** The reader's own calendar day (local midnight), or null during the server
 *  render and hydration, so a date-gated view is decided by the reader's clock
 *  and time zone, never the server's. The snapshot is a day string, so it is
 *  stable between renders. */
const subscribe = () => () => {};
const dayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
export function useToday(): Date | null {
  const key = useSyncExternalStore(subscribe, dayKey, () => null);
  return useMemo(() => {
    if (!key) return null;
    const [y, m, d] = key.split("-").map(Number);
    return new Date(y, m - 1, d);
  }, [key]);
}
