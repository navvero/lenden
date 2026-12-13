import { Prisma } from "~/generated/prisma/client";
import type { WalletProvider } from "~/generated/prisma/enums";
import { db } from "./db.server";
import { matchIncomingSms } from "./payments.server";
import { parseSms, providerFromSender } from "./sms-parser";

type IncomingSms = {
  sender: string;
  body: string;
  receivedAt: Date;
  /** From the paired phone that reported it. */
  deviceId?: string | null;
  /** Staff typing an SMS in: the provider they chose (the sender id may be anything). */
  provider?: WalletProvider | null;
  walletId?: string | null;
  addedById?: string | null;
};

/**
 * The wallet an SMS belongs to: the one chosen by staff, else the device's active wallet of
 * that provider, else the only active wallet of that provider.
 */
async function walletFor(provider: WalletProvider, deviceId: string | null | undefined, walletId: string | null | undefined) {
  if (walletId) return (await db.wallet.findFirst({ where: { id: walletId, provider } }))?.id ?? null;
  if (deviceId) {
    const own = await db.wallet.findFirst({ where: { deviceId, provider, isActive: true }, orderBy: { sortOrder: "asc" } });
    if (own) return own.id;
  }
  const all = await db.wallet.findMany({ where: { provider, isActive: true }, select: { id: true }, take: 2 });
  return all.length === 1 ? all[0].id : null;
}

/**
 * Parse and store one SMS. An SMS whose provider + TrxID is already stored (e.g. sent twice by
 * the app, or by two phones) is a duplicate and is not stored again.
 */
export async function recordSms(input: IncomingSms): Promise<{ result: "created" | "duplicate"; id: string; parsed: boolean }> {
  const provider = input.provider ?? providerFromSender(input.sender);
  const parsed = provider ? parseSms(provider, input.body) : null;
  if (parsed) {
    const existing = await db.walletSms.findUnique({ where: { provider_trxId: { provider: parsed.provider, trxId: parsed.trxId } }, select: { id: true } });
    if (existing) return { result: "duplicate", id: existing.id, parsed: true };
  }
  const walletId = provider ? await walletFor(provider, input.deviceId, input.walletId) : null;
  try {
    const sms = await db.walletSms.create({
      data: {
        deviceId: input.deviceId ?? null,
        walletId,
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
    if (parsed) await matchIncomingSms(sms.id);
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
  const provider = sms.provider ?? providerFromSender(sms.sender);
  const parsed = provider ? parseSms(provider, sms.body) : null;
  if (!parsed) return "unchanged";
  if (await db.walletSms.findUnique({ where: { provider_trxId: { provider: parsed.provider, trxId: parsed.trxId } }, select: { id: true } })) return "duplicate";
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
    },
  });
  await matchIncomingSms(id);
  return "parsed";
}

/** A phone's clock can be wrong: keep its time unless it is in the future or absurdly old. */
export function sanitizeReceivedAt(value: Date | null) {
  const now = Date.now();
  if (!value || Number.isNaN(value.getTime()) || value.getTime() > now + 5 * 60 * 1000 || value.getTime() < now - 30 * 86400000) return new Date(now);
  return value;
}
