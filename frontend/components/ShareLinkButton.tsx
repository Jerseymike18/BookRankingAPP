"use client";

import { useState } from "react";
import Link from "next/link";
import { fetchMyProfile } from "@/lib/api";
import { useReadOnly } from "@/lib/readonly-context";

/**
 * SHARE — copies (or hands to the phone's share sheet) a link to a signed-out
 * share page (app/share). Links only work for a PUBLIC profile, so with a
 * private profile (or none yet) it says so and points at My Profile instead.
 * Hidden on read-only views (someone else's profile, the guest link, showcase).
 */
export default function ShareLinkButton({
  path,
  title,
  label = "Share",
  className = "btn-quiet text-xs px-2 py-1 rounded-lg",
}: {
  /** The share page's path for a handle, e.g. h => sharePath.top(h, "fiction"). */
  path: (handle: string) => string;
  /** What the share sheet shows as the link's title. */
  title: string;
  label?: string;
  className?: string;
}) {
  const ro = useReadOnly();
  const [state, setState] = useState<"idle" | "busy" | "copied" | "private" | "error">("idle");
  if (ro) return null;

  const share = async () => {
    setState("busy");
    try {
      const me = await fetchMyProfile();
      if (!me?.handle || !me.is_public) return setState("private");
      const url = `${window.location.origin}${path(me.handle)}`;
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title, url });
          return setState("idle");
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") return setState("idle");
        }
      }
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      setState("error");
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={share} disabled={state === "busy"} className={className}>
        {state === "busy" ? "Sharing…" : label}
      </button>
      {state === "copied" && <span className="text-xs" style={{ color: "var(--color-sage)" }} role="status">Link copied</span>}
      {state === "error" && <span className="text-xs" style={{ color: "var(--color-danger)" }} role="alert">Couldn&apos;t make the link</span>}
      {state === "private" && (
        <span className="text-xs" style={{ color: "var(--color-muted)" }} role="status">
          Links need a public profile.{" "}
          <Link href="/profile" style={{ color: "var(--color-sage)" }}>Make it public</Link>
        </span>
      )}
    </span>
  );
}
