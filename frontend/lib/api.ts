/**
 * Client for the FastAPI backend (and the static snapshot), split by area
 * under lib/api/. Import from "@/lib/api" as before; this barrel re-exports
 * every public function and type. The shared request plumbing lives in
 * lib/api/http.ts and is not re-exported beyond what pages already used.
 */
export type { ServerToken } from "./api/http";
export { RequestCancelled, isCancelled } from "./api/http";
export * from "./api/account";
export * from "./api/books";
export * from "./api/predict";
export * from "./api/reading";
export * from "./api/engine";
export * from "./api/tuning";
export * from "./api/share";
