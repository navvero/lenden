import type { Prisma } from "~/generated/prisma/client";
import { db } from "./db.server";
import { waitingWhere } from "./payment-state";
import { dhakaDateKey, dhakaDayStart } from "./format";
import { isOnline } from "./wallets";

type Money = { paidAmountMinor: number | null; amountMinor: number; feeMinor: number; refundedMinor: number };

/** What a paid payment brought in and kept: what arrived (or what was due, when paid without SMS) less refunds. */
export const received = (p: Money) => (p.paidAmountMinor ?? p.amountMinor + p.feeMinor) - p.refundedMinor;

export type Totals = { count: number; amountMinor: number };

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

/** Every Bangladesh day from `from` up to (not including) `to`, as YYYY-MM-DD. */
export function dayKeys(from: Date, to: Date) {
  const keys: string[] = [];
  for (let t = from.getTime(); t < to.getTime(); t += 86400000) keys.push(dhakaDateKey(new Date(t)));
  return keys;
}

/** Money in per Bangladesh day, with empty days as zero. */
export function byDay(rows: (Money & { paidAt: Date | null })[], keys: string[]) {
  const map = new Map(keys.map((k) => [k, { count: 0, amountMinor: 0 }]));
  for (const p of rows) {
    const day = map.get(dhakaDateKey(p.paidAt!));
    if (day) {
      day.count++;
      day.amountMinor += received(p);
    }
  }
  return keys.map((day) => ({ day, ...map.get(day)! }));
}

/** Everything the dashboard shows, in one round of queries. */
export async function dashboardStats(now = new Date()) {
  const today = dhakaDayStart(now);
  const from30 = dhakaDayStart(now, 29);
  const tomorrow = new Date(today.getTime() + 86400000);
  const [paid30, waiting, unmatched, held, smartOpen, review, wallets, devices, recent] = await Promise.all([
    paidBetween(from30, tomorrow),
    db.payment.count({ where: { ...waitingWhere, expiresAt: { gt: now } } }),
    // Money that arrived in the last week but paid no payment: worth a look.
    db.walletSms.aggregate({
      where: { status: "PARSED", needsReview: false, payment: null, receivedAt: { gte: dhakaDayStart(now, 6) } },
      _count: true,
      _sum: { amountMinor: true },
    }),
    db.walletSms.count({ where: { status: "PARSED", needsReview: true, payment: null } }),
    db.payment.count({ where: { status: "PAID", awaitingSms: true } }),
    db.payment.count({ where: { status: "REVIEW" } }),
    db.wallet.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, provider: true, label: true, logoUrl: true, dailyLimitMinor: true } }),
    db.device.findMany({ where: { isActive: true, keyHash: { not: null } }, orderBy: { name: "asc" }, select: { id: true, name: true, lastSeenAt: true, battery: true } }),
    db.payment.findMany({ where: { status: "PAID" }, orderBy: { paidAt: "desc" }, take: 6, include: { wallet: { select: { provider: true, label: true, logoUrl: true } } } }),
  ]);
  const from7 = dhakaDayStart(now, 6);
  const todayRows = paid30.filter((p) => p.paidAt! >= today);
  const walletTotals = new Map<string, Totals>();
  const walletToday = new Map<string, number>();
  for (const p of paid30) {
    if (!p.walletId) continue;
    const t = walletTotals.get(p.walletId) ?? { count: 0, amountMinor: 0 };
    t.count++;
    t.amountMinor += received(p);
    walletTotals.set(p.walletId, t);
    if (p.paidAt! >= today) walletToday.set(p.walletId, (walletToday.get(p.walletId) ?? 0) + received(p));
  }
  return {
    totals: { today: sum(todayRows), week: sum(paid30.filter((p) => p.paidAt! >= from7)), month: sum(paid30) },
    days: byDay(
      paid30.filter((p) => p.paidAt! >= dhakaDayStart(now, 13)),
      dayKeys(dhakaDayStart(now, 13), tomorrow),
    ),
    waiting,
    unmatched: { count: unmatched._count, amountMinor: unmatched._sum.amountMinor ?? 0 },
    held,
    smartOpen,
    review,
    wallets: wallets.map((w) => ({ ...w, month: walletTotals.get(w.id) ?? { count: 0, amountMinor: 0 }, todayMinor: walletToday.get(w.id) ?? 0 })),
    devices: devices.map((d) => ({ id: d.id, name: d.name, battery: d.battery, online: isOnline(d.lastSeenAt, now.getTime()), lastSeenAt: d.lastSeenAt?.toISOString() ?? null })),
    recent: recent.map((p) => ({ id: p.id, description: p.description, amountMinor: received(p), paidAt: p.paidAt!.toISOString(), trxId: p.trxId, wallet: p.wallet })),
  };
}
