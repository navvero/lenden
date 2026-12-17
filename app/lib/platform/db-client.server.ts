import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "~/generated/prisma/client";

declare global {
  var __prisma: PrismaClient | undefined;
}

/** Docker / dev server: one client for the whole process, reused across dev-server reloads. */
export function createDb(): PrismaClient {
  if (globalThis.__prisma) return globalThis.__prisma;
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  if (process.env.NODE_ENV !== "production") globalThis.__prisma = client;
  return client;
}
