import { randomBytes } from "node:crypto";
import { Prisma, type Payment, type Wallet, type WalletSms } from "~/generated/prisma/client";
import { db } from "./db.server";
import { dhakaDayStart } from "./format";
import { queueEmail, sendPaymentPaidEmails } from "./mail.server";
import { paymentExpiryMinutes } from "./settings.server";
import { notifyApp } from "./webhooks.server";

/**
 * Payments: a request for an amount that a payer settles by sending money to one of the owner's
 * wallets and entering the TrxID. A payment is paid when a money-received SMS with that TrxID
 * (same provider, enough money, received after the payment was made) is found — straight away
 * if the SMS is already in, or the moment it arrives. One SMS can pay only one payment.
 */

/** SMS older than this before the payment was created can't pay it (stops reuse of old TrxIDs). */
const SMS_GRACE_MS = 15 * 60 * 1000;
/** After the payer enters a TrxID, the payment stays open at least this long for the SMS to arrive. */
const WAIT_FOR_SMS_MS = 30 * 60 * 1000;

export const TRX_ID = /^[A-Z0-9]{6,20}$/;
export const normalizeTrxId = (value: string) => value.replace(/[\s-]/g, "").toUpperCase();

const newPublicId = () => randomBytes(12).toString("base64url");

export async function createPayment(input: {
  amountMinor: number;
  description: string;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  expiryMinutes?: number | null;
  createdById?: string | null;
  appId?: string | null;
  linkId?: string | null;
  invoiceId?: string | null;
  locale?: "bn" | "en";
  externalId?: string | null;
  metadata?: Prisma.InputJsonValue | null;
  successUrl?: string | null;
  cancelUrl?: string | null;
}) {
  const minutes = input.expiryMinutes ?? (await paymentExpiryMinutes());
  return db.payment.create({
    data: {
      publicId: newPublicId(),
      amountMinor: input.amountMinor,
      description: input.description,
      customerName: input.customerName || null,
      customerPhone: input.customerPhone || null,
      customerEmail: input.customerEmail || null,
      expiresAt: new Date(Date.now() + minutes * 60 * 1000),
      createdById: input.createdById ?? null,
      appId: input.appId ?? null,
      linkId: input.linkId ?? null,
      invoiceId: input.invoiceId ?? null,
      locale: input.locale ?? "bn",
      externalId: input.externalId ?? null,
      metadata: input.metadata ?? undefined,
      successUrl: input.successUrl ?? null,
      cancelUrl: input.cancelUrl ?? null,
      events: { create: { type: "CREATED", userId: input.createdById ?? null } },
    },
  });
}

/** Mark pending payments past their time as expired. Cheap; called from the pages that list or show payments. */
export async function expireStalePayments() {
  const stale = await db.payment.findMany({ where: { status: "PENDING", expiresAt: { lt: new Date() } }, select: { id: true }, take: 500 });
  if (!stale.length) return;
  const ids = stale.map((p) => p.id);
  await db.$transaction([
    db.payment.updateMany({ where: { id: { in: ids }, status: "PENDING" }, data: { status: "EXPIRED" } }),
    db.paymentEvent.createMany({ data: ids.map((paymentId) => ({ paymentId, type: "EXPIRED" as const })) }),
  ]);
  for (const id of ids) notifyApp(id, "payment.expired");
}

/** Money each wallet received today (Bangladesh time), from its money-received SMS. */
async function receivedToday(walletIds: string[]) {
  if (!walletIds.length) return new Map<string, number>();
  const rows = await db.walletSms.groupBy({
    by: ["walletId"],
    where: { walletId: { in: walletIds }, status: "PARSED", receivedAt: { gte: dhakaDayStart(new Date()) } },
    _sum: { amountMinor: true },
  });
  return new Map(rows.map((r) => [r.walletId!, r._sum.amountMinor ?? 0]));
}

/** Active wallets that can take this amount right now (min/max and what's left of the daily limit). */
export async function walletsFor(amountMinor: number) {
  const wallets = await db.wallet.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  const today = await receivedToday(wallets.filter((w) => w.dailyLimitMinor != null).map((w) => w.id));
  return wallets.filter(
    (w) =>
      (w.minAmountMinor == null || amountMinor >= w.minAmountMinor) &&
      (w.maxAmountMinor == null || amountMinor <= w.maxAmountMinor) &&
      (w.dailyLimitMinor == null || (today.get(w.id) ?? 0) + amountMinor <= w.dailyLimitMinor),
  );
}

type MatchProblem = "used" | "amount_low" | "too_old" | "ignored";

/** Why this SMS can't pay this payment, or null when it can. */
function problemWith(payment: Pick<Payment, "amountMinor" | "createdAt">, sms: WalletSms & { payment: { id: string } | null }): MatchProblem | null {
  if (sms.payment) return "used";
  if (sms.status !== "PARSED" || !sms.amountMinor) return "ignored";
  if (sms.receivedAt.getTime() < payment.createdAt.getTime() - SMS_GRACE_MS) return "too_old";
  if (sms.amountMinor < payment.amountMinor) return "amount_low";
  return null;
}

/**
 * Settle a payment with an SMS. Safe against races: the payment must still be open (pending,
 * or expired while waiting for this SMS when `allowExpired`), and the unique `smsId` stops one
 * SMS from paying twice. Returns false when someone else got there first.
 */
