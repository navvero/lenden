import { Link } from "react-router";
import type { Route } from "./+types/links";
import { AddButton, EmptyRow, PageHeader, Pill, RowActions, Table } from "~/components/admin/ui";
import { CopyButton } from "~/components/ui/CopyButton";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatNumber, formatPrice } from "~/lib/format";
import { getDictionary } from "~/lib/i18n";
import { linkState, linkUrl } from "~/lib/links.server";
import { pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  const links = await db.paymentLink.findMany({ orderBy: { createdAt: "desc" } });
  const paid = await db.payment.groupBy({ by: ["linkId"], where: { linkId: { in: links.map((l) => l.id) }, status: "PAID" }, _count: true, _sum: { amountMinor: true } });
  const paidBy = new Map(paid.map((p) => [p.linkId, p]));
  return {
    locale,
    links: await Promise.all(
      links.map(async (l) => ({
        id: l.id,
        title: l.title,
        url: linkUrl(l.slug, request),
        amountMinor: l.amountMinor,
        paidCount: paidBy.get(l.id)?._count ?? 0,
        paidMinor: paidBy.get(l.id)?._sum.amountMinor ?? 0,
        state: await linkState(l),
      })),
    ),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => pageMeta(loaderData?.locale, getDictionary(loaderData?.locale ?? "bn").admin.nav.links);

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
                <Pill className={x.state === "open" ? "bg-primary-soft text-primary" : "bg-surface-card text-muted"}>{l.states[x.state]}</Pill>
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
