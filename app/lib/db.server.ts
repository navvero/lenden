import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "~/generated/prisma/client";

declare global {
  var __prisma: PrismaClient | undefined;
}

/**
 * One client per process, reused across dev-server reloads. On Vercel every function instance has
 * its own process, so each keeps only a few connections and lets idle ones go quickly; that keeps
 * many instances from using up the database's connection limit.
 */
function createDb(): PrismaClient {
  if (globalThis.__prisma) return globalThis.__prisma;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const pool = process.env.VERCEL ? { max: 3, idleTimeoutMillis: 5_000 } : {};
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString, ...pool }) });
  if (process.env.NODE_ENV !== "production") globalThis.__prisma = client;
  return client;
}

/** The database. */
export const db = createDb();
