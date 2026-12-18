import { Download, Upload } from "lucide-react";
import { data, Form, Link } from "react-router";
import type { Route } from "./+types/customers";
import { AddButton, EmptyRow, FormError, PageHeader, Pager, Panel, SearchBox, smallBtn, Table } from "~/components/admin/ui";
import type { Prisma } from "~/generated/prisma/client";
import { okToast, requireAdmin, requireStaff } from "~/lib/admin.server";
import { IMPORT_MAX_ROWS, importCustomers, paidTotals } from "~/lib/customers.server";
import { db } from "~/lib/db.server";
import { formatNumber, formatPrice } from "~/lib/format";
import { getDictionary, interpolate } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { formatPhone } from "~/lib/phone";
import { requireLocale } from "~/lib/route.server";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

const PAGE_SIZE = 50;
const IMPORT_MAX_BYTES = 2 * 1024 * 1024;

export async function loader({ request, params, url }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const user = await requireStaff(request);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const digits = q.replace(/\D/g, "").replace(/^0?88/, "");
  const where: Prisma.CustomerWhereInput = q
    ? {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { email: { contains: q.toLowerCase() } },
          ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : []),
        ],
      }
    : {};
  const [rows, total] = await Promise.all([
    db.customer.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.customer.count({ where }),
  ]);
  const paidBy = await paidTotals(rows.map((c) => c.id));
  return {
    locale,
    isAdmin: user.role === "ADMIN",
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    total,
    customers: rows.map((c) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email, paid: paidBy.get(c.id) ?? { count: 0, amountMinor: 0 } })),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const c = t.admin.customers;
  await requireAdmin(request);
  const file = (await request.formData()).get("file");
  if (!(file instanceof File) || !file.size) return data({ error: c.importNoFile }, { status: 400 });
  if (file.size > IMPORT_MAX_BYTES) return data({ error: c.importTooBig }, { status: 400 });
  const result = await importCustomers(await file.text());
  if (!result.ok) return data({ error: c.importBadHeader }, { status: 400 });
  const n = (value: number) => formatNumber(value, locale);
  const message = interpolate(c.imported, { created: n(result.created), updated: n(result.updated), skipped: n(result.skipped) });
  // Rows past the limit are not read: say so instead of dropping them quietly.
  return okToast(request, result.truncated ? `${message} ${interpolate(c.importTruncated, { max: n(IMPORT_MAX_ROWS) })}` : message, { error: null as string | null });
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.nav.customers);

export default function Customers({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const lp = useLocalePath();
  const c = t.admin.customers;
  return (
    <div>
      <PageHeader
        title={t.admin.nav.customers}
        description={interpolate(c.hint, { count: formatNumber(loaderData.total, locale) })}
        actions={
          <div className="flex flex-wrap gap-xs">
            {loaderData.isAdmin ? (
              <a href={lp("/admin/customers/export")} className={smallBtn} download>
                <Download className="size-3.5" /> {c.export}
              </a>
            ) : null}
            <AddButton to="/admin/customers/new">{c.new}</AddButton>
          </div>
        }
      />
      <FormError message={actionData?.error} />
      <SearchBox />
      <Table>
        <thead>
          <tr>
            <th>{c.customer}</th>
            <th>{c.phone}</th>
            <th>{c.email}</th>
            <th>{c.paid}</th>
          </tr>
        </thead>
        <tbody>
          {loaderData.customers.map((x) => (
            <tr key={x.id} className="hover:bg-surface-soft">
              <td>
                <Link to={lp(`/admin/customers/${x.id}`)} className="font-semibold text-ink hover:underline">
                  {x.name || <span className="font-normal text-muted">{c.noName}</span>}
                </Link>
              </td>
              <td className="whitespace-nowrap text-code">{x.phone ? formatPhone(x.phone, locale) : "—"}</td>
              <td className="text-body-sm">{x.email ?? "—"}</td>
              <td className="whitespace-nowrap">
                {formatPrice(x.paid.amountMinor, locale)}
                <span className="block text-caption text-muted">{interpolate(c.payments, { count: formatNumber(x.paid.count, locale) })}</span>
              </td>
            </tr>
          ))}
          {!loaderData.customers.length ? <EmptyRow colSpan={4}>{c.empty}</EmptyRow> : null}
        </tbody>
      </Table>
      <Pager page={loaderData.page} pages={loaderData.pages} />
      {loaderData.isAdmin ? (
        <Panel title={c.importTitle} className="mt-lg">
          <p className="mb-sm text-body-sm text-muted">{c.importHint}</p>
          <Form method="post" encType="multipart/form-data" className="flex flex-col gap-sm sm:flex-row sm:items-center">
            <input
              type="file"
              name="file"
              accept=".csv,text/csv"
              required
              className="min-w-0 flex-1 rounded-md border border-dashed border-hairline bg-canvas p-xs text-body-sm text-ink file:mr-sm file:rounded-md file:border-0 file:bg-surface-card file:px-sm file:py-xxs file:text-caption file:font-semibold file:text-ink"
            />
            <button type="submit" className={smallBtn}>
              <Upload className="size-3.5" /> {c.import}
            </button>
          </Form>
        </Panel>
      ) : null}
    </div>
  );
}
