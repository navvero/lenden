import { createDb } from "~/lib/platform/db-client.server";

/** The database. On Cloudflare Workers the build swaps in platform/db-client.worker.ts. */
export const db = createDb();
