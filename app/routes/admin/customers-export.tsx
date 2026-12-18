import type { Route } from "./+types/customers-export";
import { requireAdmin } from "~/lib/admin.server";
import { paidTotals } from "~/lib/customers.server";
import { db } from "~/lib/db.server";
import { nationalPart } from "~/lib/phone";
import { toCsv } from "~/lib/reports.server";
import { requireLocale } from "~/lib/route.server";

/** Every customer as CSV (name, phone, email, note, created_at, paid_count, paid_total): the same columns the import reads. */
export async function loader({ request, params }: Route.LoaderArgs) {
  requireLocale(params);
  // Every customer's phone and email in one file: admins only, like the import.
  await requireAdmin(request);
  const [customers, paidBy] = await Promise.all([db.customer.findMany({ orderBy: { createdAt: "asc" } }), paidTotals()]);
  const csv = toCsv(
    ["name", "phone", "email", "note", "created_at", "paid_count", "paid_total"],
    customers.map((c) => {
      const p = paidBy.get(c.id);
      return [c.name, c.phone ? `0${nationalPart(c.phone)}` : "", c.email, c.note, c.createdAt, p?.count ?? 0, ((p?.amountMinor ?? 0) / 100).toFixed(2)];
    }),
  );
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="customers.csv"`, "Cache-Control": "no-store" },
  });
}
