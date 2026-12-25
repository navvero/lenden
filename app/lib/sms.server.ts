import { createHash } from "node:crypto";
import { Prisma } from "~/generated/prisma/client";
import type { WalletProvider } from "~/generated/prisma/enums";
import { db } from "./db.server";
import { alertOwner } from "./notify.server";
import { queueEmail, sendSmsHeldEmail } from "./mail.server";
import { matchIncomingSms } from "./payments.server";
import { getSenderMap } from "./settings.server";
import { parseCreditSms, parseSms, providerFromSender, senderListHas, splitSenders, SMS_KEY_PREFIX } from "./sms-parser";

type IncomingSms = {
  sender: string;
  body: string;
  receivedAt: Date;
  /** From the paired phone that reported it. */
  deviceId?: string | null;
  /** Staff typing an SMS in: the provider they chose (the sender id may be anything). */
  provider?: WalletProvider | null;
  /** Staff typing in an SMS of a dynamic Bangla QR account: the method they chose. */
  methodId?: string | null;
  walletId?: string | null;
  addedById?: string | null;
};

/**
 * The wallet an SMS belongs to: the one chosen by staff, else the device's active wallet of
 * that provider, else the only active wallet of that provider if it isn't tied to another phone.
 */
async function walletFor(provider: WalletProvider, deviceId: string | null | undefined, walletId: string | null | undefined) {
  if (walletId) return (await db.wallet.findFirst({ where: { id: walletId, provider } }))?.id ?? null;
  if (deviceId) {
    const own = await db.wallet.findFirst({ where: { deviceId, provider, isActive: true }, orderBy: { sortOrder: "asc" } });
    if (own) return own.id;
  }
  // The only active wallet of the provider, unless its SIM is in another phone: an SMS from this
  // phone can't be that number's.
  const all = await db.wallet.findMany({ where: { provider, isActive: true }, select: { id: true, deviceId: true }, take: 2 });
  return all.length === 1 && (!all[0].deviceId || !deviceId || all[0].deviceId === deviceId) ? all[0].id : null;
}

