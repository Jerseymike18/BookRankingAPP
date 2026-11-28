import Link from "next/link";
import { getServerAccessToken } from "@/lib/supabase/server";
import { fetchProfileDirectory } from "@/lib/api";
import RefreshOnFocus from "./RefreshOnFocus";
import Avatar from "@/components/Avatar";

export const dynamic = "force-dynamic";

// The public directory — every reader who has opted their profile public. Each
// card links to /u/<handle>. Signed-in only (the backend gates + rate-limits it).
export default async function DirectoryPage() {
  const token = await getServerAccessToken();
  const { profiles } = await fetchProfileDirectory(token);

  return (
    <div>
      {/* Re-fetch on tab focus so a just-published profile appears without a reload. */}
      <RefreshOnFocus />
      <div className="mb-6">
        <h1
          className="font-display text-3xl font-bold leading-tight"
          style={{ color: "var(--color-ink)" }}
        >
          Directory
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--color-muted)" }}>
          {profiles.length} public {profiles.length === 1 ? "profile" : "profiles"} · browse
          another reader&apos;s rankings and to-read queue
        </p>
      </div>

      {profiles.length === 0 ? (
        <div
          className="text-center py-16 rounded-xl"
          style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
        >
          <p className="text-sm" style={{ color: "var(--color-muted)" }}>
            No public profiles yet. Make yours public from{" "}
            <Link href="/profile" className="underline" style={{ color: "var(--color-sage)" }}>
              My Profile
            </Link>
            .
          </p>
        </div>
      ) : (
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: "repeat(auto-fill, minmax(16rem, 1fr))" }}
        >
          {profiles.map((p) => (
            <Link
              key={p.handle}
              href={`/u/${encodeURIComponent(p.handle)}`}
              className="lift-card flex items-center gap-3 rounded-xl p-4 no-underline"
              style={{ background: "var(--color-surface)" }}
            >
              <Avatar name={p.display_name || p.handle} />
              <span className="min-w-0">
                <span className="block font-display text-lg font-semibold leading-tight truncate" style={{ color: "var(--color-ink)" }}>
                  {p.display_name || p.handle}
                </span>
                <span className="block text-xs mt-0.5" style={{ color: "var(--color-faint)" }}>
                  @{p.handle}
                </span>
                <span className="block text-sm mt-1.5 tabular-nums" style={{ color: "var(--color-muted)" }}>
                  <strong style={{ color: "var(--color-ink)" }}>{p.fiction_books}</strong> fiction ·{" "}
                  <strong style={{ color: "var(--color-ink)" }}>{p.nonfiction_books}</strong> nonfiction
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
