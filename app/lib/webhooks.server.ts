import { createHmac } from "node:crypto";
import { runAfterResponse } from "~/lib/platform/context.server";
import type { Prisma } from "~/generated/prisma/client";
import { serializePayment } from "./apps.server";
import { siteBranding } from "./branding.server";
import { db } from "./db.server";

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

export function sign(secret: string, timestamp: number, body: string) {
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

/** Try one delivery now. Returns true when the app accepted it. */
async function deliver(deliveryId: string) {
  const d = await db.webhookDelivery.findUnique({ where: { id: deliveryId }, include: { app: true } });
  if (!d || d.status === "DELIVERED") return d?.status === "DELIVERED";
  if (!d.app.webhookUrl) {
    await db.webhookDelivery.update({ where: { id: d.id }, data: { status: "FAILED", lastError: "The app has no webhook URL." } });
    return false;
  }
  const body = JSON.stringify({ id: d.id, event: d.event, createdAt: d.createdAt.toISOString(), data: d.payload });
  const t = Math.floor(Date.now() / 1000);
  let statusCode: number | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(d.app.webhookUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "Lenden-Webhooks/1.0",
        "x-lenden-event": d.event,
        "x-lenden-delivery": d.id,
        "x-lenden-signature": `t=${t},v1=${sign(d.app.webhookSecret, t, body)}`,
      },
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    statusCode = res.status;
    if (!res.ok) error = `HTTP ${res.status}`;
  } catch (e) {
    error = e instanceof Error ? e.message.slice(0, 200) : "Request failed";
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

/** Send again by hand (also revives a FAILED delivery for one more round of tries). */
export async function redeliver(deliveryId: string) {
  await db.webhookDelivery.updateMany({ where: { id: deliveryId, status: { not: "DELIVERED" } }, data: { status: "PENDING", attempts: 0 } });
  await db.webhookDelivery.updateMany({ where: { id: deliveryId, status: "DELIVERED" }, data: { status: "PENDING" } });
  return deliver(deliveryId);
}

/** Retries that are due; called by the cron route. */
export async function runDueDeliveries(limit = 50) {
  const due = await db.webhookDelivery.findMany({ where: { status: "PENDING", nextAttemptAt: { lte: new Date() } }, orderBy: { nextAttemptAt: "asc" }, take: limit, select: { id: true } });
  let delivered = 0;
  for (const { id } of due) if (await deliver(id)) delivered++;
  return { tried: due.length, delivered };
}
