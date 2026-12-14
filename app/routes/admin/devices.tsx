import { Link } from "react-router";
import type { Route } from "./+types/devices";
import { AddButton, EmptyRow, PageHeader, Pill, RowActions, Table } from "~/components/admin/ui";
import { OnlineDot } from "~/components/wallet/ProviderBadge";
import { requireAdmin } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatNumber, formatDateTime } from "~/lib/format";
import { getDictionary } from "~/lib/i18n";
import { pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { isOnline, PROVIDER_NAMES } from "~/lib/wallets";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  const devices = await db.device.findMany({ orderBy: { createdAt: "asc" }, include: { wallets: { select: { provider: true, label: true } } } });
  return {
    locale,
    devices: devices.map((d) => ({
      id: d.id,
      name: d.name,
      paired: Boolean(d.keyHash),
      isActive: d.isActive,
      online: isOnline(d.lastSeenAt),
      lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
      battery: d.battery,
      wallets: d.wallets.map((w) => `${PROVIDER_NAMES[w.provider]} · ${w.label}`),
    })),
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => pageMeta(loaderData?.locale, getDictionary(loaderData?.locale ?? "bn").admin.nav.devices);

export default function Devices({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const d = t.admin.devices;
  return (
    <div>
      <PageHeader title={t.admin.nav.devices} description={d.hint} actions={<AddButton to="/admin/devices/new">{d.new}</AddButton>} />
      <Table>
        <thead>
          <tr>
            <th>{d.name}</th>
            <th>{d.status}</th>
            <th>{d.lastSeen}</th>
            <th>{d.battery}</th>
            <th>{d.wallets}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {loaderData.devices.map((x) => (
            <tr key={x.id} className="hover:bg-surface-soft">
              <td>
                <Link to={lp(`/admin/devices/${x.id}`)} className="font-semibold text-ink hover:underline">
                  {x.name}
                </Link>
                {!x.isActive ? <Pill className="ml-xs bg-surface-card text-muted">{t.admin.inactive}</Pill> : null}
              </td>
              <td>{x.paired ? <OnlineDot online={x.online} label={x.online ? d.online : d.offline} /> : <Pill className="bg-accent-soft text-ink">{d.notPaired}</Pill>}</td>
              <td className="whitespace-nowrap">{x.lastSeenAt ? formatDateTime(x.lastSeenAt, locale, timeZone) : "—"}</td>
              <td>{x.battery != null ? `${formatNumber(x.battery, locale)}%` : "—"}</td>
              <td className="text-caption">{x.wallets.length ? x.wallets.join(", ") : <span className="text-accent">{d.noWallets}</span>}</td>
              <td>
                <RowActions editTo={`/admin/devices/${x.id}`} />
              </td>
            </tr>
          ))}
          {!loaderData.devices.length ? <EmptyRow colSpan={6}>{d.empty}</EmptyRow> : null}
        </tbody>
      </Table>
    </div>
  );
}
