import { z } from "zod";
import type { Route } from "./+types/sms";
import { apiError, apiOk, methodNotAllowed, readJson } from "~/lib/api.server";
import { authenticateDevice } from "~/lib/devices.server";
import { recordSms, sanitizeReceivedAt } from "~/lib/sms.server";

const schema = z.object({
  messages: z
    .array(
      z.object({
        sender: z.string().trim().min(1).max(40),
        body: z.string().trim().min(1).max(1000),
        /** Epoch milliseconds or an ISO date. */
        receivedAt: z.union([z.number().int().positive(), z.iso.datetime({ offset: true })]),
      }),
    )
    .min(1)
    .max(50),
});

/**
 * POST (Bearer device key) { messages: [{ sender, body, receivedAt }] } → one result per message,
 * in order: "created" or "duplicate", with whether it was read as incoming money.
 */
export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") return methodNotAllowed();
  const device = await authenticateDevice(request);
  if (!device) return apiError(401, "unauthorized", "Missing or revoked device key. Pair the phone again.");
  const body = await readJson(request, schema);
  if (!body) return apiError(400, "invalid_body", "Send JSON: { messages: [{ sender, body, receivedAt }] } (1-50 messages).");
  const results = [];
  for (const m of body.messages) {
    const saved = await recordSms({ deviceId: device.id, sender: m.sender, body: m.body, receivedAt: sanitizeReceivedAt(new Date(m.receivedAt)) });
    results.push({ result: saved.result, parsed: saved.parsed });
  }
  return apiOk({ results });
}

export const loader = methodNotAllowed;
