import { randomBytes } from "node:crypto";
import type { Invoice } from "~/generated/prisma/client";
import { takaToMinor } from "./admin.server";
import { db } from "./db.server";
import { localizePath, type Locale } from "./i18n";
import { closeOpenTries, createPayment, MAX_PAYMENT_MINOR } from "./payments.server";
import { getGeneralSettings } from "./settings.server";
import { publicOrigin } from "./site.server";

type InvoiceLine = { description: string; quantity: number; unitPriceMinor: number };

const MAX_LINES = 50;

/**
 * Line items from the editor's repeated inputs (itemDescription / itemQuantity / itemPrice, in
 * order). Fully empty rows are skipped; anything half-filled or invalid is an error.
 */
export function readLines(form: FormData): InvoiceLine[] | null {
  const descriptions = form.getAll("itemDescription").map((v) => String(v).trim());
  const quantities = form.getAll("itemQuantity");
  const prices = form.getAll("itemPrice");
  const lines: InvoiceLine[] = [];
  for (let i = 0; i < descriptions.length; i++) {
    const description = descriptions[i];
    const qty = String(quantities[i] ?? "").trim();
    const price = takaToMinor(prices[i] ?? null);
    // A row with no description and no price is an unused "Add line" (its quantity starts at 1): skip it.
    if (!description && price == null) continue;
    const quantity = Number(qty);
    if (!description || description.length > 200 || !Number.isInteger(quantity) || quantity < 1 || quantity > 100_000 || price == null || Number.isNaN(price) || price > MAX_PAYMENT_MINOR) return null;
    lines.push({ description, quantity, unitPriceMinor: price });
  }
  if (!lines.length || lines.length > MAX_LINES) return null;
  return lines.reduce((sum, l) => sum + l.quantity * l.unitPriceMinor, 0) <= MAX_PAYMENT_MINOR ? lines : null;
}

function totals(lines: InvoiceLine[], discountMinor: number) {
  const subtotalMinor = lines.reduce((sum, l) => sum + l.quantity * l.unitPriceMinor, 0);
  return { subtotalMinor, discountMinor, totalMinor: Math.max(0, subtotalMinor - discountMinor) };
}

type InvoiceFields = {
  customerName: string;
  customerPhone: string | null;
  customerEmail: string | null;
  customerAddress: string;
  locale: Locale;
  issueDate: Date;
  dueDate: Date | null;
  discountMinor: number;
  note: string;
};

/** A new draft. Numbers run from the invoice's sequence with the prefix from Settings (INV-0001). */
export async function createInvoice(fields: InvoiceFields, lines: InvoiceLine[], createdById: string) {
  const prefix = (await getGeneralSettings()).invoicePrefix || "INV-";
  const publicId = randomBytes(12).toString("base64url");
  return db.$transaction(async (tx) => {
    const invoice = await tx.invoice.create({
      data: {
        ...fields,
        ...totals(lines, fields.discountMinor),
        publicId,
        number: `pending-${publicId}`,
        createdById,
        items: { create: lines.map((l, i) => ({ ...l, sortOrder: i })) },
      },
    });
    return tx.invoice.update({ where: { id: invoice.id }, data: { number: `${prefix}${String(invoice.seq).padStart(4, "0")}` } });
  });
}

/**
 * Save changes to a draft or open invoice (`issue` opens a draft). If the total changed, payment
 * tries for the old total are closed. False when it was paid or voided meanwhile: nothing changes.
 */
export async function updateInvoice(invoice: Invoice, fields: InvoiceFields, lines: InvoiceLine[], issue: boolean) {
  const sums = totals(lines, fields.discountMinor);
  const saved = await db.$transaction(async (tx) => {
    const updated = await tx.invoice.updateMany({ where: { id: invoice.id, status: { in: ["DRAFT", "OPEN"] } }, data: { ...fields, ...sums, ...(issue ? { status: "OPEN" as const } : {}) } });
    if (!updated.count) return false;
    await tx.invoiceItem.deleteMany({ where: { invoiceId: invoice.id } });
    await tx.invoiceItem.createMany({ data: lines.map((l, i) => ({ ...l, invoiceId: invoice.id, sortOrder: i })) });
    return true;
  });
  if (!saved) return false;
  if (sums.totalMinor !== invoice.totalMinor) await closeOpenTries({ invoiceId: invoice.id });
  return true;
}

export function invoiceUrl(invoice: Pick<Invoice, "publicId" | "locale">, request?: Request) {
  return `${publicOrigin(request)}${localizePath(`/invoice/${invoice.publicId}`, invoice.locale as Locale)}`;
}

/**
 * The payment for "Pay now": one whose proof is being checked (the payer lands on its status), else
 * the invoice's still-open one for the same total, else a new one.
 */
export async function paymentForInvoice(invoice: Invoice, locale: Locale, request: Request) {
  const open = await db.payment.findFirst({
    where: {
      invoiceId: invoice.id,
      amountMinor: invoice.totalMinor,
      OR: [{ status: "REVIEW" }, { status: "PENDING", expiresAt: { gt: new Date() } }],
    },
    orderBy: [{ status: "desc" }, { createdAt: "desc" }],
  });
  if (open) return open;
  const page = `${publicOrigin(request)}${localizePath(`/invoice/${invoice.publicId}`, locale)}`;
  return createPayment({
    amountMinor: invoice.totalMinor,
    description: invoice.number,
    customerName: invoice.customerName,
    customerPhone: invoice.customerPhone,
    customerEmail: invoice.customerEmail,
    invoiceId: invoice.id,
    locale,
    successUrl: page,
    cancelUrl: page,
  });
}
