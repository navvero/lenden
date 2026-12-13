import { z } from "zod";
import type { Route } from "./+types/pair";
import { apiError, apiOk, methodNotAllowed, readJson } from "~/lib/api.server";
import { pairDevice } from "~/lib/devices.server";
import { clientIp, hit, isLimited } from "~/lib/rate-limit.server";

const schema = z.object({ code: z.string().trim().min(10).max(64), appVersion: z.string().trim().max(40).optional() });

/** POST { code, appVersion? } → { key, device }. The code comes from the QR shown in Admin → Devices. */
export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") return methodNotAllowed();
  const limitKey = `pair:${clientIp(request)}`;
  if (isLimited(limitKey, 10)) return apiError(429, "rate_limited", "Too many attempts. Try again in 15 minutes.");
  const body = await readJson(request, schema);
  if (!body) return apiError(400, "invalid_body", "Send JSON: { code, appVersion? }.");
  const paired = await pairDevice(body.code, { appVersion: body.appVersion });
  if (!paired) {
    hit(limitKey, 15 * 60 * 1000);
    return apiError(401, "invalid_code", "This pairing code is wrong or expired. Show a new QR code in the admin.");
  }
  return apiOk(paired, 201);
}

export const loader = methodNotAllowed;
