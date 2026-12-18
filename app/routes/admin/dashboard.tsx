import { MethodBadge } from "~/components/methods/MethodBadge";
import { clsx } from "clsx";
import { ArrowRight, CircleAlert, CircleCheck, FileCheck2, MessageSquareWarning, ShieldAlert, Smartphone, TimerReset, Zap } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import type { Route } from "./+types/dashboard";
import { DailyChart } from "~/components/admin/DailyChart";
import { AddButton, EmptyRow, PageHeader, Panel, Table } from "~/components/admin/ui";
import { OnlineDot, ProviderBadge } from "~/components/wallet/ProviderBadge";
import { formatDateTime, formatNumber, formatPrice } from "~/lib/format";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { interpolate } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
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
    // Setup tasks and wallet/device pages are admin-only: staff see the numbers without those links.
    isAdmin: user.role === "ADMIN",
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

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.nav.dashboard);

/** "1 payment" / "5 payments" (Bangla uses one form). */
function paymentCount(t: ReturnType<typeof useT>, n: number, locale: ReturnType<typeof useLocale>) {
  return interpolate(n === 1 ? t.admin.dashboard.paymentOne : t.admin.dashboard.payments, { count: formatNumber(n, locale) });
}

/** A 7- or 30-day figure on the lacquer hero. */
function HeroFigure({ label, amountMinor, count }: { label: string; amountMinor: number; count: number }) {
  const t = useT();
  const locale = useLocale();
  return (
    <div className="min-w-0">
      <p className="text-caption text-on-dark-soft">{label}</p>
      <p className="mt-xxs truncate text-title-lg text-on-dark tabular-nums">{formatPrice(amountMinor, locale)}</p>
      <p className="text-caption text-on-dark-soft">{paymentCount(t, count, locale)}</p>
    </div>
  );
}

/** One alert; without `to` (a page the viewer can't open) it is plain text. */
function Alert({ tone, icon, to, children }: { tone: "warning" | "error"; icon: ReactNode; to?: string; children: ReactNode }) {
  const lp = useLocalePath();
  const badge = <span className={clsx("mt-px grid size-8 shrink-0 place-items-center rounded-md", tone === "warning" ? "bg-warning-soft text-warning-ink" : "bg-error-soft text-error")}>{icon}</span>;
  return (
    <li>
      {to ? (
        <Link to={lp(to)} className="group -mx-sm flex items-start gap-sm rounded-md px-sm py-sm text-body-sm text-ink transition-colors hover:bg-surface-soft">
          {badge}
          <span className="flex-1 pt-1">{children}</span>
          <ArrowRight className="mt-2 size-4 shrink-0 text-muted transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
        </Link>
      ) : (
        <div className="flex items-start gap-sm py-sm text-body-sm text-ink">
          {badge}
          <span className="flex-1 pt-1">{children}</span>
        </div>
      )}
    </li>
  );
}

/** Today against the daily limit, as a bar that fills and never overflows. */
function LimitBar({ todayMinor, limitMinor }: { todayMinor: number; limitMinor: number | null }) {
  if (!limitMinor) return null;
  const share = Math.min(1, todayMinor / limitMinor);
  return (
    <span className="mt-xs block h-1.5 overflow-hidden rounded-pill bg-surface-card" aria-hidden>
      <span className={clsx("block h-full rounded-pill transition-[width] duration-500", share >= 1 ? "bg-error" : share >= 0.8 ? "bg-warning" : "bg-primary")} style={{ width: `${share * 100}%` }} />
    </span>
  );
}

