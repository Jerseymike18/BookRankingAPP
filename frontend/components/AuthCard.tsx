import type { InputHTMLAttributes, ReactNode } from "react";

/** True on the hosted app only; local dev and the showcase have no accounts. */
const AUTH_CONFIGURED =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
  !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** The card the account pages outside the app shell share (/login, /reset-password). */
export function AuthCard({ subtitle, children }: { subtitle: string; children: ReactNode }) {
  return (
    <div className="max-w-sm mx-auto w-full">
      <div
        className="rounded-xl p-6 mt-8"
        style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-card)" }}
      >
        <h1 className="font-display text-3xl font-bold leading-tight mb-1" style={{ color: "var(--color-ink)" }}>
          The Reading Ledger
        </h1>
        <p className="text-xs mb-5" style={{ color: "var(--color-muted)" }}>
          {subtitle}
        </p>
        {AUTH_CONFIGURED ? (
          children
        ) : (
          <p className="text-sm" style={{ color: "var(--color-muted)" }}>
            Authentication is not configured for this deployment.
          </p>
        )}
      </div>
    </div>
  );
}

/** One labelled input. */
export function AuthField({
  label,
  onValue,
  ...input
}: { label: string; onValue: (value: string) => void } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="text-xs font-medium" style={{ color: "var(--color-muted)" }}>
      {label}
      <input
        required
        {...input}
        onChange={(e) => onValue(e.target.value)}
        className="w-full mt-1 px-3 py-2 rounded-lg text-sm border focus:outline-none focus:ring-2"
        style={{
          background: "var(--color-surface-2)",
          border: "1px solid transparent",
          color: "var(--color-ink)",
          fontFamily: "var(--font-body)",
        }}
      />
    </label>
  );
}

export function AuthError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-sm" style={{ color: "var(--color-spine-f)" }}>
      {children}
    </p>
  );
}

export function AuthSubmit({ disabled, children }: { disabled: boolean; children: ReactNode }) {
  return (
    <button
      type="submit"
      disabled={disabled}
      className="mt-1 px-6 py-3 rounded-xl font-semibold text-sm disabled:opacity-40 transition-colors"
      style={{ background: "var(--color-action)", color: "var(--color-on-accent)" }}
    >
      {children}
    </button>
  );
}
