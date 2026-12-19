"use client";

import { useEffect, useState } from "react";
import { fetchDeltaLog } from "@/lib/api";
import { forecastLabel } from "@/lib/forecast-history";
import { readYears } from "@/lib/reads";
import { useReadOnly } from "@/lib/readonly-context";
import type { Book, BookKind, DeltaLogEntry } from "@/lib/types";
import type { SortCategory } from "./SortPicker";

type Row = { key: string; book: Book; kind: BookKind };

export default function RankingTable({
  rows, categories, value, onOpen, sortKey, sortLabel,
}: {
  rows: Row[];
  categories: SortCategory[];
  value: (key: string, index: number) => string;
  onOpen: (key: string) => void;
  sortKey: string;
  sortLabel: string;
}) {
  const readOnly = useReadOnly();
  const privateFiction = !readOnly && rows.some(row => row.kind === "fiction");
  const [history, setHistory] = useState<Map<string, DeltaLogEntry> | "error" | null>(null);
  useEffect(() => {
    if (!privateFiction) return;
    let active = true;
    fetchDeltaLog().then(({ entries }) => {
      // Match ForecastHistory's first record per title, including its source.
      const log = new Map<string, DeltaLogEntry>();
      for (const entry of entries) {
        const title = entry.title.trim().toLowerCase();
        if (!log.has(title)) log.set(title, entry);
      }
      if (active) setHistory(log);
    }).catch(() => { if (active) setHistory("error"); });
    return () => { active = false; };
  }, [privateFiction]);

  const options = categories.flatMap(c => c.components);
  const [selected, setSelected] = useState<string[]>([]);
  const columns = [0, 1].map(i => options.find(o => o.key === selected[i]) ?? options[i]).filter(Boolean);
  const extra = !["wa", "genre", "title", "type"].includes(sortKey) && !columns.some(c => c.key === sortKey);

  return (
    <>
      <div className="rank-fields">
        {columns.map((field, i) => (
          <label key={i}>Component {i + 1}
            <select value={field.key} onChange={e => {
              const keys = columns.map(c => c.key);
              keys[i] = e.target.value;
              setSelected(keys);
            }}>
              {categories.map(c => (
                <optgroup key={c.key} label={c.label}>
                  {c.components.map(o => (
                    <option key={o.key} value={o.key} disabled={columns[1 - i]?.key === o.key}>{o.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
        ))}
      </div>
      {privateFiction && <p className="mb-2 text-xs" aria-live="polite">
        {!history ? "Loading forecasts…" : history === "error" ? "Forecasts unavailable." :
          "Δ WA uses the logged rating minus the forecast. Current ratings may differ."}
      </p>}
      <div className="rank-scroll" role="region" aria-label="Book rankings, scroll for more columns" tabIndex={0}>
        <table>
          <thead><tr>
            <th>#</th><th>Title</th><th>WA</th>{extra && <th>{sortLabel}</th>}
            <th>Author</th><th>Genre</th><th>Year read</th>
            {columns.map(c => <th key={c.key}>{c.label}</th>)}
            {privateFiction && <th>Δ WA</th>}
          </tr></thead>
          <tbody>{rows.map(({ book, kind, key }, i) => {
            const record = privateFiction && kind === "fiction" && history instanceof Map
              ? history.get(book.title.trim().toLowerCase()) : undefined;
            const delta = record?.d_wa;
            return (
              <tr key={key}>
                <td>{i + 1}</td>
                <th scope="row"><button type="button" aria-haspopup="dialog" onClick={() => onOpen(key)}>
                  {book.title}<small>{kind === "fiction" ? "Fiction" : "Nonfiction"}</small>
                </button></th>
                <td>{book.wa.toFixed(2)}</td>
                {extra && <td>{value(sortKey, i)}</td>}
                <td>{book.author}</td><td>{book.genre}</td><td>{readYears(book).join(", ") || "—"}</td>
                {columns.map(c => <td key={c.key}>{value(c.key, i)}</td>)}
                {privateFiction && <td>{record && delta != null && record.pred_wa != null
                  ? <>{delta > 0 ? "+" : ""}{delta.toFixed(2)}<small>{forecastLabel(record)}</small></> : "—"}</td>}
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </>
  );
}
