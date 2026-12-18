import type { Route } from "./+types/reports-export";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { paidWhere, readFilters, sourceOf, toCsv } from "~/lib/reports.server";
import { requireLocale } from "~/lib/route.server";
import { systemTimeZone } from "~/lib/settings.server";
import { nationalPart } from "~/lib/phone";
import { providerSlug } from "~/lib/wallets";
import { shownTrxId } from "~/lib/sms-parser";

const taka = (minor: number | null) => (minor == null ? "" : (minor / 100).toFixed(2));
/** "+8801712345678" → "01712-345678": the local form, kept as text by spreadsheets. */
const phone = (value: string | null | undefined) => {
  if (!value) return "";
  const n = nationalPart(value);
  return `0${n.slice(0, 4)}-${n.slice(4)}`;
};

/**
 * CSV downloads for the Reports filters: `type=payments` (paid payments in the range) or
 * `type=sms` (money-received SMS in the range, with the payment each one paid).
 */
export async function loader({ request, params, url }: Route.LoaderArgs) {
  requireLocale(params);
  await requireStaff(request);
  const f = readFilters(url, await systemTimeZone());
  const type = url.searchParams.get("type") === "sms" ? "sms" : "payments";
  let csv: string;
  if (type === "payments") {
    const rows = await db.payment.findMany({
      where: paidWhere(f),
      orderBy: { paidAt: "asc" },
      include: { wallet: true, method: { select: { label: true } }, app: { select: { name: true } }, link: { select: { title: true } }, invoice: { select: { number: true } } },
    });
    csv = toCsv(
      ["paid_at", "created_at", "payment_id", "amount", "fee", "received", "refunded", "description", "source", "app", "external_id", "link", "invoice", "provider", "wallet", "wallet_number", "bank_or_qr", "trx_id", "payer_number", "customer_name", "customer_phone", "customer_email"],
      rows.map((p) => [
        p.paidAt,
        p.createdAt,
        p.publicId,
        taka(p.amountMinor),
        taka(p.feeMinor),
        taka(p.paidAmountMinor ?? p.amountMinor + p.feeMinor),
        taka(p.refundedMinor),
        p.description,
        sourceOf(p),
        p.app?.name,
        p.externalId,
        p.link?.title,
        p.invoice?.number,
        p.wallet ? providerSlug(p.wallet.provider) : null,
        p.wallet?.label,
        phone(p.wallet?.number),
        p.method?.label,
        p.trxId,
        phone(p.payerNumber),
        p.customerName,
        phone(p.customerPhone),
        p.customerEmail,
      ]),
    );
  } else {
    const rows = await db.walletSms.findMany({
      where: { status: "PARSED", receivedAt: { gte: f.start, lt: f.end }, ...(f.wallet ? { walletId: f.wallet } : {}) },
      orderBy: { receivedAt: "asc" },
      include: { wallet: true, method: { select: { label: true } }, payment: { select: { publicId: true } } },
    });
    csv = toCsv(
      ["received_at", "provider", "wallet", "bank_or_qr", "sender", "amount", "trx_id", "payer_number", "balance", "payment_id", "sms"],
      rows.map((s) => [s.receivedAt, s.provider?.toLowerCase(), s.wallet?.label, s.method?.label, s.sender, taka(s.amountMinor), shownTrxId(s.trxId), phone(s.payerNumber), taka(s.balanceMinor), s.payment?.publicId, s.body]),
    );
  }
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${type}-${f.from}-to-${f.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