/** The active dynamic Bangla QR method whose account's SMS come from this sender, if any (matching then searches every method with this sender). */
async function qrMethodFor(sender: string) {
  const methods = await db.payMethod.findMany({
    where: { kind: "QR", qrMode: "DYNAMIC", isActive: true, smsSender: { not: "" } },
    select: { id: true, smsSender: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
  return methods.find((m) => senderListHas(m.smsSender, sender)) ?? null;
}

/** Senders whose SMS the phones should forward for dynamic Bangla QR methods (added to the heartbeat's list). */
export async function qrSenders() {
  const methods = await db.payMethod.findMany({ where: { kind: "QR", qrMode: "DYNAMIC", isActive: true, smsSender: { not: "" } }, select: { smsSender: true } });
  return methods.flatMap((m) => splitSenders(m.smsSender));
}

/**
 * An id for a money-received SMS without a TrxID (many bank SMS): the same SMS reported twice (app
 * retry, two phones) gets the same one; the same wording at another minute is another SMS.
 */
const smsKey = (sender: string, body: string, receivedAt: Date) =>
  `${SMS_KEY_PREFIX}${createHash("sha256").update(`${sender.toLowerCase()}|${body.replace(/\s+/g, " ").trim()}|${receivedAt.toISOString().slice(0, 16)}`).digest("hex").slice(0, 12).toUpperCase()}`;

const sameText = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/**
 * The same money already stored another way: read for a wallet and for a QR account, for two QR
 * methods sharing a sender, or typed in by staff after the phone reported it. A TrxID with its
 * amount names it; an SMS without one is the same when staff type the same text within a day.
 */
async function storedAlready(input: Pick<IncomingSms, "body" | "receivedAt" | "addedById">, credit: { trxId: string | null; amountMinor: number }) {
  if (credit.trxId) return db.walletSms.findFirst({ where: { trxId: credit.trxId, amountMinor: credit.amountMinor }, select: { id: true } });
  if (!input.addedById) return null;
  const day = 86400000;
  const near = await db.walletSms.findMany({
    where: { amountMinor: credit.amountMinor, trxId: { startsWith: SMS_KEY_PREFIX }, receivedAt: { gte: new Date(input.receivedAt.getTime() - day), lte: new Date(input.receivedAt.getTime() + day) } },
    select: { id: true, body: true },
  });
  return near.find((s) => sameText(s.body, input.body)) ?? null;
}

/**
 * A dynamic Bangla QR account's SMS that the wallet reader can't read (bank SMS, no TrxID): read
 * the amount with the general reader and store it, tied to the method, so it can pay that method's
 * payment with exactly this amount.
 */
async function recordQrSms(input: IncomingSms, methodId: string) {
  const credit = parseCreditSms(input.body);
  if (!credit) return null;
  const trxId = credit.trxId ?? smsKey(input.sender, input.body, input.receivedAt);
  const dedupeKey = `${methodId}:${trxId}`;
  const existing = (await db.walletSms.findUnique({ where: { dedupeKey }, select: { id: true } })) ?? (await storedAlready(input, credit));
  if (existing) return { result: "duplicate" as const, id: existing.id, parsed: true };
  const sms = await db.walletSms
    .create({
      data: {
        deviceId: input.deviceId ?? null,
        methodId,
        dedupeKey,
        sender: input.sender.slice(0, 40),
        body: input.body.slice(0, 1000),
        receivedAt: input.receivedAt,
        status: "PARSED",
        amountMinor: credit.amountMinor,
        trxId,
        balanceMinor: credit.balanceMinor,
        addedById: input.addedById ?? null,
      },
    })
    .catch(async (error) => {
      // Two copies arriving at the same moment: the unique key keeps one.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return null;
      throw error;
    });
  if (!sms) return { result: "duplicate" as const, id: (await db.walletSms.findUniqueOrThrow({ where: { dedupeKey }, select: { id: true } })).id, parsed: true };
  await afterParsed(sms.id, Boolean(input.addedById));
  return { result: "created" as const, id: sms.id, parsed: true };
}

/**
 * Parse and store one SMS. One already stored (e.g. sent twice by the app, or by two phones) is a
 * duplicate and is not stored again.
 */
export async function recordSms(input: IncomingSms): Promise<{ result: "created" | "duplicate"; id: string; parsed: boolean }> {
  const provider = input.provider ?? providerFromSender(input.sender, await getSenderMap());
  const parsed = provider ? parseSms(provider, input.body) : null;
  const qrMethod = input.methodId ? { id: input.methodId } : input.provider ? null : await qrMethodFor(input.sender);
  if (input.methodId) {
    const stored = await recordQrSms(input, input.methodId);
    if (stored) return stored;
  }
  if (!parsed && qrMethod) {
    const stored = await recordQrSms(input, qrMethod.id);
    if (stored) return stored;
  }
  const existing = parsed
    ? ((await db.walletSms.findUnique({ where: { provider_trxId: { provider: parsed.provider, trxId: parsed.trxId } }, select: { id: true } })) ?? (await storedAlready(input, parsed)))
    : await db.walletSms.findFirst({ where: { status: "IGNORED", sender: input.sender.slice(0, 40), body: input.body.slice(0, 1000), receivedAt: input.receivedAt }, select: { id: true } });
  if (existing) return { result: "duplicate", id: existing.id, parsed: Boolean(parsed) };
  const walletId = provider ? await walletFor(provider, input.deviceId, input.walletId) : null;
  try {
    const sms = await db.walletSms.create({
      data: {
        deviceId: input.deviceId ?? null,
        walletId,
        methodId: parsed ? (qrMethod?.id ?? null) : (input.methodId ?? null),
        provider,
        sender: input.sender.slice(0, 40),
        body: input.body.slice(0, 1000),
        receivedAt: input.receivedAt,
        status: parsed ? "PARSED" : "IGNORED",
        amountMinor: parsed?.amountMinor ?? null,
        trxId: parsed?.trxId ?? null,
        payerNumber: parsed?.payerNumber ?? null,
        balanceMinor: parsed?.balanceMinor ?? null,
        addedById: input.addedById ?? null,
      },
    });
    if (parsed) await afterParsed(sms.id, Boolean(input.addedById));
    return { result: "created", id: sms.id, parsed: Boolean(parsed) };
  } catch (error) {
    // Two copies arriving at the same moment: the unique index keeps one.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002" && parsed) {
      const existing = await db.walletSms.findUniqueOrThrow({ where: { provider_trxId: { provider: parsed.provider, trxId: parsed.trxId } }, select: { id: true } });
      return { result: "duplicate", id: existing.id, parsed: true };
    }
    throw error;
  }
}

/**
 * Read an ignored SMS again with the current parser (after its wording was added to
 * `sms-parser.ts`). If it now reads as incoming money it joins the inbox and can pay a payment.
 */
export async function rereadSms(id: string): Promise<"parsed" | "unchanged" | "duplicate"> {
  const sms = await db.walletSms.findUnique({ where: { id } });
  if (!sms || sms.status !== "IGNORED" || sms.trxId) return "unchanged";
  const provider = sms.provider ?? providerFromSender(sms.sender, await getSenderMap());
  const parsed = provider ? parseSms(provider, sms.body) : null;
  if (!parsed) return rereadQrSms(sms);
  if (await db.walletSms.findUnique({ where: { provider_trxId: { provider: parsed.provider, trxId: parsed.trxId } }, select: { id: true } })) return "duplicate";
  if (await storedAlready(sms, parsed)) return "duplicate";
  try {
    await db.walletSms.update({
      where: { id },
      data: {
        provider: parsed.provider,
        status: "PARSED",
        amountMinor: parsed.amountMinor,
        trxId: parsed.trxId,
        payerNumber: parsed.payerNumber,
        balanceMinor: parsed.balanceMinor,
        walletId: sms.walletId ?? (await walletFor(parsed.provider, sms.deviceId, null)),
        methodId: sms.methodId ?? (await qrMethodFor(sms.sender))?.id,
      },
    });
  } catch (error) {
    // The phone reported the same SMS meanwhile: that copy stays.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "duplicate";
    throw error;
  }
  await afterParsed(id, Boolean(sms.addedById));
  return "parsed";
}

/** "Read again" for an ignored SMS from a dynamic Bangla QR account (e.g. it came before the method's sender id was set). */
async function rereadQrSms(sms: { id: string; sender: string; body: string; receivedAt: Date; addedById: string | null }): Promise<"parsed" | "unchanged" | "duplicate"> {
  const method = await qrMethodFor(sms.sender);
  const credit = method ? parseCreditSms(sms.body) : null;
  if (!method || !credit) return "unchanged";
  const trxId = credit.trxId ?? smsKey(sms.sender, sms.body, sms.receivedAt);
  const dedupeKey = `${method.id}:${trxId}`;
  if ((await db.walletSms.findUnique({ where: { dedupeKey }, select: { id: true } })) || (await storedAlready(sms, credit))) return "duplicate";
  try {
    await db.walletSms.update({ where: { id: sms.id }, data: { status: "PARSED", methodId: method.id, dedupeKey, amountMinor: credit.amountMinor, trxId, balanceMinor: credit.balanceMinor } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "duplicate";
    throw error;
  }
  await afterParsed(sms.id, Boolean(sms.addedById));
  return "parsed";
}

/** Staff take back "ignore": the SMS is incoming money again and, like a new one, may pay a payment. */
export async function restoreSms(id: string) {
  const restored = await db.walletSms.updateMany({
    where: { id, status: "IGNORED", trxId: { not: null }, amountMinor: { not: null } },
    data: { status: "PARSED", needsReview: false, expectedBalanceMinor: null },
  });
  if (!restored.count) return false;
  const sms = await db.walletSms.findUniqueOrThrow({ where: { id }, select: { addedById: true } });
  await afterParsed(id, Boolean(sms.addedById));
  return true;
}

/**
 * A money-received SMS was stored: run the balance check, then let it pay. Staff-typed SMS are
 * trusted (they still move the balance on when they fit it).
 */
async function afterParsed(smsId: string, byStaff: boolean) {
  const outcome = await checkBalance(smsId, byStaff);
  if (outcome.result === "held") {
    queueEmail(() => sendSmsHeldEmail(smsId));
    alertOwner("held", smsId);
    return;
  }
  await matchIncomingSms(smsId);
  if (outcome.result === "moved") await releaseHeldSms(outcome.walletId);
}

/**
 * Balance check for wallets that turned it on: the SMS's balance must equal the wallet's known
 * balance plus the SMS amount. A fake "money received" SMS can copy the wording but not the real
 * balance. "moved" = it fit and the wallet's balance moved on; "held" = it didn't and waits for
 * staff; "skipped" = no check applies.
 */
async function checkBalance(smsId: string, trusted: boolean): Promise<{ result: "moved"; walletId: string } | { result: "held" | "skipped" }> {
  const sms = await db.walletSms.findUnique({ where: { id: smsId }, include: { wallet: true } });
  const wallet = sms?.wallet;
  if (!sms || !wallet?.balanceCheck || sms.status !== "PARSED" || !sms.amountMinor) return { result: "skipped" };
  const expected = wallet.balanceMinor == null ? null : wallet.balanceMinor + sms.amountMinor;
  if (expected != null && sms.balanceMinor === expected) {
    // Only from the balance we read: if another SMS moved it meanwhile, check against the new one.
    const moved = await db.wallet.updateMany({ where: { id: wallet.id, balanceMinor: wallet.balanceMinor }, data: { balanceMinor: expected } });
    return moved.count ? { result: "moved", walletId: wallet.id } : checkBalance(smsId, trusted);
  }
  if (trusted) return { result: "skipped" };
  await db.walletSms.update({ where: { id: smsId }, data: { needsReview: true, expectedBalanceMinor: expected } });
  return { result: "held" };
}

/**
 * After the balance moved on, SMS that arrived out of order may fit now: release each one that
 * does (and let it pay), until none fits.
 */
async function releaseHeldSms(walletId: string) {
  for (;;) {
    const wallet = await db.wallet.findUnique({ where: { id: walletId } });
    if (!wallet?.balanceCheck || wallet.balanceMinor == null) return;
    const held = await db.walletSms.findMany({ where: { walletId, needsReview: true, status: "PARSED", payment: null }, orderBy: { receivedAt: "asc" }, take: 50 });
    const next = held.find((h) => h.amountMinor != null && h.balanceMinor === wallet.balanceMinor! + h.amountMinor);
    if (!next) return;
    const moved = await db.wallet.updateMany({ where: { id: walletId, balanceMinor: wallet.balanceMinor }, data: { balanceMinor: next.balanceMinor } });
    if (!moved.count) continue;
    await db.walletSms.update({ where: { id: next.id }, data: { needsReview: false, expectedBalanceMinor: null } });
    await matchIncomingSms(next.id);
  }
}

/**
 * Staff checked a held SMS in the wallet app and it is real: release it. Its balance becomes the
 * wallet's known balance (e.g. after a cash-out the owner didn't enter), then it can pay.
 */
export async function approveHeldSms(smsId: string) {
  const sms = await db.walletSms.findUnique({ where: { id: smsId } });
  if (!sms?.needsReview || sms.status !== "PARSED") return false;
  await db.walletSms.update({ where: { id: smsId }, data: { needsReview: false, expectedBalanceMinor: null } });
  if (sms.walletId && sms.balanceMinor != null) await db.wallet.update({ where: { id: sms.walletId }, data: { balanceMinor: sms.balanceMinor } });
  await matchIncomingSms(smsId);
  if (sms.walletId) await releaseHeldSms(sms.walletId);
  return true;
}

/** The owner typed the wallet's real balance (e.g. after a cash-out): held SMS that fit it now are released. */
export const balanceUpdated = releaseHeldSms;

/**
 * A phone's clock can be wrong: a missing or future time becomes now. One older than 30 days (a
 * phone that was off, or a clock reset) stops at 30 days: made to look fresh, an old SMS could pay
 * a new payment of the same amount.
 */
export function sanitizeReceivedAt(value: Date | null) {
  const now = Date.now();
  if (!value || Number.isNaN(value.getTime()) || value.getTime() > now + 5 * 60 * 1000) return new Date(now);
  return value.getTime() < now - 30 * 86400000 ? new Date(now - 30 * 86400000) : value;
}