export default function Dashboard({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const d = t.admin.dashboard;
  const { checks, stats, isAdmin } = loaderData;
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
                <CircleAlert className="mt-0.5 size-5 shrink-0 text-warning-ink" aria-hidden />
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

  const alerts = [
    offline.length ? (
      <Alert key="offline" tone="error" icon={<Smartphone className="size-4" />} to={isAdmin ? "/admin/devices" : undefined}>
        {interpolate(d.offline, { names: offline.map((x) => x.name).join(", ") })}
      </Alert>
    ) : null,
    stats.held ? (
      <Alert key="held" tone="error" icon={<ShieldAlert className="size-4" />} to="/admin/sms?status=held">
        {interpolate(d.held, { count: formatNumber(stats.held, locale) })}
      </Alert>
    ) : null,
    stats.review ? (
      <Alert key="review" tone="warning" icon={<FileCheck2 className="size-4" />} to="/admin/payments?status=REVIEW">
        {interpolate(d.review, { count: formatNumber(stats.review, locale) })}
      </Alert>
    ) : null,
    stats.smartOpen ? (
      <Alert key="smart" tone="warning" icon={<Zap className="size-4" />} to="/admin/payments?status=smart">
        {interpolate(d.smartOpen, { count: formatNumber(stats.smartOpen, locale) })}
      </Alert>
    ) : null,
    stats.waiting ? (
      <Alert key="waiting" tone="warning" icon={<TimerReset className="size-4" />} to="/admin/payments?status=waiting">
        {interpolate(d.waiting, { count: formatNumber(stats.waiting, locale) })}
      </Alert>
    ) : null,
    stats.unmatched.count ? (
      <Alert key="unmatched" tone="warning" icon={<MessageSquareWarning className="size-4" />} to="/admin/sms?status=unmatched&days=7">
        {interpolate(d.unmatched, { count: formatNumber(stats.unmatched.count, locale), amount: formatPrice(stats.unmatched.amountMinor, locale) })}
      </Alert>
    ) : null,
  ].filter(Boolean);
  const today = stats.totals.today;

  return (
    <div>
      <PageHeader title={interpolate(d.hello, { name: loaderData.name })} description={d.intro} actions={<AddButton to="/admin/payments/new">{t.admin.payments.new}</AddButton>} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-lg">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-lg xl:grid-cols-3">
          <section className="relative min-w-0 overflow-hidden rounded-xl bg-surface-dark p-lg text-on-dark shadow-raised sm:p-xl xl:col-span-2">
            <div className="grid gap-lg md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
              <div className="min-w-0">
                <h2 className="text-title-sm text-on-dark-soft">{d.todayIn}</h2>
                <p className="mt-xs truncate text-display-xl text-accent">{formatPrice(today.amountMinor, locale)}</p>
                <p className="mt-xs text-body-sm text-on-dark-soft">{paymentCount(t, today.count, locale)}</p>
              </div>
              <div className="grid grid-cols-2 gap-lg border-t border-surface-dark-elevated pt-md md:border-l md:border-t-0 md:pl-lg md:pt-0">
                <HeroFigure label={d.week} {...stats.totals.week} />
                <HeroFigure label={d.month} {...stats.totals.month} />
              </div>
            </div>
            <div className="mt-lg">
              <DailyChart tone="dark" height="h-36" days={stats.days} locale={locale} label={d.chartTitle} countLabel={(n) => paymentCount(t, n, locale)} />
            </div>
            <div className="absolute inset-x-0 bottom-0 h-1.5 bg-stripe" aria-hidden />
          </section>

          <Panel title={d.attentionTitle}>
            {alerts.length ? (
              <ul className="flex flex-col">{alerts}</ul>
            ) : (
              <p className="flex items-start gap-sm text-body-sm text-body">
                <span className="grid size-8 shrink-0 place-items-center rounded-md bg-success-soft text-success">
                  <CircleCheck className="size-4" aria-hidden />
                </span>
                <span className="pt-1">{d.allClear}</span>
              </p>
            )}
          </Panel>
        </div>

        {isAdmin && done < items.length ? setup : null}

        <div className="grid grid-cols-[minmax(0,1fr)] gap-lg lg:grid-cols-2">
          <Panel
            title={d.walletsTitle}
            actions={isAdmin ? <Link to={lp("/admin/wallets")} className="text-caption font-semibold text-primary underline underline-offset-4">{d.manage}</Link> : undefined}
          >
            {stats.wallets.length ? (
              <ul className="flex flex-col divide-y divide-hairline-soft">
                {stats.wallets.map((w) => (
                  <li key={w.id} className="flex items-center gap-sm py-sm first:pt-0 last:pb-0">
                    <ProviderBadge provider={w.provider} logoUrl={w.logoUrl} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-title-sm text-ink">{w.label}</span>
                      <span className="block text-caption text-muted">
                        {interpolate(d.walletToday, { amount: formatPrice(w.todayMinor, locale) })}
                        {w.dailyLimitMinor ? ` / ${formatPrice(w.dailyLimitMinor, locale)}` : ""}
                        {w.dailyLimitMinor && w.todayMinor >= w.dailyLimitMinor ? <span className="font-semibold text-error"> · {d.limitFull}</span> : null}
                      </span>
                      <LimitBar todayMinor={w.todayMinor} limitMinor={w.dailyLimitMinor} />
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-title-md text-ink tabular-nums">{formatPrice(w.month.amountMinor, locale)}</span>
                      <span className="block text-caption text-muted">{paymentCount(t, w.month.count, locale)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body-sm text-muted">{d.noWallets}</p>
            )}
            <p className="mt-md text-caption text-muted">{d.walletsHint}</p>
          </Panel>
          <Panel
            title={d.phonesTitle}
            actions={isAdmin ? <Link to={lp("/admin/devices")} className="text-caption font-semibold text-primary underline underline-offset-4">{d.manage}</Link> : undefined}
          >
            {stats.devices.length ? (
              <ul className="flex flex-col divide-y divide-hairline-soft">
                {stats.devices.map((x) => (
                  <li key={x.id} className="flex items-center justify-between gap-sm py-sm first:pt-0 last:pb-0">
                    <span className="flex items-center gap-sm">
                      <span className={clsx("grid size-10 place-items-center rounded-md", x.online ? "bg-success-soft text-success" : "bg-surface-card text-muted")}>
                        <Smartphone className="size-5" aria-hidden />
                      </span>
                      <OnlineDot online={x.online} label={x.name} />
                    </span>
                    <span className="text-right text-caption text-muted">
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

        <section>
          <div className="mb-sm flex items-end justify-between gap-sm">
            <h2 className="text-title-lg">{d.recentTitle}</h2>
            <Link to={lp("/admin/payments?status=PAID")} className="text-caption font-semibold text-primary underline underline-offset-4">
              {d.all}
            </Link>
          </div>
          <ul className="divide-y divide-hairline-soft overflow-hidden rounded-xl border border-hairline bg-canvas shadow-subtle sm:hidden">
            {stats.recent.map((p) => (
              <li key={p.id}>
                <Link to={lp(`/admin/payments/${p.id}`)} className="flex items-center gap-sm px-md py-sm active:bg-surface-soft">
                  {p.wallet ? (
                    <ProviderBadge provider={p.wallet.provider} logoUrl={p.wallet.logoUrl} size="sm" />
                  ) : p.method ? (
                    <MethodBadge kind={p.method.kind} logoUrl={p.method.logoUrl} label={p.method.label} size="sm" />
                  ) : null}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body-sm font-semibold text-ink">{p.description || p.wallet?.label || p.method?.label || "—"}</span>
                    <span className="block text-caption text-muted">{formatDateTime(p.paidAt, locale, timeZone)}</span>
                  </span>
                  <span className="whitespace-nowrap text-title-md text-ink tabular-nums">{formatPrice(p.amountMinor, locale)}</span>
                </Link>
              </li>
            ))}
            {!stats.recent.length ? <li className="p-md text-center text-body-sm text-muted">{d.noPayments}</li> : null}
          </ul>
          <div className="hidden sm:block">
          <Table>
            <tbody>
              {stats.recent.map((p) => (
                <tr key={p.id}>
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
                    ) : p.method ? (
                      <span className="flex items-center gap-xs">
                        <MethodBadge kind={p.method.kind} logoUrl={p.method.logoUrl} label={p.method.label} size="sm" /> {p.method.label}
                      </span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="text-code">{p.trxId ?? "—"}</td>
                  <td className="whitespace-nowrap text-right text-title-sm text-ink">{formatPrice(p.amountMinor, locale)}</td>
                </tr>
              ))}
              {!stats.recent.length ? <EmptyRow colSpan={5}>{d.noPayments}</EmptyRow> : null}
            </tbody>
          </Table>
          </div>
        </section>
      </div>
    </div>
  );
}
