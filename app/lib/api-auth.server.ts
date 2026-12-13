import type { App } from "~/generated/prisma/client";
import { apiError } from "./api.server";
import { authenticateApp } from "./apps.server";
import { hit, isLimited } from "./rate-limit.server";

/** 120 requests a minute per app. */
const LIMIT = 120;

/** The calling app, or the error Response to return (401 / 429). */
export async function requireApp(request: Request): Promise<App | Response> {
  const app = await authenticateApp(request);
  if (!app) return apiError(401, "unauthorized", "Send a valid API key: Authorization: Bearer lak_…");
  const key = `api:${app.id}`;
  if (isLimited(key, LIMIT)) return apiError(429, "rate_limited", "Too many requests. Slow down to 120 a minute.");
  hit(key, 60_000);
  return app;
}
