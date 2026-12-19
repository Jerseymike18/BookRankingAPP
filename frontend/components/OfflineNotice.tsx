"use client";

import { useSyncExternalStore } from "react";
import { READONLY } from "@/lib/readonly";

function subscribe(update: () => void) {
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  return () => {
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
  };
}

export default function OfflineNotice() {
  const offline = useSyncExternalStore(subscribe, () => !navigator.onLine, () => false);
  return (
    <div role="status" className="empty:hidden mb-3 rounded-lg border p-3 text-sm"
      style={{ color: "var(--color-warning)", background: "var(--color-surface)" }}>
      {offline && <>You’re offline. {READONLY ? "Some pages may be unavailable." :
        "Changes may not save. Reconnect and check before retrying."}</>}
    </div>
  );
}
