import { timingSafeEqual } from "node:crypto";
import type { Route } from "./+types/cron";
import { apiError, apiOk } from "~/lib/api.server";
import { alertOfflineDevices } from "~/lib/devices.server";
import { dailySummary, housekeeping, invoiceReminders } from "~/lib/jobs.server";
import { alertLateSmartPayments, expireStalePayments } from "~/lib/payments.server";
import { runDueDeliveries } from "~/lib/webhooks.server";

/**
 * GET /api/cron/run with `Authorization: Bearer <CRON_SECRET>` (the container's cron loop calls
 * it every few minutes, see entrypoint.sh). Runs the background work: expire payments (and send
 * their webhooks), retry webhooks, warn about phones that went quiet and about smart-paid
 * payments whose SMS is late, send yesterday's summary each morning, remind customers of open
 * invoices and prune old records. Safe to call as often as you like.
 */
function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/, "") ?? "";
  if (!secret || given.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}

export async function loader({ request }: Route.LoaderArgs) {
  if (!authorized(request)) return apiError(401, "unauthorized", "Missing or wrong CRON_SECRET.");
  await expireStalePayments();
  const webhooks = await runDueDeliveries();
  const offlineAlerts = await alertOfflineDevices();
  const lateSmsAlerts = await alertLateSmartPayments();
  const summarySent = await dailySummary();
  const reminders = await invoiceReminders();
  const pruned = await housekeeping();
  return apiOk({ ok: true, webhooks, offlineAlerts, lateSmsAlerts, summarySent, reminders, pruned });
}
