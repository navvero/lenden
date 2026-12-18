import type { Prisma } from "~/generated/prisma/client";
import { db } from "./db.server";
import { received } from "./stats.server";
import { bdPhone } from "./validation";

/**
 * Customers are built from payments: a payment with a phone joins the customer with that phone,
 * else one with that email; a new customer is made when neither exists. Staff can edit them and
 * import or export them as CSV. Phones are stored with the country code, emails in lower case.
 */

const cleanEmail = (email: string | null | undefined) => email?.trim().toLowerCase() || null;

/** The customer for these details (made or filled in as needed), or null without phone and email. */
export async function customerFor(input: { name?: string | null; phone?: string | null; email?: string | null }) {
  const phone = input.phone || null;
  const email = cleanEmail(input.email);
  if (!phone && !email) return null;
  const name = input.name?.trim() || "";
  const byPhone = phone ? await db.customer.findUnique({ where: { phone } }) : null;
  const existing = byPhone ?? (email ? await db.customer.findUnique({ where: { email } }) : null);
  if (existing) {
    // Fill in what the customer record is missing; never overwrite what staff entered.
    const data: Prisma.CustomerUpdateInput = {};
    if (!existing.name && name) data.name = name;
    if (!existing.phone && phone && !(await db.customer.findUnique({ where: { phone }, select: { id: true } }))) data.phone = phone;
    if (!existing.email && email && !(await db.customer.findUnique({ where: { email }, select: { id: true } }))) data.email = email;
    if (Object.keys(data).length) await db.customer.update({ where: { id: existing.id }, data });
    return existing.id;
  }
  try {
    return (await db.customer.create({ data: { name, phone, email: phone && email && (await db.customer.findUnique({ where: { email } })) ? null : email } })).id;
  } catch {
    // Made by a request at the same moment: use that one.
    return (await db.customer.findFirst({ where: { OR: [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])] }, select: { id: true } }))?.id ?? null;
  }
}

/** Paid payments and money kept (after refunds) per customer; all customers when `ids` is left out. */
export async function paidTotals(ids?: string[]) {
  const rows = await db.payment.findMany({
    where: { status: "PAID", customerId: ids ? { in: ids } : { not: null } },
    select: { customerId: true, paidAmountMinor: true, amountMinor: true, feeMinor: true, refundedMinor: true },
  });
  const totals = new Map<string, { count: number; amountMinor: number }>();
  for (const r of rows) {
    const t = totals.get(r.customerId!) ?? { count: 0, amountMinor: 0 };
    t.count++;
    t.amountMinor += received(r);
    totals.set(r.customerId!, t);
  }
  return totals;
}

/** Split CSV text into rows, with quoted cells ("a, b" and "" for a quote). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const body = text.replace(/^﻿/, "");
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && body[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

export const IMPORT_MAX_ROWS = 5000;

/**
 * Import customers from CSV with a header row naming the columns name, phone, email and note (any
 * order, any case). Rows match an existing customer by phone, then email, and fill in what it is
 * missing; others are created. Rows without a valid phone or email are skipped.
 */
export async function importCustomers(text: string) {
  const [header, ...rows] = parseCsv(text);
  const col = (name: string) => header?.findIndex((h) => h.trim().toLowerCase() === name) ?? -1;
  const at = { name: col("name"), phone: col("phone"), email: col("email"), note: col("note") };
  if (!header || (at.phone < 0 && at.email < 0)) return { ok: false as const };
  let created = 0;
  let updated = 0;
  let skipped = 0;
  for (const row of rows.slice(0, IMPORT_MAX_ROWS)) {
    // Our own export guards cells that look like formulas with a leading "'": take it off again.
    const get = (i: number) => (i >= 0 ? (row[i] ?? "").trim().replace(/^'(?=[=+\-@])/, "") : "");
    const phone = get(at.phone) ? bdPhone.safeParse(get(at.phone)) : null;
    const emailRaw = cleanEmail(get(at.email));
    const email = emailRaw && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : null;
    if ((phone && !phone.success) || (!phone?.success && !email)) {
      skipped++;
      continue;
    }
    const before = await db.customer.count();
    const id = await customerFor({ name: get(at.name).slice(0, 80), phone: phone?.success ? phone.data : null, email });
    if (!id) {
      skipped++;
      continue;
    }
    const note = get(at.note).slice(0, 500);
    if (note) await db.customer.updateMany({ where: { id, note: "" }, data: { note } });
    if ((await db.customer.count()) > before) created++;
    else updated++;
  }
  return { ok: true as const, created, updated, skipped, truncated: rows.length > IMPORT_MAX_ROWS };
}
