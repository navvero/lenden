import { timingSafeEqual } from "node:crypto";
import type { Route } from "./+types/cron";
import { apiError, apiOk } from "~/lib/api.server";
import { db } from "~/lib/db.server";
import { alertOfflineDevices } from "~/lib/devices.server";
import { dailySummary, housekeeping, invoiceReminders } from "~/lib/jobs.server";
import { alertLateSmartPayments, expireStalePayments } from "~/lib/payments.server";
import { runDueDeliveries } from "~/lib/webhooks.server";

/**
 * GET /api/cron/run with `Authorization: Bearer <CRON_SECRET>` (the Docker container's cron loop, or
 * cron-job.org on Vercel, calls it every few minutes). Runs the background work: expire payments (and send
 * their webhooks), retry webhooks, warn about phones that went quiet and about smart-paid
 * payments whose SMS is late, send yesterday's summary each morning, remind customers of open
 * invoices and prune old records. Safe to call as often as you like: a run that starts while
 * another is still going (two containers, or a slow run on Vercel) does nothing.
 */
function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/, "") ?? "";
  if (!secret || given.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(secret));
}

/** Any fixed number; the transaction-level advisory lock that keeps cron runs from overlapping. */
const CRON_LOCK = 4_826_301;

export async function loader({ request }: Route.LoaderArgs) {
  if (!authorized(request)) return apiError(401, "unauthorized", "Missing or wrong CRON_SECRET.");
  return db.$transaction(
    async (tx) => {
      const [{ locked }] = await tx.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(${CRON_LOCK}) AS locked`;
      if (!locked) return apiOk({ ok: true, skipped: "another run is in progress" });
      await expireStalePayments();
      const offlineAlerts = await alertOfflineDevices();
      const lateSmsAlerts = await alertLateSmartPayments();
      const summarySent = await dailySummary();
      const reminders = await invoiceReminders();
      const pruned = await housekeeping();
      // Last: slow webhook endpoints can't keep the jobs above from running.
      const webhooks = await runDueDeliveries();
      return apiOk({ ok: true, webhooks, offlineAlerts, lateSmsAlerts, summarySent, reminders, pruned });
    },
    { timeout: 120_000 },
  );
}
