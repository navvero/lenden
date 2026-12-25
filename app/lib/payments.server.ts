import { randomBytes } from "node:crypto";
import { Prisma, type PayMethod, type Payment, type Wallet, type WalletSms } from "~/generated/prisma/client";
import type { PaymentStatus } from "~/generated/prisma/enums";
import { customerFor } from "./customers.server";
import { db } from "./db.server";
import { alertOwner } from "./notify.server";
import { queueEmail, sendPaymentPaidEmails, sendRefundEmail, sendSmartPaymentEmail } from "./mail.server";
import { paymentExpiryMinutes, systemTimeZone } from "./settings.server";
import { dayStart } from "./timezone";
import { asciiDigits } from "./phone";
import { senderListHas, shownTrxId } from "./sms-parser";
import { dueMinor, feeFor } from "./wallets";
import { notifyApp } from "./webhooks.server";

/**
 * Payments: a request for an amount that a payer settles by sending money to one of the owner's
 * wallets and entering the TrxID. A payment is paid when a money-received SMS with that TrxID
 * (same provider, enough money, received after the payment was made) is found — straight away
 * if the SMS is already in, or the moment it arrives. One SMS can pay only one payment.
 *
 * Wallets can verify more on top (see the Wallet model):
 * - Payer number (on by default): the payer says which number they send from, and an SMS from
 *   that number with enough money pays the payment, no TrxID needed.
 * - Exact amount: the payer is asked for a unique amount (`payableMinor`), so the SMS alone finds
 *   the payment and the TrxID is optional.
 * - Smart verification: a TrxID whose SMS isn't in yet pays the payment at once (`awaitingSms`),
 *   within the wallet's amount and count limits; the SMS confirms it when it arrives.
 * - Balance check (in sms.server.ts): an SMS whose balance doesn't add up is held and pays nothing
 *   until staff approve it.
 */

/** SMS older than this before the payment was created can't pay it (stops reuse of old TrxIDs). */
const SMS_GRACE_MS = 15 * 60 * 1000;
/** After the payer enters a TrxID, the payment stays open at least this long for the SMS to arrive. */
export const WAIT_FOR_SMS_MS = 30 * 60 * 1000;
/** A smart-paid payment whose SMS hasn't come after this long is reported to the owner. */
const SMART_SMS_LATE_MS = 30 * 60 * 1000;
/** An exact amount is the price itself or up to 99 poisha more. */
const EXACT_MAX_EXTRA = 99;

/** The most one payment can ask for or record: ৳1,000,000 (the amount columns are 32-bit integers). */
export const MAX_PAYMENT_MINOR = 100_000_000;

