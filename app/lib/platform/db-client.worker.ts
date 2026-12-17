import { PrismaPg } from "@prisma/adapter-pg";
// The Cloudflare build points ~/generated/prisma at the workerd client (vite.config.ts).
import { PrismaClient } from "~/generated/prisma/client";
import { requestStore } from "./context.server";

/**
 * Cloudflare Workers: a connection can't outlive the request that opened it, so each request gets
 * its own client (made on first use, closed by workers/app.ts when the response and its
 * background work are done). `db` forwards every call to the current request's client.
 */
export function currentClient(): PrismaClient {
  const store = requestStore.getStore();
  if (!store) throw new Error("Database used outside a request");
  store.db ??= new PrismaClient({ adapter: new PrismaPg({ connectionString: store.connectionString, max: 1 }) });
  return store.db as PrismaClient;
}

export function createDb(): PrismaClient {
  return new Proxy({} as PrismaClient, {
    get(_, key) {
      const client = currentClient();
      const value = Reflect.get(client, key);
      return typeof value === "function" ? value.bind(client) : value;
    },
  });
}
