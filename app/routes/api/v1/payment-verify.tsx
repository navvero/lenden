import { z } from "zod";
import type { Route } from "./+types/payment-verify";
import { requireApp } from "~/lib/api-auth.server";
import { apiError, apiOk, methodNotAllowed, readJson } from "~/lib/api.server";
import { serializePayment } from "~/lib/apps.server";
import { db } from "~/lib/db.server";
import { normalizeTrxId, submitPayer, submitTrxId, TRX_ID, walletsFor } from "~/lib/payments.server";
import { bdPhone } from "~/lib/validation";
import { PROVIDER_SLUGS } from "~/lib/wallets";

const PROBLEMS = {
  closed: "The payment is no longer pending.",
  used: "This TrxID has already paid a payment.",
  amount_low: "The money sent with this TrxID is less than the payment.",
  too_old: "This TrxID's SMS is from before the payment was made.",
  ignored: "This TrxID's SMS was set aside and can't pay a payment.",
  wallet: "No wallet can take this payment.",
} as const;

const schema = z.object({
  trxId: z.string().trim().max(30).optional(),
  payerNumber: z.string().trim().max(20).optional(),
  provider: z.enum(PROVIDER_SLUGS),
});

/**
 * POST /api/v1/payments/:id/verify { trxId | payerNumber, provider } — for sites that collect the
 * TrxID, or the number the payer sends from, on their own page. Same rules as the checkout: paid
 * at once if the SMS is in, otherwise waiting (a payment.paid webhook follows when it arrives).
 */
export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return methodNotAllowed();
  const app = await requireApp(request);
  if (app instanceof Response) return app;
  const body = await readJson(request, schema);
  if (!body || (!body.trxId && !body.payerNumber)) return apiError(422, "invalid_request", `Send JSON: { trxId or payerNumber, provider: ${PROVIDER_SLUGS.join(" | ")} }.`);
  const trxId = body.trxId ? normalizeTrxId(body.trxId) : null;
  if (trxId && !TRX_ID.test(trxId)) return apiError(422, "invalid_trx_id", "trxId must be 6-20 letters and digits.");
  const payer = !trxId && body.payerNumber ? bdPhone.safeParse(body.payerNumber) : null;
  if (payer && !payer.success) return apiError(422, "invalid_payer_number", "payerNumber must be a Bangladeshi mobile number (01XXXXXXXXX).");
  const payment = await db.payment.findFirst({ where: { publicId: params.id, appId: app.id } });
  if (!payment) return apiError(404, "not_found", "No such payment for this app.");
  const provider = body.provider.toUpperCase();
  const wallet = (await walletsFor(payment.amountMinor)).find((w) => w.provider === provider && (trxId || w.matchByPayer));
  if (!wallet) return apiError(422, "no_wallet", `No active ${body.provider} wallet can take this amount${trxId ? "" : " by payer number"}.`);
  const result = trxId ? await submitTrxId(payment, wallet, trxId) : await submitPayer(payment, wallet, payer!.data!);
  const fresh = await db.payment.findUniqueOrThrow({ where: { id: payment.id }, include: { wallet: { select: { provider: true, number: true } } } });
  if (!result.ok) return apiError(result.problem === "closed" ? 409 : 422, result.problem, PROBLEMS[result.problem]);
  return apiOk({ result: result.state, payment: serializePayment(fresh, request) });
}

export const loader = methodNotAllowed;
