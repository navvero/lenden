import { Link } from "react-router";
import type { Route } from "./+types/wallets";
import { AddButton, EmptyRow, PageHeader, RowActions, StatusPill, Table } from "~/components/admin/ui";
import { OnlineDot, ProviderBadge } from "~/components/wallet/ProviderBadge";
import { requireAdmin } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatPrice } from "~/lib/format";
import { systemTimeZone } from "~/lib/settings.server";
import { dayStart } from "~/lib/timezone";
import { getDictionary } from "~/lib/i18n";
import { pageMeta } from "~/lib/meta";
import { formatPhone } from "~/lib/phone";
import { requireLocale } from "~/lib/route.server";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { isOnline, PROVIDER_NAMES } from "~/lib/wallets";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  const [wallets, today] = await Promise.all([
    db.wallet.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], include: { device: { select: { name: true, lastSeenAt: true } } } }),
    db.walletSms.groupBy({ by: ["walletId"], where: { status: "PARSED", receivedAt: { gte: dayStart(new Date(), await systemTimeZone()) } }, _sum: { amountMinor: true } }),
  ]);
  const todayBy = new Map(today.map((r) => [r.walletId, r._sum.amountMinor ?? 0]));
  return {
    locale,
    wallets: wallets.map((w) => ({
      id: w.id,
      provider: w.provider,
      type: w.type,
      number: w.number,
      label: w.label,
      logoUrl: w.logoUrl,
      isActive: w.isActive,
      device: w.device ? { name: w.device.name, online: isOnline(w.device.lastSeenAt) } : null,
      todayMinor: todayBy.get(w.id) ?? 0,
    })),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => pageMeta(loaderData?.locale, getDictionary(loaderData?.locale ?? "bn").admin.nav.wallets);

export default function Wallets({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const lp = useLocalePath();
  const w = t.admin.wallets;
  return (
    <div>
      <PageHeader title={t.admin.nav.wallets} description={w.hint} actions={<AddButton to="/admin/wallets/new">{w.new}</AddButton>} />
      <Table>
        <thead>
          <tr>
            <th>{w.wallet}</th>
            <th>{w.number}</th>
            <th>{w.device}</th>
            <th>{w.today}</th>
            <th>{t.admin.crud.status}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {loaderData.wallets.map((x) => (
            <tr key={x.id} className="hover:bg-surface-soft">
              <td>
                <Link to={lp(`/admin/wallets/${x.id}`)} className="flex items-center gap-sm">
                  <ProviderBadge provider={x.provider} logoUrl={x.logoUrl} size="sm" />
                  <span>
                    <span className="block font-semibold text-ink hover:underline">{x.label}</span>
                    <span className="block text-caption text-muted">
                      {PROVIDER_NAMES[x.provider]} · {w.types[x.type]}
                    </span>
                  </span>
                </Link>
              </td>
              <td className="whitespace-nowrap text-code">{formatPhone(x.number)}</td>
              <td>{x.device ? <OnlineDot online={x.device.online} label={x.device.name} /> : <span className="text-caption text-accent">{w.noDevice}</span>}</td>
              <td className="whitespace-nowrap">{formatPrice(x.todayMinor, locale)}</td>
              <td>
                <StatusPill active={x.isActive} />
              </td>
              <td>
                <RowActions editTo={`/admin/wallets/${x.id}`} />
              </td>
            </tr>
          ))}
          {!loaderData.wallets.length ? <EmptyRow colSpan={6}>{w.empty}</EmptyRow> : null}
        </tbody>
      </Table>
    </div>
  );
}
