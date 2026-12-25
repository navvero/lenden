import { MethodBadge } from "~/components/methods/MethodBadge";
import { shownTrxId } from "~/lib/sms-parser";
import { Link, useSearchParams } from "react-router";
import type { Route } from "./+types/payments";
import { AddButton, EmptyRow, PageHeader, Pager, paymentTone, Pill, SearchBox, Table, tabClass, tabsNav, tone } from "~/components/admin/ui";
import { ProviderBadge } from "~/components/wallet/ProviderBadge";
import type { Prisma } from "~/generated/prisma/client";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { isWaiting, waitingWhere } from "~/lib/payment-state";
import { formatDateTime, formatPrice } from "~/lib/format";
import { metaT, pageMeta } from "~/lib/meta";
import { expireStalePayments } from "~/lib/payments.server";
import { asciiDigits, phoneSearch } from "~/lib/phone";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

const PAGE_SIZE = 50;
const TABS = ["", "waiting", "REVIEW", "smart", "PENDING", "PAID", "REFUNDED", "EXPIRED", "CANCELLED"] as const;

export async function loader({ request, params, url }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  await expireStalePayments();
  const q = url.searchParams.get("q")?.trim() ?? "";
  const tab = url.searchParams.get("status") ?? "";
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const digits = phoneSearch(q);
  const where: Prisma.PaymentWhereInput = {
    ...(tab === "waiting"
      ? waitingWhere
      : tab === "smart"
        ? { status: "PAID", awaitingSms: true }
        : tab === "PENDING" || tab === "REVIEW" || tab === "PAID" || tab === "REFUNDED" || tab === "EXPIRED" || tab === "CANCELLED" ? { status: tab } : {}),
    ...(q
      ? {
          OR: [
            { publicId: q },
            { externalId: q },
            { trxId: { contains: asciiDigits(q).toUpperCase() } },
            { submittedTrxId: { contains: asciiDigits(q).toUpperCase() } },
            ...(digits.length >= 4 ? [{ submittedPayer: { contains: digits } }] : []),
            { description: { contains: q, mode: "insensitive" } },
            { customerName: { contains: q, mode: "insensitive" } },
            { customerEmail: { contains: q, mode: "insensitive" } },
            ...(digits.length >= 4 ? [{ customerPhone: { contains: digits } }, { payerNumber: { contains: digits } }] : []),
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.payment.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE, include: { wallet: { select: { provider: true, label: true, logoUrl: true } }, method: { select: { kind: true, label: true, logoUrl: true } }, app: { select: { name: true } } } }),
    db.payment.count({ where }),
  ]);
  return {
    locale,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    payments: rows.map((p) => ({
      id: p.id,
      createdAt: p.createdAt.toISOString(),
      description: p.description,
      customer: [p.app?.name, p.customerName || p.customerPhone || p.customerEmail].filter(Boolean).join(" · "),
      amountMinor: p.amountMinor,
      status: p.status,
      waiting: isWaiting(p),
      awaitingSms: p.status === "PAID" && p.awaitingSms,
      trxId: shownTrxId(p.trxId) ?? p.submittedTrxId,
      wallet: p.wallet,
      method: p.method,
    })),
  };
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.nav.payments);

export default function Payments({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const p = t.admin.payments;
  const [params] = useSearchParams();
  const status = params.get("status") ?? "";
  const label: Record<(typeof TABS)[number], string> = { "": p.all, waiting: p.waiting, REVIEW: p.statuses.REVIEW, smart: p.awaitingSms, PENDING: p.statuses.PENDING, PAID: p.statuses.PAID, REFUNDED: p.statuses.REFUNDED, EXPIRED: p.statuses.EXPIRED, CANCELLED: p.statuses.CANCELLED };
  return (
    <div>
      <PageHeader title={t.admin.nav.payments} description={p.hint} actions={<AddButton to="/admin/payments/new">{p.new}</AddButton>} />
      <nav className={tabsNav} aria-label={t.admin.crud.status}>
        {TABS.map((key) => (
          <Link
            key={key}
            to={lp(key ? `/admin/payments?status=${key}` : "/admin/payments")}
            className={tabClass(status === key)}
          >
            {label[key]}
          </Link>
        ))}
      </nav>
      <SearchBox>{status ? <input type="hidden" name="status" value={status} /> : null}</SearchBox>
      <Table>
        <thead>
          <tr>
            <th>{p.created}</th>
            <th>{p.for}</th>
            <th>{p.amount}</th>
            <th>{p.wallet}</th>
            <th>TrxID</th>
            <th>{t.admin.crud.status}</th>
          </tr>
        </thead>
        <tbody>
          {loaderData.payments.map((x) => (
            <tr key={x.id} className="hover:bg-surface-soft">
              <td className="whitespace-nowrap">
                <Link to={lp(`/admin/payments/${x.id}`)} className="font-semibold text-ink hover:underline">
                  {formatDateTime(x.createdAt, locale, timeZone)}
                </Link>
              </td>
              <td>
                <span className="block text-ink">{x.description || "—"}</span>
                {x.customer ? <span className="block text-caption text-muted">{x.customer}</span> : null}
              </td>
              <td className="whitespace-nowrap font-semibold text-ink">{formatPrice(x.amountMinor, locale)}</td>
              <td>
                {x.wallet ? (
                  <span className="flex items-center gap-xs">
                    <ProviderBadge provider={x.wallet.provider} logoUrl={x.wallet.logoUrl} size="sm" />
                    <span className="text-body-sm">{x.wallet.label}</span>
                  </span>
                ) : x.method ? (
                  <span className="flex items-center gap-xs">
                    <MethodBadge kind={x.method.kind} logoUrl={x.method.logoUrl} label={x.method.label} size="sm" />
                    <span className="text-body-sm">{x.method.label}</span>
                  </span>
                ) : (
                  "—"
                )}
              </td>
              <td className="text-code">{x.trxId ?? "—"}</td>
              <td>
                <Pill className={x.waiting ? tone.wait : x.awaitingSms ? tone.act : paymentTone[x.status]}>
                  {x.waiting ? p.waiting : x.awaitingSms ? p.awaitingSms : p.statuses[x.status]}
                </Pill>
              </td>
            </tr>
          ))}
          {!loaderData.payments.length ? <EmptyRow colSpan={6}>{p.empty}</EmptyRow> : null}
        </tbody>
      </Table>
      <Pager page={loaderData.page} pages={loaderData.pages} />
    </div>
  );
}