async function settle(paymentId: string, sms: WalletSms, userId: string | null, allowExpired: boolean, note?: string) {
  try {
    const paid = await db.$transaction(async (tx) => {
      const updated = await tx.payment.updateMany({
        where: { id: paymentId, status: { in: allowExpired ? ["PENDING", "EXPIRED"] : ["PENDING"] } },
        data: {
          status: "PAID",
          smsId: sms.id,
          walletId: sms.walletId ?? undefined,
          trxId: sms.trxId,
          payerNumber: sms.payerNumber,
          paidAmountMinor: sms.amountMinor,
          paidAt: new Date(),
          submittedTrxId: null,
        },
      });
      if (!updated.count) return false;
      await tx.paymentEvent.create({ data: { paymentId, type: "PAID", trxId: sms.trxId, userId, note: note ?? null } });
      return true;
    });
    if (paid) await afterPaid(paymentId);
    return paid;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
}

/**
 * Everything that follows a payment becoming paid: its invoice is paid (other open tries for
 * that invoice are cancelled), emails go out and the app hears about it.
 */
async function afterPaid(paymentId: string) {
  const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { invoiceId: true } });
  if (payment?.invoiceId) {
    await db.invoice.updateMany({ where: { id: payment.invoiceId, status: "OPEN" }, data: { status: "PAID", paidAt: new Date() } });
    const others = await db.payment.findMany({ where: { invoiceId: payment.invoiceId, status: "PENDING", id: { not: paymentId } }, select: { id: true } });
    for (const other of others) await cancelPayment(other.id, null);
  }
  queueEmail(() => sendPaymentPaidEmails(paymentId));
  notifyApp(paymentId, "payment.paid");
}

type SubmitResult = { ok: true; state: "paid" | "waiting" } | { ok: false; problem: MatchProblem | "closed" | "wallet" };

/** The payer chose a wallet and entered a TrxID on the checkout page. */
export async function submitTrxId(payment: Payment, wallet: Wallet, rawTrxId: string): Promise<SubmitResult> {
  if (payment.status !== "PENDING" || payment.expiresAt < new Date()) return { ok: false, problem: "closed" };
  const trxId = normalizeTrxId(rawTrxId);
  const sms = await db.walletSms.findUnique({ where: { provider_trxId: { provider: wallet.provider, trxId } }, include: { payment: { select: { id: true } } } });
  if (sms) {
    const problem = problemWith(payment, sms);
    if (problem) return { ok: false, problem };
    if (await settle(payment.id, { ...sms, walletId: sms.walletId ?? wallet.id }, null, false)) return { ok: true, state: "paid" };
    return { ok: false, problem: "used" };
  }
  // No SMS yet: remember the TrxID and keep the payment open long enough for it to arrive.
  await db.payment.update({
    where: { id: payment.id },
    data: {
      submittedTrxId: trxId,
      walletId: wallet.id,
      expiresAt: new Date(Math.max(payment.expiresAt.getTime(), Date.now() + WAIT_FOR_SMS_MS)),
      events: { create: { type: "TRX_SUBMITTED", trxId } },
    },
  });
  return { ok: true, state: "waiting" };
}

/** A new money-received SMS: pay the payment whose payer already entered its TrxID. */
export async function matchIncomingSms(smsId: string) {
  const sms = await db.walletSms.findUnique({ where: { id: smsId }, include: { payment: { select: { id: true } } } });
  if (!sms?.trxId || !sms.provider || sms.status !== "PARSED") return;
  const candidates = await db.payment.findMany({
    where: { submittedTrxId: sms.trxId, status: { in: ["PENDING", "EXPIRED"] }, wallet: { provider: sms.provider } },
    orderBy: { createdAt: "asc" },
  });
  for (const payment of candidates) {
    if (problemWith(payment, sms)) continue;
    if (await settle(payment.id, { ...sms, walletId: sms.walletId ?? payment.walletId }, null, true)) return;
  }
}

/** Staff settle a payment with an SMS the payer didn't (or couldn't) enter correctly. */
export async function matchManually(paymentId: string, smsId: string, userId: string): Promise<MatchProblem | "closed" | null> {
  const [payment, sms] = await Promise.all([
    db.payment.findUnique({ where: { id: paymentId } }),
    db.walletSms.findUnique({ where: { id: smsId }, include: { payment: { select: { id: true } } } }),
  ]);
  if (!payment || (payment.status !== "PENDING" && payment.status !== "EXPIRED")) return "closed";
  if (!sms) return "ignored";
  // Staff may use an SMS from before the payment (e.g. paid early), but never a used or too-small one.
  if (sms.payment) return "used";
  if (sms.status !== "PARSED" || !sms.amountMinor) return "ignored";
  if (sms.amountMinor < payment.amountMinor) return "amount_low";
  return (await settle(payment.id, sms, userId, true)) ? null : "used";
}

/** Admin marks a payment paid without an SMS (e.g. received in cash); the note says why. */
export async function markPaidWithoutSms(paymentId: string, userId: string, note: string) {
  const updated = await db.payment.updateMany({
    where: { id: paymentId, status: { in: ["PENDING", "EXPIRED"] } },
    data: { status: "PAID", paidAt: new Date(), submittedTrxId: null },
  });
  if (!updated.count) return false;
  await db.paymentEvent.create({ data: { paymentId, type: "PAID", userId, note } });
  await afterPaid(paymentId);
  return true;
}

/** Cancel a pending payment (by staff, or by its app through the API when `userId` is null). */
export async function cancelPayment(paymentId: string, userId: string | null) {
  const updated = await db.payment.updateMany({ where: { id: paymentId, status: "PENDING" }, data: { status: "CANCELLED", submittedTrxId: null } });
  if (!updated.count) return false;
  await db.paymentEvent.create({ data: { paymentId, type: "CANCELLED", userId } });
  notifyApp(paymentId, "payment.cancelled");
  return true;
}

