"use client";

import { Children, isValidElement, createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useSelectedLayoutSegment } from "next/navigation";
import { useReadOnly } from "@/lib/readonly-context";
import { cardOrder, cardSections, inCardOrder, cardChoices, cardsByPage, hiddenCards, type CardId, type CardPage } from "@/lib/page-cards";
import { createSupabaseBrowserClient, SUPABASE_URL, SUPABASE_ANON_KEY } from "@/lib/supabase/client";

const hosted = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
type CardPreferences = {
  page?: CardPage;
  order: string[];
  hidden: string[];
  hide?: (id: string) => void;
  busy?: boolean;
  edit?: () => void;
  editing: boolean;
};

const defaults: CardPreferences = { order: [], hidden: [], editing: false };
const Cards = createContext<CardPreferences>(defaults);
const subscribe = () => () => {};

export function useCards(): CardPreferences {
  const cards = useContext(Cards);
  // Streamed sections may hydrate after the parent has loaded preferences.
  // Match their server markup first, then apply the saved layout.
  const ready = useSyncExternalStore(subscribe, () => true, () => false);
  return ready ? cards : { ...defaults, page: cards.page };
}

// Sort actual React children so keyboard and screen reader order follow the layout.
export function OrderedCards({ children }: { children: ReactNode }) {
  const { order } = useCards();
  return inCardOrder(Children.toArray(children), order,
    child => isValidElement<{ id: string }>(child) ? child.props.id : "");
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

type Settings = { owner: string; hidden: string[]; order: string[] };

function Preferences({ page, children }: { page: CardPage; children: ReactNode }) {
  const key = "cards_" + (page.slice(1) || "home");
  const orderKey = key + "_order";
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
        let value: unknown, order: unknown;
        try {
          value = JSON.parse(sessionStorage.getItem(key) ?? "[]");
          order = JSON.parse(sessionStorage.getItem(orderKey) ?? "[]");
        } catch { /* use defaults */ }
        setSaved({ owner: "local", order: cardOrder(page, order), hidden: hiddenCards(page, value) });
      }
      readLocal();
      return;
    }
    const { data } = createSupabaseBrowserClient().auth.onAuthStateChange((_, session) => {
      const user = session?.user;
      setSaved(user ? { owner: user.id, order: cardOrder(page, user.user_metadata[orderKey]), hidden: hiddenCards(page, user.user_metadata[key]) } : null);
      setDraft(current => current?.owner === user?.id ? current : null);
    });
    return () => data.subscription.unsubscribe();
  }, [key, orderKey, page]);

  async function save(next: Settings) {
    setBusy(true);
    setError(false);
    try {
      if (hosted) {
        const { auth } = createSupabaseBrowserClient();
        const { data } = await auth.getUser();
        if (data.user?.id !== next.owner) throw new Error("Account changed");
        const dataPatch: Record<string, string[]> = { [key]: next.hidden };
        if (next.order !== saved?.order) dataPatch[orderKey] = next.order;
        const result = await auth.updateUser({ data: dataPatch });
        if (result.error) throw result.error;
        // Refresh the token as well as the session's user metadata.
        await auth.refreshSession();
      } else {
        if (next.order !== saved?.order) sessionStorage.setItem(orderKey, JSON.stringify(next.order));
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

  const [available, setAvailable] = useState(() => new Set<string>());
  const [announcement, setAnnouncement] = useState("");
  const sections = cardSections[page] ?? [];
  const ordered = sections.reduce((list, group) =>
    inCardOrder(list, (draft?.order ?? []).filter(key => group.some(id => key === id)), ([id]) => id), choices);
  const rows = [...ordered.filter(([id]) => available.has(id)), ...ordered.filter(([id]) => !available.has(id))];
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
    setChoices(cardChoices(page, nonfictionFirst));
    setAvailable(new Set(page === "/wrapped" ? Object.keys(cardsByPage[page]) : [...visible, ...hidden]));
    setError(false);
    setAnnouncement("");
    setDraft(saved);
    dialog.current?.showModal();
  } : undefined;
  return (
    <Cards.Provider value={{ page, order: saved?.order ?? [], hidden, hide, busy, edit, editing: !!draft || busy }}>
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
        className="m-auto w-[min(28rem,94vw)] max-h-[85dvh] scroll-pb-20 rounded-2xl bg-(--color-surface) text-(--color-ink) backdrop:bg-black/40">
        {draft && <fieldset disabled={busy} className="min-w-0 p-5">
          <h2 className="section-title">Customize cards</h2>
          <p className="text-sm my-3">Choose what to show on this page{hosted ? " for your account" : " in this browser"}. Hidden cards keep their data. Some appear only when data is available.</p>
          <div className="flex justify-between items-center text-sm mb-2">
            <button type="button" className="underline min-h-11" onClick={() => setDraft({ ...draft, hidden: [] })}>Show all</button>
            {sections.length > 0 && <button type="button" className="underline min-h-11 disabled:opacity-50"
              disabled={!draft.order.length} onClick={() => {
                setDraft({ ...draft, order: [] });
                setAnnouncement("Default order restored.");
              }}>Reset order</button>}
          </div>
          {sections.length > 0 && <p className="text-xs text-(--color-muted) mb-3">Use the arrows to move cards within a section. Save to apply.</p>}
          <p role="status" className="sr-only">{announcement}</p>
          {rows.map(([id, title], i) => {
            const group = sections.find(ids => ids.some(item => item === id));
            const peers = group && available.has(id)
              ? rows.filter(([key]) => available.has(key) && group.some(item => item === key)) : [];
            const at = peers.findIndex(([key]) => key === id);
            function move(step: number) {
              const other = peers[at + step]?.[0];
              if (!other || !draft) return;
              const swapped = ordered.map(([key]) => key === id ? other : key === other ? id : key);
              setDraft({ ...draft, order: cardOrder(page, swapped) });
              setAnnouncement(`${title}, position ${at + step + 1} of ${peers.length} in section.`);
            }
            return (
              <div key={id}>
                {i === available.size && <p className="text-xs font-semibold my-3">When available</p>}
                <div className="flex items-center border-t border-(--color-rule) text-sm">
                  <label className="flex items-center gap-3 min-h-11 flex-1 min-w-0 py-2">
                    <input type="checkbox" className="size-5 shrink-0 accent-(--color-sage)" checked={!draft.hidden.includes(id)}
                      onChange={event => setDraft({ ...draft, hidden: event.target.checked
                        ? draft.hidden.filter(item => item !== id) : [...draft.hidden, id] })} />
                    {title}
                  </label>
                  {peers.length > 1 && ([-1, 1] as const).map(step => (
                    <button key={step} type="button" className="size-11 shrink-0 rounded-lg text-lg text-(--color-sage) hover:bg-(--color-surface-2) aria-disabled:opacity-30 aria-disabled:cursor-default"
                      aria-label={`Move ${title} ${step < 0 ? "up" : "down"}`}
                      aria-disabled={!peers[at + step]} onClick={event => {
                        move(step);
                        const button = event.currentTarget;
                        requestAnimationFrame(() => button.scrollIntoView({ block: "nearest" }));
                      }}>
                      {step < 0 ? "↑" : "↓"}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          <div className="sticky bottom-0 bg-(--color-surface) py-2 border-t border-(--color-rule)">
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
