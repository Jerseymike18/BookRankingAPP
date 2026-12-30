import { traceHeader } from "../prediction-trace";
/** Shared request plumbing: backend URL, auth token, apiFetch, static-snapshot reads.
 *  Internal to lib/api: the area files import from here; pages import "@/lib/api". */
import type {
  BookKind,
} from "../types";
import { SUPABASE_URL, SUPABASE_ANON_KEY, createSupabaseBrowserClient } from "../supabase/client";

export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

/** Static (backend-free) deployment: read snapshots from /data/*.json instead
 * of hitting the FastAPI server. Set at build time on Vercel. See
 * scripts/export_static_data.py for how the snapshots are produced. */
export const STATIC = process.env.NEXT_PUBLIC_STATIC_DATA === "1";

/** Auth is ON only on the hosted multi-tenant build: a live backend (not the
 * static snapshot) AND a configured Supabase project. Local dev and the public
 * static build leave the Supabase env unset → auth off → every request behaves
 * exactly as before (no token attached, no login gate). */
export const AUTH_ON = !STATIC && !!SUPABASE_URL && !!SUPABASE_ANON_KEY;

/** A Supabase access token to forward to the backend. On the SERVER it is
 * supplied by the caller — a page reads it from the request cookie via the
 * server-only `lib/supabase/server` and passes it in — so api.ts itself never
 * imports next/headers and stays safe in the client bundle. In the BROWSER it is
 * read here from the cookie-backed client. `undefined` means no token (auth off,
 * a signed-out call, or a global/unauthenticated endpoint). */
export type ServerToken = string | undefined;

/**
 * Thrown when a request was deliberately aborted — the reader pressed Stop.
 *
 * This is NOT an error condition and must never be rendered as one. It exists so
 * a caller can tell "you cancelled this" apart from "this failed", which matters
 * because the two want opposite treatment: a failure is worth reporting and
 * retrying, a cancellation is what was asked for.
 *
 * What it does NOT mean: that the server stopped. Aborting a fetch closes the
 * browser's end of an HTTP request; the handler on the other side runs to
 * completion, and an Anthropic call already in flight is already paid for. The
 * real saving from cancelling is the calls that are never STARTED.
 */
export class RequestCancelled extends Error {
  constructor() {
    super("Cancelled.");
    this.name = "RequestCancelled";
  }
}

export function isCancelled(e: unknown): boolean {
  if (e instanceof RequestCancelled) return true;
  // apiFetch only wraps a rejection from fetch() itself. An abort that lands in
  // the gap between the response arriving and res.json() finishing rejects the
  // body read instead, outside that try — so the raw AbortError has to count too,
  // or a cancel in that window would be reported to the reader as a failure.
  return !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";
}

/** An abort can surface as a DOMException named AbortError, or (in some engines)
 *  as a bare rejection — so the signal's own state is checked as well. */
function isAbort(e: unknown, signal?: AbortSignal | null): boolean {
  if (signal?.aborted) return true;
  return !!e && typeof e === "object" && (e as { name?: string }).name === "AbortError";
}

// Browser-side caches of server data (e.g. the book sheet's library list)
// subscribe here and are dropped after any successful write, so a sheet opened
// after an edit shows the edit.
const writeListeners = new Set<() => void>();
export function onApiWrite(cb: () => void): () => void {
  writeListeners.add(cb);
  return () => writeListeners.delete(cb);
}

/** fetch() for every LIVE-backend call. Attaches the Supabase bearer token —
 * `serverToken` when rendering on the server, otherwise the browser session —
 * and, in the browser, bounces to /login on a 401. In static mode it is never
 * reached (getJSON / assertWritable win first); with auth off it degrades to a
 * plain fetch. */
export async function apiFetch(
  input: string,
  init: RequestInit = {},
  serverToken?: ServerToken,
): Promise<Response> {
  const headers = new Headers(init.headers);
  const trace = traceHeader(init.signal);
  if (trace) headers.set("X-Ledger-Trace", trace);
  if (AUTH_ON) {
    let token = serverToken;
    if (token === undefined && typeof window !== "undefined") {
      const { data } = await createSupabaseBrowserClient().auth.getSession();
      token = data.session?.access_token;
    }
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  let res: Response;
  try {
    res = await fetch(input, { ...init, headers });
  } catch (e) {
    // A deliberate abort rejects here too, and it is NOT a failure — reporting
    // it as one would tell the reader the connection dropped when in fact they
    // pressed Stop. Re-throw it as its own type so callers can tell them apart.
    if (isAbort(e, init.signal)) throw new RequestCancelled();
    // fetch() rejects with a bare "Failed to fetch" for BOTH a genuine
    // connectivity failure AND a response the browser refuses to expose (a
    // server error missing CORS headers looks identical from here). Neither the
    // status nor the message is readable, so say what is actually known instead
    // of surfacing a word that sounds like the network when it often isn't.
    throw new Error(
      "Couldn't reach the server — either the connection dropped or the request " +
      "failed server-side. If it keeps happening, the server log has the detail.",
    );
  }
  if (res.status === 401 && typeof window !== "undefined") {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    // Imported here, not above: it reaches back to this file through predict-jobs.
    const { leaveIfDeleted } = await import("../leave-deleted");
    if (!(await leaveIfDeleted())) {
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load, so the proxy re-runs; this is not a component, so there is no router
      window.location.assign(`/login?next=${next}`);
    }
  }
  const method = (init.method ?? "GET").toUpperCase();
  if (res.ok && method !== "GET" && method !== "HEAD") writeListeners.forEach((f) => f());
  return res;
}

/** API path prefix for a library: fiction → /api, nonfiction → /api/nonfiction. */
export function base(kind: BookKind = "fiction"): string {
  return `${API}${kind === "nonfiction" ? "/api/nonfiction" : "/api"}`;
}

/** Read one snapshot file from frontend/public/data/. Works in both contexts:
 * server components (build/SSR — no origin available, so read from disk) and
 * the browser (fetch the static asset). The variable specifier + ignore
 * comments keep the Node builtins out of the client bundle. */
export async function getJSON<T>(file: string): Promise<T> {
  if (typeof window === "undefined") {
    const fsMod = "node:fs/promises";
    const pathMod = "node:path";
    const fs = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ fsMod);
    const path = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathMod);
    const p = path.join(process.cwd(), "public", "data", file);
    return JSON.parse(await fs.readFile(p, "utf8")) as T;
  }
  const res = await fetch(`/data/${file}`);
  if (!res.ok) throw new Error(`Static data ${file}: ${res.status}`);
  return res.json() as Promise<T>;
}

/** Guard for write/compute functions: hard-fails in a read-only static build so
 * a stray mutation call surfaces immediately instead of silently 404ing. */
export function assertWritable(): void {
  if (STATIC) throw new Error("Read-only deployment");
}
