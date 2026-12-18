import { received } from "~/lib/stats.server";
import { Link } from "react-router";
import type { Route } from "./+types/links";
import { AddButton, EmptyRow, PageHeader, Pill, RowActions, Table, tone } from "~/components/admin/ui";
import { CopyButton } from "~/components/ui/CopyButton";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatNumber, formatPrice } from "~/lib/format";
import { linkStateFrom, linkUrl } from "~/lib/links.server";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  const links = await db.paymentLink.findMany({ orderBy: { createdAt: "desc" } });
  // Money in per link as everywhere else (`received()`: what arrived, fees included, minus refunds),
  // and its taken count for the single-use state, from one query.
  const taken = await db.payment.findMany({
    where: { linkId: { in: links.map((l) => l.id) }, status: { in: ["PAID", "REFUNDED"] } },
    select: { linkId: true, amountMinor: true, paidAmountMinor: true, feeMinor: true, refundedMinor: true },
  });
  const totals = new Map<string, { count: number; amountMinor: number }>();
  for (const p of taken) {
    const row = totals.get(p.linkId!) ?? { count: 0, amountMinor: 0 };
    row.count++;
    row.amountMinor += received(p);
    totals.set(p.linkId!, row);
  }
  return {
    locale,
    links: links.map((l) => ({
      id: l.id,
      title: l.title,
      url: linkUrl(l.slug, request),
      amountMinor: l.amountMinor,
      paidCount: totals.get(l.id)?.count ?? 0,
      paidMinor: totals.get(l.id)?.amountMinor ?? 0,
      state: linkStateFrom(l, totals.get(l.id)?.count ?? 0),
    })),
  };
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.nav.links);

export default function Links({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const lp = useLocalePath();
  const l = t.admin.links;
  return (
    <div>
      <PageHeader title={t.admin.nav.links} description={l.hint} actions={<AddButton to="/admin/links/new">{l.new}</AddButton>} />
      <Table>
        <thead>
          <tr>
            <th>{l.title}</th>
            <th>{l.amount}</th>
            <th>{l.paid}</th>
            <th>{t.admin.crud.status}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {loaderData.links.map((x) => (
            <tr key={x.id} className="hover:bg-surface-soft">
              <td>
                <Link to={lp(`/admin/links/${x.id}`)} className="font-semibold text-ink hover:underline">
                  {x.title}
                </Link>
                <div className="mt-xxs flex items-center gap-xs">
                  <span className="truncate text-code text-caption text-muted">{x.url.replace(/^https?:\/\//, "")}</span>
                  <CopyButton value={x.url} className="h-7 px-2" />
                </div>
              </td>
              <td className="whitespace-nowrap">{x.amountMinor != null ? formatPrice(x.amountMinor, locale) : l.payerChooses}</td>
              <td className="whitespace-nowrap">
                {formatNumber(x.paidCount, locale)} · {formatPrice(x.paidMinor, locale)}
              </td>
              <td>
                <Pill className={x.state === "open" ? tone.ok : tone.lapsed}>{l.states[x.state]}</Pill>
              </td>
              <td>
                <RowActions editTo={`/admin/links/${x.id}`} />
              </td>
            </tr>
          ))}
          {!loaderData.links.length ? <EmptyRow colSpan={5}>{l.empty}</EmptyRow> : null}
        </tbody>
      </Table>
    </div>
  );
}
