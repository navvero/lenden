import { MethodBadge } from "~/components/methods/MethodBadge";
import { Download } from "lucide-react";
import { Form, useSearchParams } from "react-router";
import type { Route } from "./+types/reports";
import { DailyChart } from "~/components/admin/DailyChart";
import { EmptyRow, Field, PageHeader, Panel, Select, smallBtn, smallPrimary, Table } from "~/components/admin/ui";
import { ProviderBadge } from "~/components/wallet/ProviderBadge";
import { requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatDay, formatNumber, formatPrice } from "~/lib/format";
import { interpolate } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { SOURCES, sourceOf, type Source } from "~/lib/reports";
import { paidWhere, readFilters } from "~/lib/reports.server";
import { requireLocale } from "~/lib/route.server";
import { useSystemTimeZone } from "~/lib/timezone-context";
import { systemTimeZone } from "~/lib/settings.server";
import { byDay, dayKeys } from "~/lib/stats.server";
import { received } from "~/lib/wallets";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";

export async function loader({ request, params, url }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  const zone = await systemTimeZone();
  const f = readFilters(url, zone);
  const [payments, wallets, smsIn, smsUnmatched, refunds] = await Promise.all([
    db.payment.findMany({
      where: paidWhere(f),
      select: { paidAt: true, amountMinor: true, paidAmountMinor: true, feeMinor: true, refundedMinor: true, walletId: true, methodId: true, appId: true, linkId: true, invoiceId: true },
    }),
    db.wallet.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, provider: true, label: true, logoUrl: true } }),
    db.walletSms.aggregate({ where: { status: "PARSED", receivedAt: { gte: f.start, lt: f.end }, ...(f.wallet ? { walletId: f.wallet } : {}) }, _count: true, _sum: { amountMinor: true } }),
    db.walletSms.aggregate({ where: { status: "PARSED", payment: null, receivedAt: { gte: f.start, lt: f.end }, ...(f.wallet ? { walletId: f.wallet } : {}) }, _count: true, _sum: { amountMinor: true } }),
    db.refund.aggregate({ where: { createdAt: { gte: f.start, lt: f.end }, ...(f.wallet ? { payment: { walletId: f.wallet } } : {}) }, _count: true, _sum: { amountMinor: true } }),
  ]);
  const amount = received;
  const total = payments.reduce((s, p) => s + amount(p), 0);
  const group = <K extends string>(key: (p: (typeof payments)[number]) => K | null) => {
    const map = new Map<K, { count: number; amountMinor: number }>();
    for (const p of payments) {
      const k = key(p);
      if (k == null) continue;
      const row = map.get(k) ?? { count: 0, amountMinor: 0 };
      row.count++;
      row.amountMinor += amount(p);
      map.set(k, row);
    }
    return map;
  };
  const byWallet = group((p) => p.walletId);
  // Bank transfer and Bangla QR payments have a method instead of a wallet: listed with the wallets, so the rows add up.
  const byMethod = group((p) => (p.walletId ? null : p.methodId));
  const methods = byMethod.size ? await db.payMethod.findMany({ where: { id: { in: [...byMethod.keys()] } }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, kind: true, label: true, logoUrl: true } }) : [];
  const bySource = group((p) => sourceOf(p));
  return {
    locale,
    filters: { from: f.from, to: f.to, wallet: f.wallet, source: f.source },
    wallets,
    summary: { count: payments.length, amountMinor: total, average: payments.length ? Math.round(total / payments.length) : 0 },
    refunds: { count: refunds._count, amountMinor: refunds._sum.amountMinor ?? 0 },
    sms: { count: smsIn._count, amountMinor: smsIn._sum.amountMinor ?? 0, unmatchedCount: smsUnmatched._count, unmatchedMinor: smsUnmatched._sum.amountMinor ?? 0 },
    days: byDay(payments, dayKeys(f.start, f.end, zone), zone),
    byWallet: wallets.filter((w) => byWallet.has(w.id)).map((w) => ({ ...w, ...byWallet.get(w.id)! })),
    byMethod: methods.map((m) => ({ ...m, ...byMethod.get(m.id)! })),
    bySource: SOURCES.filter((s) => bySource.has(s)).map((s) => ({ source: s, ...bySource.get(s)! })),
  };
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.nav.reports);

