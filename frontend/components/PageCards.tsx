"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useSelectedLayoutSegment } from "next/navigation";
import { useReadOnly } from "@/lib/readonly-context";
import { cardsByPage, hiddenCards, type CardId, type CardPage } from "@/lib/page-cards";
import { createSupabaseBrowserClient, SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/client";

const hosted = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
const Cards = createContext<{ hidden: string[]; edit?: () => void; editing: boolean }>({ hidden: [], editing: false });

export function useCards() {
  return useContext(Cards);
}

export function CardGroup({ ids, children }: { ids: CardId[]; children: ReactNode }) {
  const { hidden } = useCards();
  return ids.every(id => hidden.includes(id)) ? null : children;
}

export function OptionalCard({ id, children }: { id: CardId; children: ReactNode }) {
  return useCards().hidden.includes(id) ? null : children;
}

export default function PageCards({ children }: { children: ReactNode }) {
  // The main segment stays put when a parallel book dialog opens.
  const path = "/" + useSelectedLayoutSegment();
  if (useReadOnly() || !Object.hasOwn(cardsByPage, path)) return children;
  return <Preferences key={path} page={path as CardPage}>{children}</Preferences>;
}

type Settings = { owner: string; hidden: string[] };

function Preferences({ page, children }: { page: CardPage; children: ReactNode }) {
  const key = "cards_" + page.slice(1);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!hosted) {
      function readLocal() {
        let value: unknown;
        try { value = JSON.parse(localStorage.getItem(key) ?? "[]"); } catch { /* use defaults */ }
        setSaved({ owner: "local", hidden: hiddenCards(page, value) });
      }
      readLocal();
      window.addEventListener("storage", readLocal);
      return () => window.removeEventListener("storage", readLocal);
    }
    const { data } = createSupabaseBrowserClient().auth.onAuthStateChange((_, session) => {
      const user = session?.user;
      setSaved(user ? { owner: user.id, hidden: hiddenCards(page, user.user_metadata[key]) } : null);
      setDraft(current => current?.owner === user?.id ? current : null);
    });
    return () => data.subscription.unsubscribe();
  }, [key, page]);

  async function save(next: Settings) {
    setBusy(true);
    setError(false);
    try {
      if (hosted) {
        const { auth } = createSupabaseBrowserClient();
        const { data } = await auth.getUser();
        if (data.user?.id !== next.owner) throw new Error("Account changed");
        const result = await auth.updateUser({ data: { [key]: next.hidden } });
        if (result.error) throw result.error;
        // Refresh the token as well as the session's user metadata.
        await auth.refreshSession();
      } else {
        localStorage.setItem(key, JSON.stringify(next.hidden));
      }
      setSaved(current => current?.owner === next.owner ? next : current);
      dialog.current?.close();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  const hidden = saved?.hidden ?? [];
  const edit = saved ? () => {
    setError(false);
    setDraft(saved);
    dialog.current?.showModal();
  } : undefined;
  return (
    <Cards.Provider value={{ hidden, edit, editing: !!draft }}>
      {saved && page !== "/wrapped" && (
        <div className="flex justify-end mb-2">
          <button type="button" className="text-sm font-semibold text-(--color-sage) py-2" onClick={edit}>
            Customize cards{hidden.length > 0 && ` · ${hidden.length} hidden`}
          </button>
        </div>
      )}
      {saved && <dialog key={saved.owner} ref={dialog} aria-label="Customize cards"
        onCancel={event => { if (busy) event.preventDefault(); }}
        onClose={() => setDraft(null)}
        className="m-auto w-[min(28rem,94vw)] max-h-[85dvh] rounded-2xl bg-(--color-surface) text-(--color-ink) backdrop:bg-black/40">
        {draft && <fieldset disabled={busy} className="min-w-0 p-5">
          <h2 className="section-title">Customize cards</h2>
          <p className="text-sm my-3">Choose what to show on this page{hosted ? " for your account" : " in this browser"}. Hidden cards keep their data. Some appear only when data is available.</p>
          <button type="button" className="underline py-2" onClick={() => setDraft({ ...draft, hidden: [] })}>Show all</button>
          {Object.entries(cardsByPage[page]).map(([id, title]) => (
            <label key={id} className="flex items-center gap-3 min-h-11 border-t border-(--color-rule) text-sm">
              <input type="checkbox" className="size-5 shrink-0 accent-(--color-sage)" checked={!draft.hidden.includes(id)}
                onChange={event => setDraft({ ...draft, hidden: event.target.checked
                  ? draft.hidden.filter(item => item !== id) : [...draft.hidden, id] })} />
              {title}
            </label>
          ))}
          <div className="sticky bottom-0 bg-(--color-surface) py-2">
            {error && <p role="alert">Couldn’t save your cards. Please try again.</p>}
            <div className="flex justify-end gap-5">
              <button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
              <button type="button" className="rounded-full bg-(--color-action) text-(--color-on-accent) px-5 py-2" onClick={() => save(draft)}>
                {busy ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        </fieldset>}
      </dialog>}
      {children}
    </Cards.Provider>
  );
}
