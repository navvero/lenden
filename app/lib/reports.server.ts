import type { Prisma } from "~/generated/prisma/client";
import { dhakaDateKey } from "./format";
import { SOURCES, type Source } from "./reports";

export { SOURCES, sourceOf, type Source } from "./reports";


const SOURCE_WHERE: Record<Source, Prisma.PaymentWhereInput> = {
  api: { appId: { not: null } },
  link: { linkId: { not: null } },
  invoice: { invoiceId: { not: null } },
  manual: { appId: null, linkId: null, invoiceId: null },
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;

type ReportFilters = { from: string; to: string; wallet: string; source: Source | "" };

/**
 * Filters from the query string: from/to are Bangladesh dates (YYYY-MM-DD, inclusive), defaulting
 * to this month so far. The range is kept to a year at most.
 */
export function readFilters(url: URL): ReportFilters & { start: Date; end: Date } {
  const now = new Date();
  const today = dhakaDateKey(now);
  let from = url.searchParams.get("from") ?? "";
  let to = url.searchParams.get("to") ?? "";
  if (!DAY.test(to) || to > today) to = today;
  if (!DAY.test(from) || from > to) from = `${to.slice(0, 8)}01`;
  let start = new Date(`${from}T00:00:00+06:00`);
  const end = new Date(new Date(`${to}T00:00:00+06:00`).getTime() + 86400000);
  if ((end.getTime() - start.getTime()) / 86400000 > MAX_DAYS) {
    start = new Date(end.getTime() - MAX_DAYS * 86400000);
    from = dhakaDateKey(start);
  }
  const source = (SOURCES as readonly string[]).includes(url.searchParams.get("source") ?? "") ? (url.searchParams.get("source") as Source) : "";
  return { from, to, wallet: url.searchParams.get("wallet") ?? "", source, start, end };
}

/** Paid payments in the range, narrowed by wallet and source. */
export function paidWhere(f: ReportFilters & { start: Date; end: Date }): Prisma.PaymentWhereInput {
  return {
    status: "PAID",
    paidAt: { gte: f.start, lt: f.end },
    ...(f.wallet ? { walletId: f.wallet } : {}),
    ...(f.source ? SOURCE_WHERE[f.source] : {}),
  };
}

/** A CSV cell: quoted when needed; formula-looking text is prefixed so spreadsheets don't run it. */
function cell(value: unknown) {
  if (value == null) return "";
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV with a BOM so Excel opens Bangla text correctly. */
export function toCsv(header: string[], rows: unknown[][]) {
  return "\uFEFF" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
