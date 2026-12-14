import { clsx } from "clsx";
import { Link, useSearchParams } from "react-router";
import type { Route } from "./+types/invoices";
import { AddButton, EmptyRow, invoiceTone, PageHeader, Pager, Pill, SearchBox, Table } from "~/components/admin/ui";
import type { Prisma } from "~/generated/prisma/client";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatDate, formatPrice } from "~/lib/format";
import { getDictionary } from "~/lib/i18n";
import { pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { useSystemTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

const PAGE_SIZE = 50;
const TABS = ["", "DRAFT", "OPEN", "overdue", "PAID", "VOID"] as const;

export async function loader({ request, params, url }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const tab = url.searchParams.get("status") ?? "";
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const where: Prisma.InvoiceWhereInput = {
    ...(tab === "overdue" ? { status: "OPEN", dueDate: { lt: new Date() } } : tab === "DRAFT" || tab === "OPEN" || tab === "PAID" || tab === "VOID" ? { status: tab } : {}),
    ...(q
      ? {
          OR: [
            { number: { contains: q, mode: "insensitive" } },
            { customerName: { contains: q, mode: "insensitive" } },
            { customerEmail: { contains: q, mode: "insensitive" } },
            { customerPhone: { contains: q.replace(/\D/g, "").replace(/^0?88/, "") || q } },
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.invoice.findMany({ where, orderBy: { seq: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.invoice.count({ where }),
  ]);
  const now = Date.now();
  return {
    locale,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    invoices: rows.map((i) => ({
      id: i.id,
      number: i.number,
      customer: i.customerName,
      issueDate: i.issueDate.toISOString(),
      dueDate: i.dueDate?.toISOString() ?? null,
      totalMinor: i.totalMinor,
      status: i.status,
      overdue: i.status === "OPEN" && Boolean(i.dueDate && i.dueDate.getTime() < now),
    })),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => pageMeta(loaderData?.locale, getDictionary(loaderData?.locale ?? "bn").admin.nav.invoices);

export default function Invoices({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const calendarZone = useSystemTimeZone();
  const lp = useLocalePath();
  const v = t.admin.invoices;
  const [params] = useSearchParams();
  const status = params.get("status") ?? "";
  const label: Record<(typeof TABS)[number], string> = { "": v.all, DRAFT: v.statuses.DRAFT, OPEN: v.statuses.OPEN, overdue: v.overdue, PAID: v.statuses.PAID, VOID: v.statuses.VOID };
  return (
    <div>
      <PageHeader title={t.admin.nav.invoices} description={v.hint} actions={<AddButton to="/admin/invoices/new">{v.new}</AddButton>} />
      <nav className="mb-sm flex flex-wrap gap-xs" aria-label={t.admin.crud.status}>
        {TABS.map((key) => (
          <Link
            key={key}
            to={lp(key ? `/admin/invoices?status=${key}` : "/admin/invoices")}
            className={clsx(
              "inline-flex h-9 items-center rounded-pill border px-md text-caption font-semibold",
              status === key ? "border-ink bg-ink text-on-dark" : "border-hairline bg-canvas text-ink hover:bg-surface-soft",
            )}
          >
            {label[key]}
          </Link>
        ))}
      </nav>
      <SearchBox>{status ? <input type="hidden" name="status" value={status} /> : null}</SearchBox>
      <Table>
        <thead>
          <tr>
            <th>{v.number}</th>
            <th>{v.customer}</th>
            <th>{v.issued}</th>
            <th>{v.due}</th>
            <th>{v.total}</th>
            <th>{t.admin.crud.status}</th>
          </tr>
        </thead>
        <tbody>
          {loaderData.invoices.map((x) => (
            <tr key={x.id} className="hover:bg-surface-soft">
              <td>
                <Link to={lp(`/admin/invoices/${x.id}`)} className="text-code font-semibold text-ink hover:underline">
                  {x.number}
                </Link>
              </td>
              <td>{x.customer}</td>
              <td className="whitespace-nowrap">{formatDate(x.issueDate, locale, calendarZone)}</td>
              <td className={clsx("whitespace-nowrap", x.overdue && "text-error")}>{x.dueDate ? formatDate(x.dueDate, locale, calendarZone) : "—"}</td>
              <td className="whitespace-nowrap font-semibold text-ink">{formatPrice(x.totalMinor, locale)}</td>
              <td>
                <Pill className={x.overdue ? "bg-error-soft text-error" : invoiceTone[x.status]}>{x.overdue ? v.overdue : v.statuses[x.status]}</Pill>
              </td>
            </tr>
          ))}
          {!loaderData.invoices.length ? <EmptyRow colSpan={6}>{v.empty}</EmptyRow> : null}
        </tbody>
      </Table>
      <Pager page={loaderData.page} pages={loaderData.pages} />
    </div>
  );
}