export const TRX_ID = /^[A-Z0-9]{6,20}$/;
export const normalizeTrxId = (value: string) => asciiDigits(value).replace(/[\s-]/g, "").toUpperCase();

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
  /** Answers to a payment link's questions. */
  answers?: { label: string; value: string }[] | null;
  invoiceId?: string | null;
  locale?: "bn" | "en";
  externalId?: string | null;
  metadata?: Prisma.InputJsonValue | null;
  successUrl?: string | null;
  cancelUrl?: string | null;
}) {
  const minutes = input.expiryMinutes ?? (await paymentExpiryMinutes());
  const customerId = await customerFor({ name: input.customerName, phone: input.customerPhone, email: input.customerEmail });
  return db.payment.create({
    data: {
      customerId,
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
      answers: input.answers ?? undefined,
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

/**
 * Mark pending payments past their time as expired. Cheap; called from the pages that list or show
 * payments and from the cron route. One conditional UPDATE … RETURNING, so only the payments this
 * call actually expired get an event and a webhook, even when several calls (or a payment being
 * paid) race it.
 */
export async function expireStalePayments() {
  const expired = await db.$queryRaw<{ id: string }[]>`
    UPDATE "Payment" SET "status" = 'EXPIRED', "updatedAt" = now() AT TIME ZONE 'UTC'
    WHERE "id" IN (SELECT "id" FROM "Payment" WHERE "status" = 'PENDING' AND "expiresAt" < now() AT TIME ZONE 'UTC' LIMIT 500)
      AND "status" = 'PENDING'
    RETURNING "id"`;
  if (!expired.length) return;
  await db.paymentEvent.createMany({ data: expired.map(({ id: paymentId }) => ({ paymentId, type: "EXPIRED" as const })) });
  for (const { id } of expired) notifyApp(id, "payment.expired");
}

/** Money each wallet received today (system timezone), from its money-received SMS. */
export async function receivedToday(walletIds: string[]) {
  if (!walletIds.length) return new Map<string, number>();
  const rows = await db.walletSms.groupBy({
    by: ["walletId"],
    where: { walletId: { in: walletIds }, status: "PARSED", receivedAt: { gte: dayStart(new Date(), await systemTimeZone()) } },
    _sum: { amountMinor: true },
  });
  return new Map(rows.map((r) => [r.walletId!, r._sum.amountMinor ?? 0]));
}

/**
 * Active wallets that can take this amount: min/max, and what's left of the daily limit. The
 * daily limit only decides which wallets the payer is offered (`dailyLimit: true`); once the payer
 * has chosen one and sent money, their own SMS counts towards today's total, so checking it
 * again would refuse the very payment it belongs to.
 */
export async function walletsFor(amountMinor: number, { dailyLimit = true } = {}) {
  const wallets = await db.wallet.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  const today = dailyLimit ? await receivedToday(wallets.filter((w) => w.dailyLimitMinor != null).map((w) => w.id)) : new Map<string, number>();
  return wallets.filter(
    (w) =>
      (w.minAmountMinor == null || amountMinor >= w.minAmountMinor) &&
      (w.maxAmountMinor == null || amountMinor <= w.maxAmountMinor) &&
      (!dailyLimit || w.dailyLimitMinor == null || (today.get(w.id) ?? 0) + amountMinor <= w.dailyLimitMinor),
  );
}

type MatchProblem = "used" | "amount_low" | "too_old" | "ignored" | "held";

/**
 * An SMS from a phone that couldn't be tied to a wallet (several wallets of its provider) skipped
 * the balance check, so it can't pay a payment on a wallet that requires one: it is treated like
 * a held SMS. Staff-typed SMS are trusted.
 */
const uncheckedFor = (sms: Pick<WalletSms, "walletId" | "addedById">, wallet: Pick<Wallet, "balanceCheck"> | null) =>
  !sms.walletId && !sms.addedById && Boolean(wallet?.balanceCheck);

/** Why this SMS can't pay this payment, or null when it can. */
function problemWith(payment: Pick<Payment, "amountMinor" | "feeMinor" | "createdAt">, sms: WalletSms & { payment: { id: string } | null }): MatchProblem | null {
  if (sms.payment) return "used";
  if (sms.status !== "PARSED" || !sms.amountMinor) return "ignored";
  if (sms.needsReview) return "held";
  if (sms.receivedAt.getTime() < payment.createdAt.getTime() - SMS_GRACE_MS) return "too_old";
  if (sms.amountMinor < dueMinor(payment)) return "amount_low";
  return null;
}

/**
 * Settle a payment with an SMS. Safe against races: the payment must still be open (pending,
 * or expired while waiting for this SMS when `allowExpired`), and the unique `smsId` stops one
 * SMS from paying twice. Returns false when someone else got there first.
 */
async function settle(paymentId: string, sms: WalletSms, userId: string | null, allowExpired: boolean, note?: string, allowReview = false) {
  const statuses: PaymentStatus[] = [...(allowExpired ? (["PENDING", "EXPIRED"] as const) : (["PENDING"] as const)), ...(allowReview ? (["REVIEW"] as const) : [])];
  try {
    const paid = await db.$transaction(async (tx) => {
      const updated = await tx.payment.updateMany({
        where: { id: paymentId, status: { in: statuses } },
        data: {
          status: "PAID",
          smsId: sms.id,
          walletId: sms.walletId ?? undefined,
          // Paid by a wallet's own SMS: a QR the payer looked at earlier isn't how it was paid.
          methodId: sms.methodId ? undefined : sms.walletId ? null : undefined,
          trxId: shownTrxId(sms.trxId),
          payerNumber: sms.payerNumber,
          paidAmountMinor: sms.amountMinor,
          paidAt: new Date(),
          submittedTrxId: null,
          submittedPayer: null,
          awaitingSms: false,
        },
      });
      if (!updated.count) return false;
      await tx.paymentEvent.create({ data: { paymentId, type: "PAID", trxId: shownTrxId(sms.trxId), userId, note: note ?? null } });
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
export async function afterPaid(paymentId: string) {
  const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { invoiceId: true, linkId: true, link: { select: { singleUse: true } } } });
  if (payment?.invoiceId) {
    await db.invoice.updateMany({ where: { id: payment.invoiceId, status: "OPEN" }, data: { status: "PAID", paidAt: new Date() } });
    await closeOpenTries({ invoiceId: payment.invoiceId, id: { not: paymentId } });
  }
  // A single-use link is used up: the payer's other tabs or other payers can't pay it again.
  if (payment?.linkId && payment.link?.singleUse) await closeOpenTries({ linkId: payment.linkId, id: { not: paymentId } });
  queueEmail(() => sendPaymentPaidEmails(paymentId));
  alertOwner("paid", paymentId);
  notifyApp(paymentId, "payment.paid");
}

type SubmitResult = { ok: true; state: "paid" | "waiting" } | { ok: false; problem: Exclude<MatchProblem, "held"> | "closed" };

/** Hold a per-wallet lock for the rest of the transaction (serialises exact amounts and smart payments). */
const lockWallet = (tx: Prisma.TransactionClient, walletId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${walletId}))`;

/** The payer chose a wallet and entered a TrxID on the checkout page. */
export async function submitTrxId(open: Payment, wallet: Wallet, rawTrxId: string): Promise<SubmitResult> {
  if (open.status !== "PENDING" || open.expiresAt < new Date()) return { ok: false, problem: "closed" };
  const payment = await withFee(open, wallet);
  const trxId = normalizeTrxId(rawTrxId);
  const sms = await db.walletSms.findUnique({ where: { provider_trxId: { provider: wallet.provider, trxId } }, include: { payment: { select: { id: true } } } });
  if (sms) {
    const problem = problemWith(payment, sms);
    // A held SMS waits for staff to approve it, like one that hasn't arrived.
    if (problem === "held" || (!problem && uncheckedFor(sms, wallet))) return waitForSms(payment, wallet, trxId);
    if (problem) return { ok: false, problem };
    if (await settle(payment.id, { ...sms, walletId: sms.walletId ?? wallet.id }, null, false)) return { ok: true, state: "paid" };
    return { ok: false, problem: "used" };
  }
  if (wallet.smartVerify) {
    const smart = await smartPay(payment, wallet, trxId);
    if (smart === "paid") {
      await matchArrived(wallet, trxId);
      return { ok: true, state: "paid" };
    }
    if (smart === "used") return { ok: false, problem: "used" };
  }
  return waitForSms(payment, wallet, trxId);
}

/** The payment with the fee of the wallet or method the payer chose stored on it. */
export async function withFee(payment: Payment, source: { feeFixedMinor: number; feeBasisPoints: number }) {
  const feeMinor = feeFor(source, payment.amountMinor);
  if (payment.feeMinor === feeMinor) return payment;
  // Never on a payment that was paid meanwhile: its fee is part of what was paid.
  await db.payment.updateMany({ where: { id: payment.id, status: "PENDING" }, data: { feeMinor } });
  return { ...payment, feeMinor };
}

/** The SMS may have arrived between looking for it and storing what the payer gave: it saw nothing to pay then, so match it now. */
async function matchArrived(wallet: Wallet, trxId: string) {
  const sms = await db.walletSms.findUnique({ where: { provider_trxId: { provider: wallet.provider, trxId } }, select: { id: true } });
  if (sms) await matchIncomingSms(sms.id);
}

/**
 * The payer leaves the option that showed them an exact amount: it is no longer theirs to pay, but
 * nobody else gets it for `WAIT_FOR_SMS_MS` either, as they may already have sent it.
 */
export function releaseAmount(payment: Pick<Payment, "payableMinor">) {
  return payment.payableMinor == null ? { payableMinor: null } : { payableMinor: null, priorPayableMinor: payment.payableMinor, priorPayableUntil: new Date(Date.now() + WAIT_FOR_SMS_MS) };
}

/** Is the payment's current wallet (if any) of the same provider as `wallet`? */
async function sameProvider(walletId: string | null, wallet: Wallet) {
  if (!walletId || walletId === wallet.id) return true;
  const current = await db.wallet.findUnique({ where: { id: walletId }, select: { provider: true } });
  return current?.provider === wallet.provider;
}

/** No usable SMS yet: remember the TrxID and keep the payment open long enough for it to arrive. */
async function waitForSms(payment: Payment, wallet: Wallet, trxId: string): Promise<SubmitResult> {
  const updated = await db.payment.updateMany({
    where: { id: payment.id, status: "PENDING" },
    data: {
      submittedTrxId: trxId,
      // A number given on another wallet isn't how this money comes.
      submittedPayer: payment.walletId === wallet.id ? undefined : null,
      walletId: wallet.id,
      // An exact amount reserved on another wallet doesn't belong to this one; one shown in a dynamic
      // QR stays (with its method), as the payer may already have sent it.
      ...(payment.walletId === wallet.id || payment.methodId ? {} : releaseAmount(payment)),
      expiresAt: new Date(Math.max(payment.expiresAt.getTime(), Date.now() + WAIT_FOR_SMS_MS)),
    },
  });
  if (updated.count) {
    await db.paymentEvent.create({ data: { paymentId: payment.id, type: "TRX_SUBMITTED", trxId } });
    await matchArrived(wallet, trxId);
  }
  const { status } = await db.payment.findUniqueOrThrow({ where: { id: payment.id }, select: { status: true } });
  if (status === "PAID") return { ok: true, state: "paid" };
  return updated.count ? { ok: true, state: "waiting" } : { ok: false, problem: "closed" };
}

/**
 * The payer gave the number they send money from (payer-number wallets). Money already in from
 * that number pays the payment at once; otherwise it waits and `matchIncomingSms` pays it when the
 * SMS comes. Smart verification never applies here: without a TrxID there is nothing to confirm.
 */
export async function submitPayer(open: Payment, wallet: Wallet, payerNumber: string): Promise<SubmitResult> {
  if (open.status !== "PENDING" || open.expiresAt < new Date()) return { ok: false, problem: "closed" };
  const payment = await withFee(open, wallet);
  const updated = await db.payment.updateMany({
    where: { id: payment.id, status: "PENDING" },
    data: {
      submittedPayer: payerNumber,
      // A TrxID given on a wallet of another provider can't match this one's SMS (TrxIDs match per provider).
      submittedTrxId: (await sameProvider(payment.walletId, wallet)) ? undefined : null,
      walletId: wallet.id,
      ...(payment.walletId === wallet.id || payment.methodId ? {} : releaseAmount(payment)),
      expiresAt: new Date(Math.max(payment.expiresAt.getTime(), Date.now() + WAIT_FOR_SMS_MS)),
    },
  });
  if (!updated.count) return { ok: false, problem: "closed" };
  await db.paymentEvent.create({ data: { paymentId: payment.id, type: "PAYER_SUBMITTED", note: payerNumber } });
  // Money that came in from this number before the payer told us.
  const unused = await db.walletSms.findMany({
    where: {
      provider: wallet.provider,
      payerNumber,
      status: "PARSED",
      needsReview: false,
      payment: null,
      amountMinor: { gte: dueMinor(payment) },
      receivedAt: { gte: new Date(payment.createdAt.getTime() - SMS_GRACE_MS) },
      OR: wallet.balanceCheck ? [{ walletId: wallet.id }, { walletId: null, addedById: { not: null } }] : [{ walletId: wallet.id }, { walletId: null }],
    },
    orderBy: { receivedAt: "asc" },
    include: { payment: { select: { id: true } } },
  });
  for (const sms of unused) {
    const chosen = await payerPaymentFor({ ...sms, walletId: sms.walletId ?? wallet.id });
    if (chosen?.id !== payment.id) continue;
    if (await settle(payment.id, { ...sms, walletId: sms.walletId ?? wallet.id }, null, false)) return { ok: true, state: "paid" };
  }
  return { ok: true, state: "waiting" };
}

/**
 * The open payment an SMS pays by its sender's number: among this wallet's payments waiting on
 * that number, the oldest asking exactly this amount, else the only one it is enough for. Two or
 * more that could take it is ambiguous: none is chosen (the payer's TrxID or staff settle it).
 */
async function payerPaymentFor(sms: WalletSms & { payment: { id: string } | null }) {
  if (!sms.payerNumber || !sms.walletId || !sms.amountMinor) return null;
  const waiting = await db.payment.findMany({
    where: {
      walletId: sms.walletId,
      submittedPayer: sms.payerNumber,
      wallet: { matchByPayer: true },
      OR: [{ status: "PENDING" }, { status: "EXPIRED", expiresAt: { gt: new Date(sms.receivedAt.getTime() - WAIT_FOR_SMS_MS) } }],
    },
    orderBy: { createdAt: "asc" },
  });
  const fits = waiting.filter((p) => !problemWith(p, sms));
  return fits.find((p) => dueMinor(p) === sms.amountMinor) ?? (fits.length === 1 ? fits[0] : null);
}

/**
 * Smart verification: pay now and let the SMS confirm later, if the payment is within the
 * wallet's amount limit, fewer than `smartMaxOpen` smart payments are still waiting for their SMS
 * and no paid payment already used this TrxID. "skip" leaves the payment to wait normally.
 */
async function smartPay(payment: Payment, wallet: Wallet, trxId: string): Promise<"paid" | "used" | "skip"> {
  if (wallet.smartMaxMinor != null && dueMinor(payment) > wallet.smartMaxMinor) return "skip";
  const outcome = await db.$transaction(async (tx) => {
    await lockWallet(tx, wallet.id);
    // Also one TrxID at a time across wallets: two smart wallets of a provider can't both take it.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`trx:${wallet.provider}:${trxId}`}))`;
    // A TrxID that already paid, was refunded or was reversed (its money never came) can't pay again.
    const reused = await tx.payment.count({ where: { trxId, status: { in: ["PAID", "REFUNDED", "CANCELLED"] }, wallet: { provider: wallet.provider } } });
    if (reused) return "used" as const;
    if ((await tx.payment.count({ where: { walletId: wallet.id, awaitingSms: true, status: "PAID" } })) >= wallet.smartMaxOpen) return "skip" as const;
    const updated = await tx.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: {
        status: "PAID",
        awaitingSms: true,
        walletId: wallet.id,
        trxId,
        // An exact amount counts only when it was reserved on this wallet.
        paidAmountMinor: payment.walletId === wallet.id && wallet.exactAmount && payment.payableMinor != null ? payment.payableMinor : dueMinor(payment),
        payableMinor: payment.walletId === wallet.id ? undefined : null,
        methodId: null,
        paidAt: new Date(),
        submittedTrxId: null,
        submittedPayer: null,
      },
    });
    if (!updated.count) return "skip" as const;
    await tx.paymentEvent.create({ data: { paymentId: payment.id, type: "PAID", trxId, note: "smart" } });
    return "paid" as const;
  });
  if (outcome === "paid") await afterPaid(payment.id);
  return outcome;
}

