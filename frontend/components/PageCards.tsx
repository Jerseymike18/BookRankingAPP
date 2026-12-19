"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useSelectedLayoutSegment } from "next/navigation";
import { useReadOnly } from "@/lib/readonly-context";
import { cardChoices, cardsByPage, hiddenCards, type CardId, type CardPage } from "@/lib/page-cards";
import { createSupabaseBrowserClient, SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/client";

const hosted = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
const Cards = createContext<{ page?: CardPage; hide?: (id: string) => void; busy?: boolean; hidden: string[]; edit?: () => void; editing: boolean }>({ hidden: [], editing: false });

export function useCards() {
  return useContext(Cards);
}

export function CardGroup({ ids, children }: { ids: CardId[]; children: ReactNode }) {
  const { hidden } = useCards();
  return ids.every(id => hidden.includes(id)) ? null : children;
}

export function OptionalCard({ id, children }: { id: CardId; children: ReactNode }) {
  const { page, hidden } = useCards();
  if (!page || !Object.hasOwn(cardsByPage[page], id)) return children;
  if (hidden.includes(id) || !children) return null;
  return (
    <div className="optional-card" data-card={id}>
      {children}
      <HideCard id={id} />
    </div>
  );
}

export function HideCard({ id }: { id: string }) {
  const { page, hide, busy } = useCards();
  if (!page || !hide || !Object.hasOwn(cardsByPage[page], id)) return null;
  const labels: Record<string, string> = cardsByPage[page];
  const label = "Hide " + labels[id];
  return (
    <button type="button" aria-label={label} title={label} disabled={busy}
      className="card-dismiss" onClick={() => hide(id)}>
      {page === "/wrapped" && "Hide "}<span aria-hidden="true">×</span>
    </button>
  );
}

export default function PageCards({ children }: { children: ReactNode }) {
  // The main segment stays put when a parallel book dialog opens.
  const path = "/" + (useSelectedLayoutSegment() ?? "");
  if (useReadOnly() || !Object.hasOwn(cardsByPage, path)) return children;
  return <Preferences key={path} page={path as CardPage}>{children}</Preferences>;
}

type Settings = { owner: string; hidden: string[] };

function Preferences({ page, children }: { page: CardPage; children: ReactNode }) {
  const key = "cards_" + (page.slice(1) || "home");
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [choices, setChoices] = useState<ReturnType<typeof cardChoices>>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  useTouchDismiss();

  useEffect(() => {
    // Hosted: the reader's account (user_metadata). Local dev has no account, so
    // the choice lasts the tab's session (CLAUDE.md: sessionStorage, not local).
    if (!hosted) {
      function readLocal() {
        let value: unknown;
        try { value = JSON.parse(sessionStorage.getItem(key) ?? "[]"); } catch { /* use defaults */ }
        setSaved({ owner: "local", hidden: hiddenCards(page, value) });
      }
      readLocal();
      return;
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
        sessionStorage.setItem(key, JSON.stringify(next.hidden));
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
  const hide = saved ? (id: string) => {
    if (!busy && !hidden.includes(id)) void save({ ...saved, hidden: [...hidden, id] });
  } : undefined;
  const edit = saved ? () => {
    if (busy) return;
    const nonfictionFirst = document.querySelector("[data-reading-shelf]")?.getAttribute("data-reading-shelf") === "nonfiction";
    const visible = Array.from(document.querySelectorAll<HTMLElement>("main .optional-card[data-card]"))
      .filter(node => node.getClientRects().length > 0)
      .map(node => node.dataset.card!);
    setChoices(cardChoices(page, nonfictionFirst, visible, hidden));
    setError(false);
    setDraft(saved);
    dialog.current?.showModal();
  } : undefined;
  return (
    <Cards.Provider value={{ page, hidden, hide, busy, edit, editing: !!draft || busy }}>
      {error && !draft && (
        <p role="alert" className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[100] rounded-xl bg-(--color-surface) text-(--color-danger) p-3 shadow-lg">
          Couldn’t hide this card. Please try again.
          <button type="button" className="underline ml-3" onClick={() => setError(false)}>Dismiss</button>
        </p>
      )}
      {saved && page !== "/wrapped" && (
        <div className="flex justify-end mb-2">
          <button type="button" className="text-sm font-semibold text-(--color-sage) py-2" disabled={busy} onClick={edit}>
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
          {choices.map(([id, title]) => (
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

// A tap on blank card space reveals ×. A hold works even on full-card
// links and Wrapped slides, whose normal tap already has a destination.
function useTouchDismiss() {
  useEffect(() => {
    let shown: HTMLElement | null = null;
    let pending: HTMLElement | null = null;
    let timer: number | undefined;
    let held = false;

    function clear() {
      clearTimeout(timer);
      pending = null;
      shown?.removeAttribute("data-revealed");
      shown = null;
      held = false;
    }
    function reveal() {
      shown = pending;
      shown?.setAttribute("data-revealed", "");
    }
    function start(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element) || shown?.contains(target)) return;
      clear();
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      const card = target.closest(".optional-card, .wrapped-story");
      pending = card?.querySelector<HTMLElement>(".card-dismiss") ?? null;
      if (!pending) return;
      timer = window.setTimeout(() => {
        held = true;
        reveal();
      }, 400);
    }
    function finish(event: PointerEvent) {
      clearTimeout(timer);
      if (pending && event.target instanceof Element &&
          !event.target.closest("a, button, input, select, textarea, label, summary, [role=button], .wrapped-story")) {
        reveal();
      }
      pending = null;
    }
    function preventHeldAction(event: MouseEvent) {
      if (held && event.target instanceof Element && !shown?.contains(event.target) &&
          (event.type === "contextmenu" || event.detail > 0)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    document.addEventListener("pointerdown", start, true);
    document.addEventListener("pointerup", finish, true);
    document.addEventListener("pointercancel", clear, true);
    document.addEventListener("scroll", clear, true);
    document.addEventListener("click", preventHeldAction, true);
    document.addEventListener("contextmenu", preventHeldAction, true);
    return () => {
      clear();
      document.removeEventListener("pointerdown", start, true);
      document.removeEventListener("pointerup", finish, true);
      document.removeEventListener("pointercancel", clear, true);
      document.removeEventListener("scroll", clear, true);
      document.removeEventListener("click", preventHeldAction, true);
      document.removeEventListener("contextmenu", preventHeldAction, true);
    };
  }, []);
}
