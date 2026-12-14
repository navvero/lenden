import { clsx } from "clsx";
import { ArrowRight, CircleAlert, FileCheck2, MessageSquareWarning, ShieldAlert, Smartphone, TimerReset, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Route } from "./+types/dashboard";
import { DailyChart } from "~/components/admin/DailyChart";
import { EmptyRow, PageHeader, Panel, Table } from "~/components/admin/ui";
import { OnlineDot, ProviderBadge } from "~/components/wallet/ProviderBadge";
import { formatDateTime, formatNumber, formatPrice } from "~/lib/format";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { getDictionary, interpolate } from "~/lib/i18n";
import { pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { getGeneralSettings } from "~/lib/settings.server";
import { dashboardStats } from "~/lib/stats.server";
import { storageConfigured } from "~/lib/storage.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

/** Money in (today, 7 and 30 days), what needs a look, wallets, phones and setup. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const user = await requireStaff(request);
  const [general, wallets, devices, stats] = await Promise.all([
    getGeneralSettings(),
    db.wallet.count({ where: { isActive: true } }),
    db.device.count({ where: { isActive: true, keyHash: { not: null } } }),
    dashboardStats(),
  ]);
  return {
    locale,
    name: user.name.split(" ")[0],
    checks: {
      wallet: wallets > 0,
      device: devices > 0,
      business: Boolean(general.businessName),
      logo: Boolean(general.logoUrl),
      email: Boolean(general.email || process.env.ADMIN_NOTIFY_EMAIL?.trim()),
      smtp: Boolean(process.env.SMTP_HOST?.trim() && process.env.MAIL_FROM_EMAIL?.trim()),
      storage: storageConfigured(),
      cron: Boolean(process.env.CRON_SECRET?.trim()),
    },
    stats,
  };
}

export const meta: Route.MetaFunction = ({ loaderData }) => pageMeta(loaderData?.locale, getDictionary(loaderData?.locale ?? "bn").admin.nav.dashboard);

/** "1 payment" / "5 payments" (Bangla uses one form). */
function paymentCount(t: ReturnType<typeof useT>, n: number, locale: ReturnType<typeof useLocale>) {
  return interpolate(n === 1 ? t.admin.dashboard.paymentOne : t.admin.dashboard.payments, { count: formatNumber(n, locale) });
}

function Tile({ label, amountMinor, count }: { label: string; amountMinor: number; count: number }) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="rounded-xl border border-hairline bg-canvas p-lg">
      <p className="text-caption text-muted">{label}</p>
      <p className="mt-xxs text-amount text-ink">{formatPrice(amountMinor, locale)}</p>
      <p className="text-caption text-muted">{paymentCount(t, count, locale)}</p>
    </div>
  );
}

