import { z } from "zod";
import type { Route } from "./+types/payments";
import { requireApp } from "~/lib/api-auth.server";
import { apiError, apiOk, readJsonBody } from "~/lib/api.server";
import { returnUrlAllowed, serializePayment } from "~/lib/apps.server";
import { db } from "~/lib/db.server";
import { closeOpenTries, createPayment, expireStalePayments, MAX_PAYMENT_MINOR } from "~/lib/payments.server";
import { bdPhone, httpUrl } from "~/lib/validation";

/** At most 2 decimals, also for JSON numbers (12.345 must be refused, not rounded to 12.35). */
const twoDecimals = (v: number) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
const money = z
  .union([z.number().refine(twoDecimals), z.string().trim().regex(/^\d+(\.\d{1,2})?$/)], { error: "must be a number of Taka with up to 2 decimals" })
  .transform((v) => Math.round(Number(v) * 100))
  .pipe(z.number().int({ error: "must have up to 2 decimals" }).min(100, { error: "must be at least 1" }).max(MAX_PAYMENT_MINOR, { error: "must be at most 1000000" }));

const schema = z.object({
  /** Taka, e.g. 1250 or "1250.50". */
  amount: money,
  description: z.string().trim().max(200).default(""),
  externalId: z.string().trim().min(1).max(100).optional(),
  customer: z
    .object({
      name: z.string().trim().max(80).optional(),
      phone: bdPhone.optional(),
      email: z.email().max(120).optional(),
    })
    .optional(),
  metadata: z.record(z.string(), z.unknown()).refine((v) => JSON.stringify(v).length <= 4096, "metadata is larger than 4 KB").optional(),
  successUrl: httpUrl().max(500).optional(),
  cancelUrl: httpUrl().max(500).optional(),
  expiresInMinutes: z.number().int().min(5).max(10080).optional(),
});

const withWallet = { wallet: { select: { provider: true, number: true } } } as const;

/**
 * POST /api/v1/payments — create a payment and get its checkout URL.
 * With `externalId`, an open or paid payment for it is returned instead of a new one.
 */
export async function action({ request }: Route.ActionArgs) {
  if (request.method !== "POST") return apiError(405, "method_not_allowed", "Use POST to create, GET to look up.");
  const app = await requireApp(request);
  if (app instanceof Response) return app;
  const raw = await readJsonBody(request);
  if (raw === null) return apiError(413, "body_too_large", "The request body is larger than 256 KB.");
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return apiError(422, "invalid_request", `${issue?.path.join(".") || "body"}: ${issue?.message ?? "invalid"}`);
  }
  const v = parsed.data;
  const appId = app.id;
  const successUrl = v.successUrl ?? app.successUrl;
  const cancelUrl = v.cancelUrl ?? app.cancelUrl;
  for (const url of [successUrl, cancelUrl]) {
    if (url && !returnUrlAllowed(app, url)) return apiError(422, "url_not_allowed", `${url} is not on this app's allowed domains.`);
  }
  if (!v.externalId) return created(await newPayment(), request);
  const externalId = v.externalId;
  await expireStalePayments();
  // One request per app + externalId at a time, so a retry or double submit can't make two payments.
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${app.id}:${externalId}`}))`;
      const existing = await tx.payment.findFirst({
        where: { appId: app.id, externalId, status: { in: ["PENDING", "REVIEW", "PAID"] } },
        orderBy: { createdAt: "desc" },
        include: withWallet,
      });
      if (!existing) {
        // A retry replaces an expired try: that one must stop taking a late SMS, or one order could be paid twice.
        await closeOpenTries({ appId: app.id, externalId });
        return created(await newPayment(), request);
      }
      if (existing.amountMinor !== v.amount) return apiError(409, "external_id_conflict", "An open or paid payment with this externalId has a different amount.");
      return apiOk({ payment: serializePayment(existing, request), existing: true });
    },
    { timeout: 15_000 },
  );

  function newPayment() {
    return createPayment({
      amountMinor: v.amount,
      description: v.description,
      customerName: v.customer?.name,
      customerPhone: v.customer?.phone,
      customerEmail: v.customer?.email?.toLowerCase(),
      expiryMinutes: v.expiresInMinutes,
      appId,
      externalId: v.externalId,
      metadata: (v.metadata as Record<string, never>) ?? null,
      successUrl,
      cancelUrl,
    });
  }
}

function created(payment: Awaited<ReturnType<typeof createPayment>>, request: Request) {
  return apiOk({ payment: serializePayment({ ...payment, wallet: null }, request), existing: false }, 201);
}

/** GET /api/v1/payments?externalId=… — the latest payment of this app with that externalId. */
export async function loader({ request, url }: Route.LoaderArgs) {
  const app = await requireApp(request);
  if (app instanceof Response) return app;
  const externalId = url.searchParams.get("externalId");
  if (!externalId) return apiError(400, "missing_external_id", "Look up by ?externalId=…, or GET /api/v1/payments/<id>.");
  await expireStalePayments();
  const payment = await db.payment.findFirst({ where: { appId: app.id, externalId }, orderBy: { createdAt: "desc" }, include: withWallet });
  if (!payment) return apiError(404, "not_found", "No payment with this externalId.");
  return apiOk({ payment: serializePayment(payment, request) });
}
