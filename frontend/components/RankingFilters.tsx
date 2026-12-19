"use client";
import { useState, useEffect } from "react";
import {
  bookKey,
  parseShelves,
  type Shelf,
  type Entry,
} from "@/lib/bookshelves";
import {
  createSupabaseBrowserClient,
  SUPABASE_URL,
  SUPABASE_ANON_KEY,
} from "@/lib/supabase/client";
import { useReadOnly } from "@/lib/readonly-context";

const key = "trl_bookshelves";
const hosted = !!(SUPABASE_URL && SUPABASE_ANON_KEY);
type Account = { owner: string; shelves: Shelf[] };

export function useRankingFilters() {
  const readOnly = useReadOnly();
  const [account, setAccount] = useState<Account | null>(null);
  const [name, setName] = useState("");
  const [readCount, setReadCount] = useState("");
  const [length, setLength] = useState("");
  const [series, setSeries] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (readOnly) return;
    if (!hosted) {
      function load() {
        try {
          setAccount({
            owner: "local",
            shelves: parseShelves(
              JSON.parse(sessionStorage.getItem(key) ?? "[]"),
            ),
          });
        } catch {
          setError("Shelf storage unavailable.");
        }
      }
      load();
      return;
    }
    const { data } = createSupabaseBrowserClient().auth.onAuthStateChange(
      (_, session) => {
        const user = session?.user;
        setAccount(
          user
            ? { owner: user.id, shelves: parseShelves(user.user_metadata[key]) }
            : null,
        );
      },
    );
    return () => data.subscription.unsubscribe();
  }, [readOnly]);
  const shelf = readOnly
    ? undefined
    : account?.shelves.find((s) => s.name === name);
  async function save(shelves: Shelf[], selection: string) {
    if (!account || busy) return;
    setBusy(true);
    setError("");
    try {
      const json = JSON.stringify(shelves);
      if (hosted) {
        // Account metadata travels in the auth cookie. Keep it bounded.
        if (new TextEncoder().encode(json).length > 1500) {
          setError(
            "Shelf storage is full. Remove a book or shorten a shelf name.",
          );
          return;
        }
        const { auth } = createSupabaseBrowserClient();
        const { data } = await auth.getUser();
        if (
          data.user?.id !== account.owner ||
          JSON.stringify(parseShelves(data.user.user_metadata[key])) !==
            JSON.stringify(account.shelves)
        ) {
          setError("Shelves changed. Reload before editing.");
          return;
        }
        const result = await auth.updateUser({ data: { [key]: shelves } });
        if (result.error) throw result.error;
      } else sessionStorage.setItem(key, json);
      setAccount((current) =>
        current?.owner === account.owner ? { ...current, shelves } : current,
      );
      setName(selection);
    } catch {
      setError("Could not save shelves. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return {
    account: readOnly ? null : account,
    shelf,
    setName,
    readCount,
    setReadCount,
    length,
    setLength,
    series,
    setSeries,
    busy,
    error,
    save,
  };
}

export default function RankingFilters({
  filters: f,
  rows,
  count,
  resetAuthor,
}: {
  filters: ReturnType<typeof useRankingFilters>;
  rows: Entry[];
  count: number;
  resetAuthor: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const shelves = f.account?.shelves ?? [];
  const name = draft.trim();
  const shelf = f.shelf;
  const duplicate = shelves.some(
    (s) => s.name.toLowerCase() === name.toLowerCase(),
  );
  const active = shelf || f.readCount || f.length || f.series;
  return (
    <details className="my-3 rounded-xl bg-(--color-surface) p-3 text-sm">
      <summary className="cursor-pointer font-semibold wrap-anywhere">
        {f.account ? "Shelves & filters" : "More filters"}
        {active
          ? " · " +
            (shelf?.name ?? "Filtered") +
            " · " +
            count +
            (count === 1 ? " match" : " matches")
          : ""}
      </summary>
      <div className="flex flex-wrap gap-3 my-3">
        {f.account && (
          <select
            className="max-w-full"
            aria-label="Bookshelf"
            value={shelf?.name ?? ""}
            onChange={(e) => f.setName(e.target.value)}
          >
            <option value="">All shelves</option>
            {shelves.map((s) => (
              <option key={s.name}>{s.name}</option>
            ))}
          </select>
        )}
        <select
          className="max-w-full"
          aria-label="Filter by read count"
          value={f.readCount}
          onChange={(e) => f.setReadCount(e.target.value)}
        >
          <option value="">Any read count</option>
          <option value="once">Read once</option>
          <option value="again">Reread</option>
        </select>
        <select
          aria-label="Page count"
          value={f.length}
          onChange={(e) => f.setLength(e.target.value)}
        >
          <option value="">Any length</option>
          <option value="short">Under 250 pages</option>
          <option value="medium">250–500 pages</option>
          <option value="long">Over 500 pages</option>
          <option value="unknown">Unknown length</option>
        </select>
        <select
          aria-label="Series status"
          value={f.series}
          onChange={(e) => f.setSeries(e.target.value)}
        >
          <option value="">All formats</option>
          <option value="series">In a series</option>
          <option value="solo">Standalone</option>
        </select>
        <button
          className="underline"
          onClick={() => {
            f.setName("");
            f.setReadCount("");
            f.setLength("");
            f.setSeries("");
            resetAuthor();
          }}
        >
          Clear filters
        </button>
      </div>
      {f.account && (
        <fieldset disabled={f.busy} className="min-w-0">
          <div className="flex flex-wrap gap-3">
            <input
              className="max-w-full border rounded-lg p-2"
              aria-label="New shelf name"
              placeholder="New shelf name"
              maxLength={40}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <button
              disabled={!name || duplicate}
              className="disabled:opacity-50"
              onClick={() => {
                void f.save([...shelves, { name, books: [] }], name);
                setDraft("");
              }}
            >
              Create shelf
            </button>
            {duplicate && <span>Name already in use</span>}
          </div>
          {shelf && (
            <>
              <div className="flex flex-wrap gap-3 my-3">
                <input
                  className="max-w-full border rounded-lg p-2"
                  aria-label="Find books for shelf"
                  value={query}
                  placeholder="Find a title in this view"
                  onChange={(e) => setQuery(e.target.value)}
                />
                <button
                  onClick={() => {
                    if (
                      window.confirm(
                        "Delete “" +
                          shelf.name +
                          "”? Your books stay in Rankings.",
                      )
                    )
                      void f.save(
                        shelves.filter((s) => s !== shelf),
                        "",
                      );
                  }}
                >
                  Delete shelf
                </button>
              </div>
              <div className="max-h-48 overflow-auto">
                {rows
                  .filter((r) =>
                    r.book.title
                      .toLowerCase()
                      .includes(query.trim().toLowerCase()),
                  )
                  .map((r) => {
                    const id = bookKey(r);
                    const checked = shelf.books.includes(id);
                    return (
                      <label
                        key={id}
                        className="flex gap-2 py-2 items-center wrap-anywhere"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const books = checked
                              ? shelf.books.filter((b) => b !== id)
                              : [...shelf.books, id];
                            void f.save(
                              shelves.map((s) =>
                                s === shelf ? { ...s, books } : s,
                              ),
                              shelf.name,
                            );
                          }}
                        />
                        {r.book.title} · {r.kind}
                      </label>
                    );
                  })}
              </div>
            </>
          )}
          {!hosted && (
            <p className="mt-2 text-xs">Local shelves last for this tab.</p>
          )}
        </fieldset>
      )}
      {f.error && <p role="alert">{f.error}</p>}
      {count === 0 && (
        <p role="status">No matches. Adjust your filters or shelf selection.</p>
      )}
    </details>
  );
}
