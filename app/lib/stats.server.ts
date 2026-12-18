import type { Prisma } from "~/generated/prisma/client";
import { db } from "./db.server";
import { receivedToday } from "./payments.server";
import { shownTrxId } from "./sms-parser";
import { waitingWhere } from "./payment-state";
import { systemTimeZone } from "./settings.server";
import { addDays, dateKey, dayStart } from "./timezone";
import { isOnline } from "./wallets";

type Money = { paidAmountMinor: number | null; amountMinor: number; feeMinor: number; refundedMinor: number };

/** What a paid payment brought in and kept: what arrived (or what was due, when paid without SMS) less refunds. */
export const received = (p: Money) => (p.paidAmountMinor ?? p.amountMinor + p.feeMinor) - p.refundedMinor;

type Totals = { count: number; amountMinor: number };

function sum(rows: Money[]): Totals {
  return { count: rows.length, amountMinor: rows.reduce((s, p) => s + received(p), 0) };
}

/** Paid payments between two moments, by when they were paid. */
function paidBetween(from: Date, to: Date, where: Prisma.PaymentWhereInput = {}) {
  return db.payment.findMany({
    where: { status: "PAID", paidAt: { gte: from, lt: to }, ...where },
    select: { paidAt: true, paidAmountMinor: true, amountMinor: true, feeMinor: true, refundedMinor: true, walletId: true },
    orderBy: { paidAt: "asc" },
  });
}

/** Every day (system timezone, `zone`) from `from` up to, not including, `to`, as YYYY-MM-DD. */
export function dayKeys(from: Date, to: Date, zone: string) {
  const keys: string[] = [];
  const last = dateKey(to, zone);
  for (let key = dateKey(from, zone); key < last; key = addDays(key, 1)) keys.push(key);
  return keys;
}

export function byDay(rows: (Money & { paidAt: Date | null })[], keys: string[], zone: string) {
  const map = new Map(keys.map((k) => [k, { count: 0, amountMinor: 0 }]));
  for (const p of rows) {
    const day = map.get(dateKey(p.paidAt!, zone));
    if (day) {
      day.count++;
      day.amountMinor += received(p);
    }
  }
  return keys.map((day) => ({ day, ...map.get(day)! }));
}

/** Everything the dashboard shows, in one round of queries. */
export async function dashboardStats(now = new Date()) {
  const zone = await systemTimeZone();
  const today = dayStart(now, zone);
  const from30 = dayStart(now, zone, 29);
  const tomorrow = dayStart(now, zone, -1);
  const [paid30, waiting, unmatched, held, smartOpen, review, wallets, devices, recent] = await Promise.all([
    paidBetween(from30, tomorrow),
    db.payment.count({ where: { ...waitingWhere, expiresAt: { gt: now } } }),
    // Money that arrived in the last week but paid no payment: worth a look.
    db.walletSms.aggregate({
      where: { status: "PARSED", needsReview: false, payment: null, receivedAt: { gte: dayStart(now, zone, 6) } },
      _count: true,
      _sum: { amountMinor: true },
    }),
    db.walletSms.count({ where: { status: "PARSED", needsReview: true, payment: null } }),
    db.payment.count({ where: { status: "PAID", awaitingSms: true } }),
    db.payment.count({ where: { status: "REVIEW" } }),
    db.wallet.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, provider: true, label: true, logoUrl: true, dailyLimitMinor: true } }),
    db.device.findMany({ where: { isActive: true, keyHash: { not: null } }, orderBy: { name: "asc" }, select: { id: true, name: true, lastSeenAt: true, battery: true } }),
    db.payment.findMany({ where: { status: "PAID" }, orderBy: { paidAt: "desc" }, take: 6, include: { wallet: { select: { provider: true, label: true, logoUrl: true } }, method: { select: { kind: true, label: true, logoUrl: true } } } }),
  ]);
  const from7 = dayStart(now, zone, 6);
  const todayRows = paid30.filter((p) => p.paidAt! >= today);
  const walletTotals = new Map<string, Totals>();
  for (const p of paid30) {
    if (!p.walletId) continue;
    const t = walletTotals.get(p.walletId) ?? { count: 0, amountMinor: 0 };
    t.count++;
    t.amountMinor += received(p);
    walletTotals.set(p.walletId, t);
  }
  // Today against the daily limit counts what checkout counts: every money-received SMS of the wallet today.
  const walletToday = await receivedToday(wallets.map((w) => w.id));
  return {
    totals: { today: sum(todayRows), week: sum(paid30.filter((p) => p.paidAt! >= from7)), month: sum(paid30) },
    days: byDay(
      paid30.filter((p) => p.paidAt! >= dayStart(now, zone, 13)),
      dayKeys(dayStart(now, zone, 13), tomorrow, zone),
      zone,
    ),
    waiting,
    unmatched: { count: unmatched._count, amountMinor: unmatched._sum.amountMinor ?? 0 },
    held,
    smartOpen,
    review,
    wallets: wallets.map((w) => ({ ...w, month: walletTotals.get(w.id) ?? { count: 0, amountMinor: 0 }, todayMinor: walletToday.get(w.id) ?? 0 })),
    devices: devices.map((d) => ({ id: d.id, name: d.name, battery: d.battery, online: isOnline(d.lastSeenAt, now.getTime()), lastSeenAt: d.lastSeenAt?.toISOString() ?? null })),
    recent: recent.map((p) => ({ id: p.id, description: p.description, amountMinor: received(p), paidAt: p.paidAt!.toISOString(), trxId: shownTrxId(p.trxId), wallet: p.wallet, method: p.method })),
  };
}
