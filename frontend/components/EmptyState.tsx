import Link from "next/link";

/**
 * EMPTY STATE — what a page shows when there is nothing to list yet: a small
 * fan of blank jackets (in the tier spine colours), a headline, one line of
 * why, and the one thing to do next. `compact` is the in-list version (a
 * filter that matched nothing, an empty queue).
 *
 * No hooks, so it renders on the server or the client. Fable tokens only.
 */
export type EmptyAction =
  | { label: string; href: string; onClick?: never }
  | { label: string; onClick: () => void; href?: never };

export default function EmptyState({
  title,
  body,
  action,
  secondary,
  compact = false,
}: {
  title: string;
  body?: React.ReactNode;
  /** The primary next step (solid button). */
  action?: EmptyAction;
  /** An optional second way forward (quiet button). */
  secondary?: EmptyAction;
  compact?: boolean;
}) {
  return (
    <div className={`empty-state${compact ? " is-compact" : ""}`} role="status">
      <span className="empty-fan" aria-hidden="true">
        <span className="empty-jacket spine-fill-b" />
        <span className="empty-jacket spine-fill-a" />
        <span className="empty-jacket spine-fill-s" />
      </span>
      <p className="empty-title">{title}</p>
      {body && <p className="empty-body">{body}</p>}
      {(action || secondary) && (
        <div className="empty-actions">
          {action && <ActionButton a={action} primary />}
          {secondary && <ActionButton a={secondary} />}
        </div>
      )}
    </div>
  );
}

function ActionButton({ a, primary = false }: { a: EmptyAction; primary?: boolean }) {
  const cls = `empty-btn${primary ? " is-primary" : ""}`;
  return a.href != null ? (
    <Link href={a.href} className={cls}>{a.label}</Link>
  ) : (
    <button type="button" onClick={a.onClick} className={cls}>{a.label}</button>
  );
}
