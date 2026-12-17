import { createRequestHandler } from "react-router";
import { requestStore, type RequestStore } from "../app/lib/platform/context.server";

/**
 * Cloudflare Workers entry (built with `LENDEN_TARGET=cloudflare`, see wrangler.jsonc). Each request
 * runs with its own RequestStore: background work (emails, webhooks, alerts) is kept alive with
 * waitUntil, and the request's database client is closed once the response has been sent and that
 * work is done. The cron trigger calls /api/cron/run, as the Docker container's loop does.
 */
type Env = { HYPERDRIVE?: { connectionString: string } };
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

const handler = createRequestHandler(() => import("virtual:react-router/server-build"), import.meta.env.MODE);

async function handle(request: Request, env: Env, ctx: ExecutionContext) {
  const pending: Promise<unknown>[] = [];
  const store: RequestStore = {
    waitUntil: (promise) => {
      pending.push(promise);
      ctx.waitUntil(promise);
    },
    connectionString: env.HYPERDRIVE?.connectionString ?? process.env.DATABASE_URL ?? "",
  };
  const close = async () => {
    // Background work can queue more background work; wait until nothing new appears.
    for (let seen = 0; seen < pending.length; ) {
      const batch = pending.slice(seen);
      seen = pending.length;
      await Promise.allSettled(batch);
    }
    await (store.db as { $disconnect(): Promise<void> } | undefined)?.$disconnect();
  };
  const response = await requestStore.run(store, () => handler(request));
  if (!response.body) {
    ctx.waitUntil(close());
    return response;
  }
  // Streamed pages can still query while the body is being sent: close after the last chunk.
  const { readable, writable } = new TransformStream({ flush: () => ctx.waitUntil(close()) });
  ctx.waitUntil(requestStore.run(store, () => response.body!.pipeTo(writable)).catch(() => close()));
  return new Response(readable, response);
}

export default {
  fetch: handle,
  async scheduled(_controller: unknown, env: Env, ctx: ExecutionContext) {
    const site = process.env.SITE_URL?.replace(/\/$/, "");
    if (!site || !process.env.CRON_SECRET) return console.error("Cron needs SITE_URL and CRON_SECRET");
    const response = await handle(new Request(`${site}/api/cron/run`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }), env, ctx);
    if (!response.ok) console.error("Cron failed:", response.status, await response.text());
    else await response.text();
  },
};