/**
 * The unique amount this payment should send to an exact-amount wallet: the price and fee, or a few
 * poisha more while other payers hold that (see `reserveUniqueAmount`). Kept while the payer stays
 * on the same wallet; null when every amount is taken (the payer then enters the TrxID as usual).
 */
export async function reserveExactAmount(open: Payment, wallet: Wallet) {
  if (open.status !== "PENDING") return null;
  const feeMinor = feeFor(wallet, open.amountMinor);
  if (open.walletId === wallet.id && !open.methodId && open.payableMinor != null && open.feeMinor === feeMinor) return open.payableMinor;
  return reserveUniqueAmount(open, open.amountMinor + feeMinor, { walletId: wallet.id, methodId: null, feeMinor });
}

/**
 * Dynamic Bangla QR: the payment's unique amount for this method's QR (amount + fee + the fewest
 * poisha free), so the account's SMS for exactly that amount finds it. Null when none is free.
 */
export async function reserveQrAmount(open: Payment, method: PayMethod) {
  if (open.status !== "PENDING") return null;
  const feeMinor = feeFor(method, open.amountMinor);
  if (open.methodId === method.id && open.payableMinor != null && open.feeMinor === feeMinor) return open.payableMinor;
  return reserveUniqueAmount(open, open.amountMinor + feeMinor, { walletId: null, methodId: method.id, feeMinor });
}

