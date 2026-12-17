import type { Prisma } from "~/generated/prisma/client";
import { db } from "./db.server";

/**
 * Site-wide settings (`Setting` rows, e.g. "general") are read on almost every request, so they
 * are kept in memory for a minute. Saving through `saveSettings` clears the copy at once.
 */
const TTL_MS = 60_000;
const cache = new Map<string, { value: Record<string, unknown>; expires: number }>();

/**
 * The stored object for `key`, or `{}` when nothing is stored. `fresh` skips the copy kept in
 * memory, for values another instance may have just written (the cron's bookkeeping).
 */
export async function readSetting(key: string, { fresh = false } = {}): Promise<Record<string, unknown>> {
  const hit = cache.get(key);
  if (!fresh && hit && hit.expires > Date.now()) return hit.value;
  const row = await db.setting.findUnique({ where: { key } });
  const value = row?.value && typeof row.value === "object" && !Array.isArray(row.value) ? (row.value as Record<string, unknown>) : {};
  cache.set(key, { value, expires: Date.now() + TTL_MS });
  return value;
}

export async function saveSettings(entries: Record<string, Prisma.InputJsonObject>) {
  await db.$transaction(Object.entries(entries).map(([key, value]) => db.setting.upsert({ where: { key }, update: { value }, create: { key, value } })));
  for (const key of Object.keys(entries)) cache.delete(key);
}
