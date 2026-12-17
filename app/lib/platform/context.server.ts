import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request state on Cloudflare Workers, set by workers/app.ts. The Docker server never sets it:
 * there one long-running process keeps background work alive on its own.
 */
export type RequestStore = {
  /** Keeps the Worker alive until the promise settles (ExecutionContext.waitUntil). */
  waitUntil(promise: Promise<unknown>): void;
  /** Postgres connection string for this request (Hyperdrive when bound, else DATABASE_URL). */
  connectionString: string;
  /** This request's database client, made on first use (see platform/db-client.worker.ts). */
  db?: unknown;
};

export const requestStore = new AsyncLocalStorage<RequestStore>();

/** Work that may finish after the response (emails, webhooks, alerts). */
export function runAfterResponse(work: Promise<unknown>) {
  requestStore.getStore()?.waitUntil(work);
}
