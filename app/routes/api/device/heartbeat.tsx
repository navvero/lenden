import { z } from "zod";
import type { Route } from "./+types/heartbeat";
import { apiError, apiOk, methodNotAllowed, readJson } from "~/lib/api.server";
import { db } from "~/lib/db.server";
import { authenticateDevice } from "~/lib/devices.server";
import { PROVIDER_SENDERS } from "~/lib/sms-parser";

const schema = z.object({ battery: z.number().int().min(0).max(100).optional(), appVersion: z.string().trim().max(40).optional() });

/**
 * POST (Bearer device key) { battery?, appVersion? } → the sender ids the app should forward and
 * the server time. The app calls it every few minutes; the admin shows the phone as online.
 */
export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") return methodNotAllowed();
  const device = await authenticateDevice(request);
  if (!device) return apiError(401, "unauthorized", "Missing or revoked device key. Pair the phone again.");
  const body = (await readJson(request, schema)) ?? {};
  await db.device.update({
    where: { id: device.id },
    data: { ...(body.battery !== undefined ? { battery: body.battery } : {}), ...(body.appVersion ? { appVersion: body.appVersion } : {}) },
  });
  return apiOk({ ok: true, serverTime: new Date().toISOString(), senders: Object.values(PROVIDER_SENDERS).flat() });
}

export const loader = methodNotAllowed;
