import { createHmac } from "node:crypto";
import { runAfterResponse } from "./background.server";
import type { Prisma } from "~/generated/prisma/client";
import { serializePayment } from "./apps.server";
import { siteBranding } from "./branding.server";
import { db } from "./db.server";
import { isPublicUrl, postToPublicUrl, PrivateAddressError } from "./net.server";

/**
 * Payment events for apps. Every event is stored as a `WebhookDelivery`, tried at once and then
 * retried with backoff (by the cron route) until the app answers 2xx or the tries run out.
 *
 * Request: POST <webhookUrl>, JSON body `{ id, event, createdAt, data: { payment } }`, headers
 *   X-Lenden-Event: payment.paid
 *   X-Lenden-Delivery: <delivery id> (the same on every retry; use it to ignore repeats)
 *   X-Lenden-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with the webhook secret>
 */
type WebhookEvent = "payment.paid" | "payment.expired" | "payment.cancelled" | "payment.refunded" | "ping";

/** Minutes to wait before try 2, 3, … ; after the last one the delivery is FAILED. */
const BACKOFF_MINUTES = [1, 5, 15, 60, 180, 360, 720, 1440];
export const MAX_ATTEMPTS = BACKOFF_MINUTES.length + 1;
const TIMEOUT_MS = 10_000;
/** A delivery being sent is held this long, so a second sender (cron, another instance) skips it. */
const CLAIM_MS = TIMEOUT_MS + 30_000;
/** Retries the cron route sends at once, and how long it keeps starting new ones. */
const CONCURRENCY = 5;
const RUN_BUDGET_MS = 25_000;

function sign(secret: string, timestamp: number, body: string) {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** Tell the payment's app (if any) what happened, without holding up the current request. */
export function notifyApp(paymentId: string, event: Exclude<WebhookEvent, "ping">) {
  runAfterResponse(paymentEvent(paymentId, event).catch((error) => console.error("Webhook failed:", error)));
}

/** Store a payment event for the payment's app (if it has a webhook URL) and try it now. */
async function paymentEvent(paymentId: string, event: Exclude<WebhookEvent, "ping">) {
  const payment = await db.payment.findUnique({ where: { id: paymentId }, include: { app: true, wallet: { select: { provider: true, number: true } } } });
  if (!payment?.app?.webhookUrl || !payment.app.isActive) return;
  const delivery = await db.webhookDelivery.create({
    data: { appId: payment.app.id, paymentId, event, payload: { payment: serializePayment(payment) } as Prisma.InputJsonObject },
  });
  await deliver(delivery.id);
}

/** A test event so the owner can check the app's endpoint and signature code. */
export async function sendPing(appId: string) {
  const delivery = await db.webhookDelivery.create({ data: { appId, event: "ping", payload: { message: `Hello from ${(await siteBranding("en")).name}` } } });
  await deliver(delivery.id);
  return db.webhookDelivery.findUniqueOrThrow({ where: { id: delivery.id } });
}

/**
 * What went wrong with the last try, stored in `lastError` and shown (translated) in the admin:
 * "http" means the app answered with a non-2xx status (`lastStatusCode`).
 */
type DeliveryError = "no_url" | "app_off" | "private_url" | "http" | "timeout" | "network";

/** Mark a delivery as failed for good, without trying it. */
function fail(deliveryId: string, lastError: DeliveryError) {
  return db.webhookDelivery.update({ where: { id: deliveryId }, data: { status: "FAILED", lastError } });
}

/**
 * Try one delivery now. Returns true when the app accepted it. The row is claimed first (its next
 * try moved past the request timeout), so a delivery is never sent twice at once: the cron route,
 * the request that created it and another instance may all reach it at the same moment.
 */
async function deliver(deliveryId: string) {
  const now = new Date();
  const claimed = await db.webhookDelivery.updateMany({
    where: { id: deliveryId, status: "PENDING", nextAttemptAt: { lte: now } },
    data: { nextAttemptAt: new Date(now.getTime() + CLAIM_MS) },
  });
  if (!claimed.count) return false;
  const d = await db.webhookDelivery.findUniqueOrThrow({ where: { id: deliveryId }, include: { app: true } });
  if (!d.app.webhookUrl) {
    await fail(d.id, "no_url");
    return false;
  }
  if (!d.app.isActive) {
    await fail(d.id, "app_off");
    return false;
  }
  if (!(await isPublicUrl(d.app.webhookUrl))) {
    await fail(d.id, "private_url");
    return false;
  }
  const body = JSON.stringify({ id: d.id, event: d.event, createdAt: d.createdAt.toISOString(), data: d.payload });
  const t = Math.floor(Date.now() / 1000);
  let statusCode: number | null = null;
  let error: DeliveryError | null = null;
  try {
    statusCode = await postToPublicUrl(d.app.webhookUrl, {
      headers: {
        "content-type": "application/json",
        "user-agent": "Lenden-Webhooks/1.0",
        "x-lenden-event": d.event,
        "x-lenden-delivery": d.id,
        "x-lenden-signature": `t=${t},v1=${sign(d.app.webhookSecret, t, body)}`,
      },
      body,
      timeoutMs: TIMEOUT_MS,
    });
    // Only a 2xx answer counts; a redirect is not followed.
    if (statusCode < 200 || statusCode > 299) error = "http";
  } catch (e) {
    error = e instanceof PrivateAddressError ? "private_url" : e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? "timeout" : "network";
    console.error(`Webhook ${d.id} to app ${d.appId} failed:`, e);
  }
  const attempts = d.attempts + 1;
  const ok = !error;
  await db.webhookDelivery.update({
    where: { id: d.id },
    data: {
      attempts,
      lastStatusCode: statusCode,
      lastError: error,
      status: ok ? "DELIVERED" : attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
      deliveredAt: ok ? new Date() : null,
      nextAttemptAt: new Date(Date.now() + (BACKOFF_MINUTES[attempts - 1] ?? 0) * 60_000),
    },
  });
  return ok;
}

/** Send again by hand: a fresh round of tries, whatever happened before. */
export async function redeliver(deliveryId: string) {
  // Not while a send of it is under way (claimed: pending with its next try pushed ahead), or a
  // double click, or the cron, would send the same delivery twice.
  const now = new Date();
  const reset = await db.webhookDelivery.updateMany({
    where: { id: deliveryId, OR: [{ status: { not: "PENDING" } }, { nextAttemptAt: { lte: now } }] },
    data: { status: "PENDING", attempts: 0, nextAttemptAt: now },
  });
  if (!reset.count) return false;
  return deliver(deliveryId);
}

/**
 * Retries that are due; called by the cron route. A few at a time, and no new ones after
 * RUN_BUDGET_MS, so endpoints that hang can't keep the run going past a function's time limit.
 */
export async function runDueDeliveries(limit = 50) {
  const started = Date.now();
  const due = await db.webhookDelivery.findMany({ where: { status: "PENDING", nextAttemptAt: { lte: new Date() } }, orderBy: { nextAttemptAt: "asc" }, take: limit, select: { id: true } });
  let tried = 0;
  let delivered = 0;
  for (let i = 0; i < due.length && Date.now() - started < RUN_BUDGET_MS; i += CONCURRENCY) {
    const batch = due.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(batch.map(({ id }) => deliver(id)));
    tried += batch.length;
    delivered += results.filter((r) => r.status === "fulfilled" && r.value).length;
  }
  return { tried, delivered };
}
