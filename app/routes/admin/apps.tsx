import { clsx } from "clsx";
import { BookOpen, ShoppingBag, ShoppingCart } from "lucide-react";
import { Link } from "react-router";
import type { Route } from "./+types/apps";
import { AddButton, EmptyRow, PageHeader, Pill, RowActions, smallBtn, StatusPill, Table, tone } from "~/components/admin/ui";
import { requireAdmin } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatDateTime, formatNumber } from "~/lib/format";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  const [apps, failed] = await Promise.all([
    db.app.findMany({ orderBy: { createdAt: "asc" }, include: { _count: { select: { payments: true } } } }),
    db.webhookDelivery.groupBy({ by: ["appId"], where: { status: "FAILED" }, _count: true }),
  ]);
  const failedBy = new Map(failed.map((f) => [f.appId, f._count]));
  return {
    locale,
    apps: apps.map((a) => ({
      id: a.id,
      name: a.name,
      logoUrl: a.logoUrl,
      keyPrefix: a.keyPrefix,
      webhookHost: a.webhookUrl ? new URL(a.webhookUrl).host : null,
      lastUsedAt: a.lastUsedAt?.toISOString() ?? null,
      payments: a._count.payments,
      failed: failedBy.get(a.id) ?? 0,
      isActive: a.isActive,
    })),
  };
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.nav.apps);

export default function Apps({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const a = t.admin.apps;
  return (
    <div>
      <PageHeader
        title={t.admin.nav.apps}
        description={a.hint}
        actions={
          <>
            <Link to={lp("/admin/api-docs")} className={`${smallBtn} h-10`}>
              <BookOpen className="size-4" /> {a.docs}
            </Link>
            <Link to={`${lp("/admin/api-docs")}#woocommerce`} className={`${smallBtn} h-10`}>
              <ShoppingCart className="size-4" /> {a.woo}
            </Link>
            <Link to={`${lp("/admin/api-docs")}#shopify`} className={`${smallBtn} h-10`}>
              <ShoppingBag className="size-4" /> {a.shopify}
            </Link>
            <AddButton to="/admin/apps/new">{a.new}</AddButton>
          </>
        }
      />
      <Table>
        <thead>
          <tr>
            <th>{a.name}</th>
            <th>{a.key}</th>
            <th>{a.webhook}</th>
            <th>{a.lastUsed}</th>
            <th>{t.admin.nav.payments}</th>
            <th>{t.admin.crud.status}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {loaderData.apps.map((x) => (
            <tr key={x.id} className="hover:bg-surface-soft">
              <td>
                <Link to={lp(`/admin/apps/${x.id}`)} className="flex items-center gap-sm font-semibold text-ink hover:underline">
                  {x.logoUrl ? <img src={x.logoUrl} alt="" className="size-7 rounded-md border border-hairline object-contain" /> : null}
                  {x.name}
                </Link>
              </td>
              <td className="text-code">{x.keyPrefix ? `${x.keyPrefix}…` : <span className="font-sans text-caption text-warning-ink">{a.noKey}</span>}</td>
              <td>
                {x.webhookHost ? <span className="text-caption">{x.webhookHost}</span> : <span className="text-caption text-muted">—</span>}
                {x.failed ? <Pill className={clsx("ml-xs", tone.bad)}>{formatNumber(x.failed, locale)} {a.failed}</Pill> : null}
              </td>
              <td className="whitespace-nowrap">{x.lastUsedAt ? formatDateTime(x.lastUsedAt, locale, timeZone) : "—"}</td>
              <td>{formatNumber(x.payments, locale)}</td>
              <td>
                <StatusPill active={x.isActive} />
              </td>
              <td>
                <RowActions editTo={`/admin/apps/${x.id}`} />
              </td>
            </tr>
          ))}
          {!loaderData.apps.length ? <EmptyRow colSpan={7}>{a.empty}</EmptyRow> : null}
        </tbody>
      </Table>
    </div>
  );
}
