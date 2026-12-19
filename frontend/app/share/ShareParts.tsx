import Link from "next/link";
import BookCover from "@/components/BookCover";
import { tierCircleStyle } from "@/lib/tier-tint";
import { readingTimeLabel } from "@/lib/reading-pace";
import type { ShareProfile, ShareRow } from "@/lib/api";

// Shared pieces of the signed-out share pages (app/share). These pages are
// reachable WITHOUT an account (proxy.ts) and render only the slim rows the
// /api/share routes return — nothing private, nothing predicted.

export const who = (p: ShareProfile) => p.display_name || `@${p.handle}`;

export function ShareHeader({ profile, kicker, title }: { profile: ShareProfile; kicker: string; title: string }) {
  return (
    <div className="mb-6">
      <p className="detail-kicker">{kicker}</p>
      <h1 className="font-display text-3xl font-bold leading-tight" style={{ color: "var(--color-ink)" }}>{title}</h1>
      <p className="text-sm mt-1" style={{ color: "var(--color-muted)" }}>{who(profile)} · The Reading Ledger</p>
    </div>
  );
}

export function ScoreBadge({ row }: { row: ShareRow }) {
  if (row.score == null) return null;
  return (
    <span
      className="wa-badge"
      style={tierCircleStyle(row.tier ? { tier: row.tier } : null) ?? { background: "var(--color-action)", color: "var(--color-on-accent)" }}
    >
      {row.score.toFixed(2)}
    </span>
  );
}

export function ShareRowItem({ row, n }: { row: ShareRow; n?: number }) {
  return (
    <div className="flex items-center gap-3 rounded-xl mb-2 px-4 py-3" style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}>
      {n != null && (
        <span className="w-6 text-right font-display font-bold tabular-nums" style={{ color: "var(--color-muted)" }}>{n}</span>
      )}
      <BookCover title={row.title} author={row.author} className="w-10" />
      <div className="min-w-0 flex-1">
        <p className="font-display font-semibold leading-tight truncate" style={{ color: "var(--color-ink)" }}>{row.title}</p>
        <p className="text-xs mt-0.5 truncate" style={{ color: "var(--color-faint)" }}>
          {[row.author, row.tier ? `${row.tier} tier` : null, readingTimeLabel(row.reading_days)].filter(Boolean).join(" · ")}
        </p>
      </div>
      <ScoreBadge row={row} />
    </div>
  );
}

export function ShareFooter({ profile }: { profile: ShareProfile }) {
  return (
    <p className="text-sm mt-10" style={{ color: "var(--color-muted)" }}>
      Every book is rated on 14 components and ranked by a genre-weighted score.{" "}
      <Link href={`/u/${encodeURIComponent(profile.handle)}`} style={{ color: "var(--color-sage)" }}>
        See {who(profile)}&apos;s full profile
      </Link>{" "}
      (needs an account) or <Link href="/try" style={{ color: "var(--color-sage)" }}>try the predictor</Link>.
    </p>
  );
}

export const kindOf = (k: string | string[] | undefined) => (k === "nonfiction" ? "nonfiction" : "fiction");
