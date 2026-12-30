"use client";

/**
 * DELETE MY ACCOUNT (bottom of My Profile). Says what goes, asks for the password,
 * erases everything at once and signs out. Renders nothing where there is no account
 * to delete: local, the showcase, and the owner (the backend route 404s).
 */

import { useEffect, useState } from "react";
import { deleteAccount, fetchDeleteConfirm, type DeleteConfirm } from "@/lib/api";
import { leaveDeletedAccount } from "@/lib/leave-deleted";
import { AuthError, AuthField } from "@/components/AuthCard";
import BottomSheet from "@/components/BottomSheet";

export default function DeleteAccount() {
  const [kind, setKind] = useState<DeleteConfirm | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    fetchDeleteConfirm().then(setKind).catch(() => setKind(null));
  }, []);

  if (!kind) return null;

  return (
    <div className="mt-10">
      <h2 className="section-title mb-1" style={{ color: "var(--color-ink)" }}>Delete my account</h2>
      <p className="mb-3 text-sm" style={{ color: "var(--color-muted)" }}>
        Erases your library and your sign-in for good. To keep a copy of your books, export them
        above first.
      </p>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="btn-quiet text-sm font-medium px-3 py-1.5 rounded-lg"
        style={{ color: "var(--color-danger)" }}
      >
        Delete my account…
      </button>
      {open && (
        <BottomSheet label="Delete my account" onClose={() => setOpen(false)}>
          <ConfirmDelete kind={kind} />
        </BottomSheet>
      )}
    </div>
  );
}

function ConfirmDelete({ kind }: { kind: DeleteConfirm }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(kind, typed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t delete your account.");
      setBusy(false);
      return;
    }
    await leaveDeletedAccount();
  }

  const ready = kind === "word" ? typed.trim().toUpperCase() === "DELETE" : typed.length > 0;

  return (
    <form onSubmit={onSubmit} className="max-w-md mx-auto flex flex-col gap-4 pb-2">
      <h2 className="font-display text-2xl font-bold" style={{ color: "var(--color-ink)" }}>
        Delete your account?
      </h2>
      <div className="text-sm space-y-2" style={{ color: "var(--color-ink)" }}>
        <p>
          This erases your books and ratings, To-Read list, predictions, private notes, reading
          dates, own genres, public profile and share links, along with your sign-in.
        </p>
        <p>It happens straight away and <strong>can’t be undone</strong>.</p>
      </div>
      {kind === "word" ? (
        <AuthField label="Type DELETE to confirm" type="text" autoComplete="off" autoCapitalize="characters"
          value={typed} onValue={setTyped} />
      ) : (
        <AuthField label="Your password" type="password" autoComplete="current-password"
          value={typed} onValue={setTyped} />
      )}
      {error && <AuthError>{error}</AuthError>}
      <button
        type="submit"
        disabled={busy || !ready}
        className="px-6 py-3 rounded-xl font-semibold text-sm disabled:opacity-40 transition-colors"
        style={{ background: "var(--color-danger)", color: "var(--color-on-accent)" }}
      >
        {busy ? "Deleting…" : "Delete everything"}
      </button>
    </form>
  );
}