function Alert({ tone, icon, to, children }: { tone: "accent" | "error"; icon: ReactNode; to: string; children: ReactNode }) {
  const lp = useLocalePath();
  return (
    <Link
      to={lp(to)}
      className={clsx(
        "flex items-center gap-sm rounded-xl border p-md text-body-sm text-ink hover:shadow-subtle",
        tone === "accent" ? "border-accent/50 bg-accent-soft" : "border-error/40 bg-error-soft",
      )}
    >
      <span className={tone === "accent" ? "text-ink" : "text-error"}>{icon}</span>
      <span className="flex-1">{children}</span>
      <ArrowRight className="size-4 shrink-0" aria-hidden />
    </Link>
  );
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const d = t.admin.dashboard;
  const { checks, stats } = loaderData;
  const items: { ok: boolean; label: string; hint: string; to?: string }[] = [
    { ok: checks.wallet, label: d.checks.wallet, hint: d.checks.walletHint, to: "/admin/wallets/new" },
    { ok: checks.device, label: d.checks.device, hint: d.checks.deviceHint, to: "/admin/devices" },
    { ok: checks.business, label: d.checks.business, hint: d.checks.businessHint, to: "/admin/settings" },
    { ok: checks.logo, label: d.checks.logo, hint: d.checks.logoHint, to: "/admin/settings" },
    { ok: checks.email, label: d.checks.email, hint: d.checks.emailHint, to: "/admin/settings" },
    { ok: checks.smtp, label: d.checks.smtp, hint: d.checks.smtpHint },
    { ok: checks.storage, label: d.checks.storage, hint: d.checks.storageHint },
    { ok: checks.cron, label: d.checks.cron, hint: d.checks.cronHint },
  ];
  const done = items.filter((i) => i.ok).length;
  const offline = stats.devices.filter((x) => !x.online);
  const setup = (
    <Panel title={d.setupTitle} actions={<span className="text-caption text-muted">{interpolate(d.setupProgress, { done: formatNumber(done, locale), total: formatNumber(items.length, locale) })}</span>}>
      <ul className="divide-y divide-hairline-soft">
        {items
          .filter((item) => !item.ok)
          .map((item) => {
            const inner = (
              <>
                <CircleAlert className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-title-sm text-ink">{item.label}</span>
                  <span className="block text-caption text-muted">{item.hint}</span>
                </span>
              </>
            );
            return (
              <li key={item.label}>
                {item.to ? (
                  <Link to={lp(item.to)} className="-mx-sm flex items-start gap-sm rounded-md px-sm py-sm hover:bg-surface-soft">
                    {inner}
                  </Link>
                ) : (
                  <div className="flex items-start gap-sm py-sm">{inner}</div>
                )}
              </li>
            );
          })}
      </ul>
    </Panel>
  );

  return (
    <div>
      <PageHeader title={interpolate(d.hello, { name: loaderData.name })} description={d.intro} />
      <div className="grid gap-lg">
      {done < items.length ? setup : null}

      {stats.unmatched.count || stats.waiting || stats.held || stats.smartOpen || stats.review || offline.length ? (
        <div className="grid gap-sm">
          {offline.length ? (
            <Alert tone="error" icon={<Smartphone className="size-5" />} to="/admin/devices">
              {interpolate(d.offline, { names: offline.map((x) => x.name).join(", ") })}
            </Alert>
          ) : null}
          {stats.held ? (
            <Alert tone="error" icon={<ShieldAlert className="size-5" />} to="/admin/sms?status=held">
              {interpolate(d.held, { count: formatNumber(stats.held, locale) })}
            </Alert>
          ) : null}
          {stats.review ? (
            <Alert tone="accent" icon={<FileCheck2 className="size-5" />} to="/admin/payments?status=REVIEW">
              {interpolate(d.review, { count: formatNumber(stats.review, locale) })}
            </Alert>
          ) : null}
          {stats.smartOpen ? (
            <Alert tone="accent" icon={<Zap className="size-5" />} to="/admin/payments?status=smart">
              {interpolate(d.smartOpen, { count: formatNumber(stats.smartOpen, locale) })}
            </Alert>
          ) : null}
          {stats.waiting ? (
            <Alert tone="accent" icon={<TimerReset className="size-5" />} to="/admin/payments?status=waiting">
              {interpolate(d.waiting, { count: formatNumber(stats.waiting, locale) })}
            </Alert>
          ) : null}
          {stats.unmatched.count ? (
            <Alert tone="accent" icon={<MessageSquareWarning className="size-5" />} to="/admin/sms?status=unmatched">
              {interpolate(d.unmatched, { count: formatNumber(stats.unmatched.count, locale), amount: formatPrice(stats.unmatched.amountMinor, locale) })}
            </Alert>
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-md sm:grid-cols-3">
        <Tile label={d.today} {...stats.totals.today} />
        <Tile label={d.week} {...stats.totals.week} />
        <Tile label={d.month} {...stats.totals.month} />
      </div>

      <Panel title={d.chartTitle}>
        <DailyChart days={stats.days} locale={locale} label={d.chartTitle} countLabel={(n) => paymentCount(t, n, locale)} />
      </Panel>

      <div className="grid gap-lg lg:grid-cols-2">
        <Panel title={d.walletsTitle} actions={<Link to={lp("/admin/wallets")} className="text-caption text-primary underline underline-offset-4">{d.manage}</Link>}>
          {stats.wallets.length ? (
            <ul className="flex flex-col gap-sm">
              {stats.wallets.map((w) => (
                <li key={w.id} className="flex items-center gap-sm">
                  <ProviderBadge provider={w.provider} logoUrl={w.logoUrl} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-sm text-ink">{w.label}</span>
                    <span className="block text-caption text-muted">
                      {interpolate(d.walletToday, { amount: formatPrice(w.todayMinor, locale) })}
                      {w.dailyLimitMinor ? ` / ${formatPrice(w.dailyLimitMinor, locale)}` : ""}
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-title-sm text-ink">{formatPrice(w.month.amountMinor, locale)}</span>
                    <span className="block text-caption text-muted">{paymentCount(t, w.month.count, locale)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body-sm text-muted">{d.noWallets}</p>
          )}
          <p className="mt-sm text-caption text-muted">{d.walletsHint}</p>
        </Panel>
        <Panel title={d.phonesTitle} actions={<Link to={lp("/admin/devices")} className="text-caption text-primary underline underline-offset-4">{d.manage}</Link>}>
          {stats.devices.length ? (
            <ul className="flex flex-col gap-sm">
              {stats.devices.map((x) => (
                <li key={x.id} className="flex items-center justify-between gap-sm">
                  <OnlineDot online={x.online} label={x.name} />
                  <span className="text-caption text-muted">
                    {x.battery != null ? `${formatNumber(x.battery, locale)}% · ` : ""}
                    {x.lastSeenAt ? formatDateTime(x.lastSeenAt, locale, timeZone) : "—"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-body-sm text-muted">{d.noPhones}</p>
          )}
        </Panel>
      </div>

      <Panel title={d.recentTitle} actions={<Link to={lp("/admin/payments?status=PAID")} className="text-caption text-primary underline underline-offset-4">{d.all}</Link>}>
        <Table>
          <tbody>
            {stats.recent.map((p) => (
              <tr key={p.id} className="hover:bg-surface-soft">
                <td className="whitespace-nowrap">
                  <Link to={lp(`/admin/payments/${p.id}`)} className="font-semibold text-ink hover:underline">
                    {formatDateTime(p.paidAt, locale, timeZone)}
                  </Link>
                </td>
                <td>{p.description || "—"}</td>
                <td>
                  {p.wallet ? (
                    <span className="flex items-center gap-xs">
                      <ProviderBadge provider={p.wallet.provider} logoUrl={p.wallet.logoUrl} size="sm" /> {p.wallet.label}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="text-code">{p.trxId ?? "—"}</td>
                <td className="whitespace-nowrap text-right font-semibold text-ink">{formatPrice(p.amountMinor, locale)}</td>
              </tr>
            ))}
            {!stats.recent.length ? <EmptyRow colSpan={5}>{d.noPayments}</EmptyRow> : null}
          </tbody>
        </Table>
      </Panel>
      </div>
    </div>
  );
}