export default function Reports({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const systemZone = useSystemTimeZone().replace(/_/g, " ");
  const lp = useLocalePath();
  const r = t.admin.reports;
  const [params] = useSearchParams();
  const { filters: f, summary, sms, days, refunds } = loaderData;
  const query = new URLSearchParams({ from: f.from, to: f.to, ...(f.wallet ? { wallet: f.wallet } : {}), ...(f.source ? { source: f.source } : {}) });
  const exportUrl = (type: string) => lp(`/admin/reports/export?${new URLSearchParams([...query, ["type", type]])}`);
  const payments = (n: number) => interpolate(n === 1 ? t.admin.dashboard.paymentOne : t.admin.dashboard.payments, { count: formatNumber(n, locale) });
  const tiles: [string, string, string?][] = [
    [r.received, formatPrice(summary.amountMinor, locale), payments(summary.count)],
    [r.average, formatPrice(summary.average, locale)],
    ...(refunds.count ? [[r.refunded, formatPrice(refunds.amountMinor, locale), interpolate(r.refundCount, { count: formatNumber(refunds.count, locale) })] as [string, string, string]] : []),
    [r.smsIn, formatPrice(sms.amountMinor, locale), interpolate(r.smsCount, { count: formatNumber(sms.count, locale) })],
    [r.unmatched, formatPrice(sms.unmatchedMinor, locale), interpolate(r.smsCount, { count: formatNumber(sms.unmatchedCount, locale) })],
  ];
  return (
    <div>
      <PageHeader
        title={t.admin.nav.reports}
        description={r.hint}
        actions={
          <>
            <a href={exportUrl("payments")} className={`${smallPrimary} h-10`} download>
              <Download className="size-4" /> {r.exportPayments}
            </a>
            <a href={exportUrl("sms")} className={`${smallBtn} h-10`} download>
              <Download className="size-4" /> {r.exportSms}
            </a>
          </>
        }
      />
      <Form method="get" className="mb-lg grid gap-sm rounded-xl border border-hairline bg-canvas p-md sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] lg:items-end">
        <Field label={r.from} name="from" type="date" defaultValue={f.from} key={`from-${params.get("from")}`} />
        <Field label={r.to} name="to" type="date" defaultValue={f.to} key={`to-${params.get("to")}`} />
        <Select label={r.wallet} name="wallet" defaultValue={f.wallet}>
          <option value="">{r.allWallets}</option>
          {loaderData.wallets.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </Select>
        <Select label={r.source} name="source" defaultValue={f.source}>
          <option value="">{r.allSources}</option>
          {SOURCES.map((s) => (
            <option key={s} value={s}>
              {r.sources[s]}
            </option>
          ))}
        </Select>
        <button type="submit" className={`${smallPrimary} h-10 justify-center`}>
          {r.apply}
        </button>
      </Form>

      <div className="grid gap-lg">
        <p className="text-body-sm text-muted">{interpolate(r.range, { from: formatDay(f.from, locale), to: formatDay(f.to, locale), zone: systemZone })}</p>
        <div className="grid gap-md sm:grid-cols-2 lg:grid-cols-4">
          {tiles.map(([label, value, sub]) => (
            <div key={label} className="rounded-xl border border-hairline bg-canvas p-lg">
              <p className="text-caption text-muted">{label}</p>
              <p className="mt-xxs text-amount text-ink">{value}</p>
              {sub ? <p className="text-caption text-muted">{sub}</p> : null}
            </div>
          ))}
        </div>
        {days.length <= 62 ? (
          <Panel title={r.perDay}>
            <DailyChart days={days} locale={locale} label={r.perDay} countLabel={payments} />
          </Panel>
        ) : null}
        <div className="grid gap-lg lg:grid-cols-2">
          <Panel title={r.byWallet}>
            <Table compact>
              <tbody>
                {loaderData.byWallet.map((w) => (
                  <tr key={w.id}>
                    <td>
                      <span className="flex items-center gap-xs">
                        <ProviderBadge provider={w.provider} logoUrl={w.logoUrl} size="sm" /> {w.label}
                      </span>
                    </td>
                    <td className="text-muted">{payments(w.count)}</td>
                    <td className="whitespace-nowrap text-right font-semibold text-ink">{formatPrice(w.amountMinor, locale)}</td>
                  </tr>
                ))}
                {loaderData.byMethod.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <span className="flex items-center gap-xs">
                        <MethodBadge kind={m.kind} logoUrl={m.logoUrl} label={m.label} size="sm" /> {m.label}
                      </span>
                    </td>
                    <td className="text-muted">{payments(m.count)}</td>
                    <td className="whitespace-nowrap text-right font-semibold text-ink">{formatPrice(m.amountMinor, locale)}</td>
                  </tr>
                ))}
                {!loaderData.byWallet.length && !loaderData.byMethod.length ? <EmptyRow colSpan={3} /> : null}
              </tbody>
            </Table>
          </Panel>
          <Panel title={r.bySource}>
            <Table compact>
              <tbody>
                {loaderData.bySource.map((s) => (
                  <tr key={s.source}>
                    <td>{r.sources[s.source as Source]}</td>
                    <td className="text-muted">{payments(s.count)}</td>
                    <td className="whitespace-nowrap text-right font-semibold text-ink">{formatPrice(s.amountMinor, locale)}</td>
                  </tr>
                ))}
                {!loaderData.bySource.length ? <EmptyRow colSpan={3} /> : null}
              </tbody>
            </Table>
          </Panel>
        </div>
        <Panel title={r.dayTable}>
          <Table>
            <thead>
              <tr>
                <th>{r.date}</th>
                <th>{t.admin.nav.payments}</th>
                <th className="text-right!">{r.received}</th>
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day} className={d.count ? undefined : "text-muted"}>
                  <td className="whitespace-nowrap">{formatDay(d.day, locale)}</td>
                  <td>{formatNumber(d.count, locale)}</td>
                  <td className="whitespace-nowrap text-right">{formatPrice(d.amountMinor, locale)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Panel>
      </div>
    </div>
  );
}