/**
 * Hold `base` itself, else `base` + the fewest poisha (up to ৳0.99), that no other payment holds
 * or owes, on any wallet or QR method: a bank or wallet SMS then matches one payment only, even
 * when a QR's money lands in a wallet Lenden also watches. A paid or cancelled payment's amount is
 * free again at once; an expired one, or one staff marked paid before its SMS came, keeps it for
 * `WAIT_FOR_SMS_MS`, as that SMS may still come.
 * One lock for all reservations.
 */
async function reserveUniqueAmount(open: Payment, base: number, target: { walletId: string | null; methodId: string | null; feeMinor: number }) {
  // A payer who already chose a wallet or typed a TrxID or number keeps that wallet while looking at a QR.
  const data = { ...target, walletId: target.methodId && (open.submittedTrxId || open.submittedPayer) ? open.walletId : target.walletId };
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('lenden:unique-amounts'))`;
    const now = new Date();
    const inRange = (amount: number | null): amount is number => amount != null && amount >= base && amount <= base + EXACT_MAX_EXTRA;
    const hold = async (amount: number) => {
      // Moving to another amount (another fee): the one shown before stays held for a while, as it may have been sent.
      const moving = open.payableMinor != null && open.payableMinor !== amount;
      const updated = await tx.payment.updateMany({
        where: { id: open.id, status: "PENDING" },
        data: { ...data, payableMinor: amount, ...(moving ? { priorPayableMinor: open.payableMinor, priorPayableUntil: new Date(now.getTime() + WAIT_FOR_SMS_MS) } : {}) },
      });
      return updated.count ? amount : null;
    };
    // Switching between wallets and QRs keeps the amount already shown (or, back on the first one's
    // fee, the one shown before): the payer may have sent it.
    if (inRange(open.payableMinor)) return hold(open.payableMinor);
    if (inRange(open.priorPayableMinor) && open.priorPayableUntil && open.priorPayableUntil > now) return hold(open.priorPayableMinor);
    const lateSince = new Date(now.getTime() - WAIT_FOR_SMS_MS);
    // Taken: amounts other payments hold (open, in review, or expired so recently that their money
    // may still come), and amounts owed by payers who chose a wallet and pay it the usual way (TrxID
    // or number): an SMS for either must never look like this payment's. Payers who haven't chosen
    // yet don't count. A finished payment's amount is free again at once.
    const [held, prior, owed] = await Promise.all([
      tx.payment.findMany({
        where: {
          id: { not: open.id },
          payableMinor: { gte: base, lte: base + EXACT_MAX_EXTRA },
          OR: [{ status: { in: ["PENDING", "REVIEW"] } }, { status: "EXPIRED", expiresAt: { gt: lateSince } }],
        },
        select: { payableMinor: true },
      }),
      // Amounts other payers were shown before switching to another fee, or before staff marked them
      // paid without their SMS, still within their wait.
      tx.payment.findMany({
        where: { id: { not: open.id }, priorPayableMinor: { gte: base, lte: base + EXACT_MAX_EXTRA }, priorPayableUntil: { gt: now }, OR: [{ status: { in: ["PENDING", "REVIEW", "EXPIRED"] } }, { status: "PAID", smsId: null }] },
        select: { priorPayableMinor: true },
      }),
      tx.$queryRaw<{ due: number }[]>`
        SELECT ("amountMinor" + "feeMinor")::int AS due FROM "Payment"
        WHERE id <> ${open.id} AND "payableMinor" IS NULL AND "methodId" IS NULL AND "walletId" IS NOT NULL
          AND "amountMinor" + "feeMinor" BETWEEN ${base} AND ${base + EXACT_MAX_EXTRA}
          AND (status = 'PENDING' OR (status = 'EXPIRED' AND "expiresAt" > (now() AT TIME ZONE 'UTC') - ${WAIT_FOR_SMS_MS} * interval '1 millisecond'
            AND ("submittedTrxId" IS NOT NULL OR "submittedPayer" IS NOT NULL)))`,
    ]);
    const used = new Set([...held.map((p) => p.payableMinor), ...prior.map((p) => p.priorPayableMinor), ...owed.map((p) => p.due)]);
    // The price itself first (৳50.00), then ৳50.01, ৳50.02 … while those are taken.
    for (let extra = 0; extra <= EXACT_MAX_EXTRA; extra++) if (!used.has(base + extra)) return hold(base + extra);
    return null;
  });
}

/**
 * A new money-received SMS: confirm the smart-paid payment with its TrxID, else pay the payment
 * whose payer entered that TrxID, else the one waiting on the SMS's sender number (payer-number
 * wallets), else (exact-amount wallets) the open payment asking for exactly this amount.
 */
export async function matchIncomingSms(smsId: string) {
  const sms = await db.walletSms.findUnique({ where: { id: smsId }, include: { payment: { select: { id: true } }, wallet: true } });
  if (!sms || sms.status !== "PARSED" || sms.needsReview || sms.payment) return;
  if (sms.trxId && sms.provider && (await matchWalletPayment({ ...sms, trxId: sms.trxId, provider: sms.provider }))) return;
  if (sms.methodId && sms.amountMinor) await matchQrPayment(sms);
}

type MatchableSms = WalletSms & { payment: { id: string } | null; wallet: Wallet | null };

/** The wallet ways an SMS can pay: smart confirmation, an entered TrxID, the payer's number, an exact amount. True when it paid one. */
async function matchWalletPayment(sms: MatchableSms & { trxId: string; provider: NonNullable<WalletSms["provider"]> }) {
  const smart = await db.payment.findFirst({ where: { awaitingSms: true, status: "PAID", trxId: sms.trxId, wallet: { provider: sms.provider } } });
  if (smart) {
    await confirmSmartPayment(smart, sms);
    return true;
  }

  const candidates = await db.payment.findMany({
    where: { submittedTrxId: sms.trxId, status: { in: ["PENDING", "EXPIRED"] }, wallet: { provider: sms.provider } },
    orderBy: { createdAt: "asc" },
    include: { wallet: { select: { balanceCheck: true } } },
  });
  for (const payment of candidates) {
    if (problemWith(payment, sms) || uncheckedFor(sms, payment.wallet)) continue;
    if (await settle(payment.id, { ...sms, walletId: sms.walletId ?? payment.walletId }, null, true)) return true;
  }

  if (sms.wallet?.matchByPayer && sms.payerNumber) {
    const byPayer = await payerPaymentFor(sms);
    if (byPayer && (await settle(byPayer.id, sms, null, true))) return true;
  }

  // Another open payer owing exactly this the usual way may be who sent it: leave it to their TrxID or staff.
  if (sms.wallet?.exactAmount && sms.amountMinor && !(await walletPayerMayClaim(sms))) {
    const exact = await db.payment.findMany({
      where: { walletId: sms.wallet.id, methodId: null, payableMinor: sms.amountMinor, status: { in: ["PENDING", "EXPIRED"] }, expiresAt: { gt: new Date(sms.receivedAt.getTime() - WAIT_FOR_SMS_MS) } },
      orderBy: { createdAt: "asc" },
    });
    for (const payment of exact) {
      if (problemWith(payment, sms)) continue;
      if (await settle(payment.id, sms, null, true)) return true;
    }
  }
  return false;
}

/**
 * Dynamic Bangla QR: the SMS of a method's account pays the open payment holding exactly its amount
 * (amounts are unique, so every dynamic method with this sender can be searched). A payer who sent
 * proof as well is still paid by the SMS. When a wallet payer of this provider owes exactly this
 * amount the usual way, the money may be theirs: it is left for their TrxID or staff.
 */
async function matchQrPayment(sms: MatchableSms) {
  const methods = await db.payMethod.findMany({ where: { kind: "QR", qrMode: "DYNAMIC", smsSender: { not: "" } }, select: { id: true, smsSender: true } });
  const methodIds = [...new Set([sms.methodId!, ...methods.filter((m) => senderListHas(m.smsSender, sms.sender)).map((m) => m.id)])];
  const open = await db.payment.findMany({
    where: { methodId: { in: methodIds }, payableMinor: sms.amountMinor, status: { in: ["PENDING", "EXPIRED", "REVIEW"] }, expiresAt: { gt: new Date(sms.receivedAt.getTime() - WAIT_FOR_SMS_MS) } },
    orderBy: { createdAt: "asc" },
  });
  if (!open.length || (await walletPayerMayClaim(sms))) return false;
  for (const payment of open) {
    if (problemWith(payment, sms)) continue;
    if (await settle(payment.id, sms, null, true, undefined, true)) return true;
  }
  return false;
}

/**
 * Another open payer chose a wallet of the SMS's provider and owes exactly this amount the usual
 * way: the money may be theirs (no TrxID yet, or a mistyped one, or sent from another number than
 * they gave), so it isn't taken for an exact amount or a dynamic QR; their TrxID or staff decide.
 * Paying the wrong payment is worse than a payment staff match by hand. Reservations already skip
 * amounts owed like this, so it only happens when such a payer comes after the amount was reserved.
 */
async function walletPayerMayClaim(sms: MatchableSms) {
  if (!sms.provider || !sms.amountMinor) return false;
  const candidates = await db.payment.findMany({
    where: {
      status: "PENDING",
      methodId: null,
      payableMinor: null,
      wallet: { provider: sms.provider },
      amountMinor: { lte: sms.amountMinor },
    },
    select: { amountMinor: true, feeMinor: true },
  });
  return candidates.some((p) => dueMinor(p) === sms.amountMinor);
}

/** The SMS for a smart-paid payment arrived: link it. Less money than asked is reported to the owner. */
async function confirmSmartPayment(payment: Payment, sms: WalletSms) {
  try {
    const updated = await db.payment.updateMany({
      where: { id: payment.id, awaitingSms: true },
      data: { awaitingSms: false, smsId: sms.id, payerNumber: sms.payerNumber, paidAmountMinor: sms.amountMinor },
    });
    if (!updated.count) return;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return;
    throw error;
  }
  const short = (sms.amountMinor ?? 0) < dueMinor(payment);
  await db.paymentEvent.create({ data: { paymentId: payment.id, type: "SMS_CONFIRMED", trxId: sms.trxId, note: short ? "amount_low" : null } });
  // Less money than asked: the app hears payment.paid again, with `smsConfirmed: true` and the
  // `paidAmount` that really came, so a shop can hold the order. A full amount changes nothing for it.
  if (short) notifyApp(payment.id, "payment.paid");
  if (short) {
    queueEmail(() => sendSmartPaymentEmail(payment.id, "short"));
    alertOwner("smart", payment.id);
  }
}

/** Staff confirm a smart-paid payment's money arrived although its SMS didn't (e.g. checked in the wallet app). */
export async function confirmSmartManually(paymentId: string, userId: string, note: string) {
  const updated = await db.payment.updateMany({ where: { id: paymentId, awaitingSms: true, status: "PAID" }, data: { awaitingSms: false } });
  if (!updated.count) return false;
  await db.paymentEvent.create({ data: { paymentId, type: "SMS_CONFIRMED", userId, note } });
  return true;
}

/**
 * Staff found that a smart-paid payment's money never came: cancel it, reopen its invoice and
 * tell the app (`payment.cancelled`), so whatever was delivered can be taken back.
 */
export async function reverseSmartPayment(paymentId: string, userId: string, note: string) {
  const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { invoiceId: true } });
  const updated = await db.payment.updateMany({ where: { id: paymentId, awaitingSms: true, status: "PAID" }, data: { status: "CANCELLED", awaitingSms: false } });
  if (!updated.count) return false;
  await db.paymentEvent.create({ data: { paymentId, type: "CANCELLED", userId, note } });
  // Unless another payment paid the invoice for real.
  if (payment?.invoiceId && !(await db.payment.count({ where: { invoiceId: payment.invoiceId, status: "PAID" } }))) {
    await db.invoice.updateMany({ where: { id: payment.invoiceId, status: "PAID" }, data: { status: "OPEN", paidAt: null } });
  }
  notifyApp(paymentId, "payment.cancelled");
  return true;
}

/** Cron: email the owner once about each smart-paid payment whose SMS is late. */
export async function alertLateSmartPayments() {
  const late = await db.payment.findMany({
    where: { awaitingSms: true, status: "PAID", smsLateAlertedAt: null, paidAt: { lt: new Date(Date.now() - SMART_SMS_LATE_MS) } },
    select: { id: true },
    take: 50,
  });
  let alerted = 0;
  for (const { id } of late) {
    const claimed = await db.payment.updateMany({ where: { id, awaitingSms: true, smsLateAlertedAt: null }, data: { smsLateAlertedAt: new Date() } });
    if (!claimed.count) continue;
    queueEmail(() => sendSmartPaymentEmail(id, "late"));
    alertOwner("smart", id);
    alerted++;
  }
  return alerted;
}

/**
 * Is what this payment was for already settled another way? Its invoice is paid or void, or its
 * single-use link took another payment. Paying this try by hand would charge twice.
 */
export async function orderSettled(payment: Pick<Payment, "id" | "invoiceId" | "linkId">) {
  if (payment.invoiceId) {
    const invoice = await db.invoice.findUnique({ where: { id: payment.invoiceId }, select: { status: true } });
    if (invoice && invoice.status !== "OPEN") return true;
  }
  if (payment.linkId) {
    const link = await db.paymentLink.findUnique({ where: { id: payment.linkId }, select: { singleUse: true } });
    if (link?.singleUse && (await db.payment.count({ where: { linkId: payment.linkId, id: { not: payment.id }, status: { in: ["PAID", "REFUNDED"] } } }))) return true;
  }
  return false;
}

/** Staff settle a payment with an SMS the payer didn't (or couldn't) enter correctly. */
export async function matchManually(paymentId: string, smsId: string, userId: string): Promise<MatchProblem | "closed" | null> {
  const [payment, sms] = await Promise.all([
    db.payment.findUnique({ where: { id: paymentId } }),
    db.walletSms.findUnique({ where: { id: smsId }, include: { payment: { select: { id: true } } } }),
  ]);
  if (!payment || (payment.status !== "PENDING" && payment.status !== "EXPIRED") || (await orderSettled(payment))) return "closed";
  if (!sms) return "ignored";
  // Staff may use an SMS from before the payment (e.g. paid early), but never a used, held or too-small one.
  if (sms.payment) return "used";
  if (sms.status !== "PARSED" || !sms.amountMinor) return "ignored";
  if (sms.needsReview) return "held";
  if (sms.amountMinor < dueMinor(payment)) return "amount_low";
  return (await settle(payment.id, sms, userId, true)) ? null : "used";
}

/** Admin marks a payment paid without an SMS (e.g. received in cash); the note says why. */
export async function markPaidWithoutSms(paymentId: string, userId: string, note: string) {
  const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { id: true, invoiceId: true, linkId: true, payableMinor: true } });
  if (!payment || (await orderSettled(payment))) return false;
  const updated = await db.payment.updateMany({
    where: { id: paymentId, status: { in: ["PENDING", "EXPIRED"] } },
    data: { ...releaseAmount(payment), status: "PAID", paidAt: new Date(), submittedTrxId: null, submittedPayer: null, awaitingSms: false },
  });
  if (!updated.count) return false;
  await db.paymentEvent.create({ data: { paymentId, type: "PAID", userId, note } });
  await afterPaid(paymentId);
  return true;
}

/**
 * Make sure none of these payments can be paid any more: pending ones and ones whose proof is being
 * checked are cancelled, and expired ones forget the TrxID, payer number or exact amount that would
 * still let a late SMS pay them. Used when an invoice is paid, voided or its total changes, and when
 * a single-use link is paid.
 */
export async function closeOpenTries(where: Prisma.PaymentWhereInput) {
  const open = await db.payment.findMany({ where: { ...where, status: { in: ["PENDING", "REVIEW"] } }, select: { id: true } });
  for (const { id } of open) {
    const updated = await db.payment.updateMany({ where: { id, status: { in: ["PENDING", "REVIEW"] } }, data: { status: "CANCELLED", submittedTrxId: null, submittedPayer: null, payableMinor: null } });
    if (!updated.count) continue;
    await db.paymentEvent.create({ data: { paymentId: id, type: "CANCELLED" } });
    notifyApp(id, "payment.cancelled");
  }
  await db.payment.updateMany({ where: { ...where, status: "EXPIRED" }, data: { submittedTrxId: null, submittedPayer: null, payableMinor: null } });
}

/** Cancel a pending payment (by staff, or by its app through the API when `userId` is null). */
export async function cancelPayment(paymentId: string, userId: string | null) {
  const updated = await db.payment.updateMany({ where: { id: paymentId, status: "PENDING" }, data: { status: "CANCELLED", submittedTrxId: null, submittedPayer: null } });
  if (!updated.count) return false;
  await db.paymentEvent.create({ data: { paymentId, type: "CANCELLED", userId } });
  notifyApp(paymentId, "payment.cancelled");
  return true;
}

/**
 * An app cancels a payment that already expired: it stays expired, but a late SMS can't pay it any
 * more. False when it isn't expired.
 */
export async function closeExpired(paymentId: string) {
  const updated = await db.payment.updateMany({ where: { id: paymentId, status: "EXPIRED" }, data: { submittedTrxId: null, submittedPayer: null, payableMinor: null } });
  return updated.count > 0;
}

/** What came in for a paid payment and can still be given back. */
export const refundableMinor = (p: Pick<Payment, "paidAmountMinor" | "amountMinor" | "feeMinor" | "refundedMinor">) => (p.paidAmountMinor ?? dueMinor(p)) - p.refundedMinor;

/**
 * An admin gave money back (outside Lenden, e.g. by Send Money) and records it here. All of it
 * makes the payment REFUNDED; part of it keeps it PAID with `refundedMinor`. The app hears
 * `payment.refunded` and the payer gets an email.
 */
export async function refundPayment(paymentId: string, userId: string, amountMinor: number, note: string): Promise<"ok" | "closed" | "too_much"> {
  const outcome = await db.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.status !== "PAID" || payment.awaitingSms) return "closed" as const;
    const left = refundableMinor(payment);
    if (amountMinor <= 0 || amountMinor > left) return "too_much" as const;
    const updated = await tx.payment.updateMany({
      where: { id: paymentId, status: "PAID", refundedMinor: payment.refundedMinor },
      data: { refundedMinor: { increment: amountMinor }, ...(amountMinor === left ? { status: "REFUNDED" as const } : {}) },
    });
    if (!updated.count) return "closed" as const;
    const refund = await tx.refund.create({ data: { paymentId, amountMinor, note, userId } });
    await tx.paymentEvent.create({ data: { paymentId, type: "REFUNDED", userId, note } });
    return refund.id;
  });
  if (outcome === "closed" || outcome === "too_much") return outcome;
  queueEmail(() => sendRefundEmail(outcome));
  notifyApp(paymentId, "payment.refunded");
  return "ok";
}
