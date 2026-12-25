import { systemTimeZone } from "~/lib/settings.server";
import { dayStart } from "~/lib/timezone";
import { clsx } from "clsx";
import { CheckCheck, EyeOff, RefreshCw, RotateCcw } from "lucide-react";
import { useState } from "react";
import { data, Form, Link, useSearchParams } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/sms";
import { AddButton, EmptyRow, FormError, PageHeader, Pager, Pill, SearchBox, Select, smallBtn, Table, tabClass, tabsNav, tone } from "~/components/admin/ui";
import { Modal } from "~/components/ui/Modal";
import { MethodBadge } from "~/components/methods/MethodBadge";
import { shownTrxId } from "~/lib/sms-parser";
import { ProviderBadge } from "~/components/wallet/ProviderBadge";
import type { Prisma } from "~/generated/prisma/client";
import { okToast, requireStaff } from "~/lib/admin.server";
import { approveHeldSms, rereadSms, restoreSms } from "~/lib/sms.server";
import { db } from "~/lib/db.server";
import { formatDateTime, formatPrice } from "~/lib/format";
import { getDictionary, interpolate } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { asciiDigits, formatPhone, phoneSearch } from "~/lib/phone";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { PROVIDER_NAMES, PROVIDERS } from "~/lib/wallets";

const PAGE_SIZE = 50;
const TABS = ["", "PARSED", "unmatched", "held", "IGNORED"] as const;

export async function loader({ request, params, url }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  const q = url.searchParams.get("q")?.trim() ?? "";
  const status = url.searchParams.get("status") ?? "";
  // "?days=7": only the last days (the dashboard's alert counts the last week).
  const days = Math.min(366, Math.max(0, Number(url.searchParams.get("days")) || 0));
  const provider = url.searchParams.get("provider") ?? "";
  const page = Math.max(1, Number(url.searchParams.get("page")) || 1);
  const digits = phoneSearch(q);
  const where: Prisma.WalletSmsWhereInput = {
    // "Unmatched" is money that paid nothing; held SMS have their own tab (as on the dashboard).
    ...(status === "unmatched"
      ? { status: "PARSED" as const, payment: null, needsReview: false, ...(days ? { receivedAt: { gte: dayStart(new Date(), await systemTimeZone(), days - 1) } } : {}) }
      : status === "held"
        ? { status: "PARSED" as const, needsReview: true }
        : status === "PARSED" || status === "IGNORED"
          ? { status }
          : {}),
    // "qr": SMS of dynamic Bangla QR accounts (banks have no wallet provider).
    ...(provider === "qr" ? { methodId: { not: null } } : (PROVIDERS as readonly string[]).includes(provider) ? { provider: provider as (typeof PROVIDERS)[number] } : {}),
    ...(q
      ? {
          OR: [
            { trxId: { contains: asciiDigits(q).toUpperCase() } },
            { body: { contains: q, mode: "insensitive" } },
            ...(digits.length >= 4 ? [{ payerNumber: { contains: digits } }] : []),
          ],
        }
      : {}),
  };
  const [rows, total] = await Promise.all([
    db.walletSms.findMany({
      where,
      orderBy: { receivedAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { wallet: { select: { label: true, logoUrl: true } }, method: { select: { label: true, logoUrl: true } }, device: { select: { name: true } }, addedBy: { select: { name: true } }, payment: { select: { id: true } } },
    }),
    db.walletSms.count({ where }),
  ]);
  return {
    locale,
    page,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    sms: rows.map((s) => ({
      id: s.id,
      provider: s.provider,
      wallet: s.wallet,
      method: s.method,
      sender: s.sender,
      body: s.body,
      receivedAt: s.receivedAt.toISOString(),
      status: s.status,
      amountMinor: s.amountMinor,
      trxId: shownTrxId(s.trxId),
      payerNumber: s.payerNumber,
      held: s.needsReview && s.status === "PARSED",
      balanceMinor: s.balanceMinor,
      expectedBalanceMinor: s.expectedBalanceMinor,
      source: s.device?.name ?? s.addedBy?.name ?? null,
      byStaff: Boolean(s.addedById),
      canRestore: s.status === "IGNORED" && Boolean(s.trxId && s.amountMinor),
      canReread: s.status === "IGNORED" && !s.trxId,
      paymentId: s.payment?.id ?? null,
    })),
  };
}

const inboxAction = z.object({ id: z.string().min(1).max(40), intent: z.enum(["ignore", "approve", "reread", "restore"]) });

export async function action({ request, params }: Route.ActionArgs) {
  const t = getDictionary(requireLocale(params));
  await requireStaff(request);
  const parsed = inboxAction.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) return { ok: false };
  const { id, intent } = parsed.data;
  const sms = await db.walletSms.findUnique({ where: { id } });
  if (!sms) return { ok: false };
  // An SMS that paid a payment stays as it is: it is that payment's proof.
  if (await db.payment.findUnique({ where: { smsId: id }, select: { id: true } })) return { ok: false };
  if (intent === "ignore") {
    // Also leaves the held queue: restoring runs the balance check afresh.
    const ignored = await db.walletSms.updateMany({ where: { id, status: "PARSED", payment: null }, data: { status: "IGNORED", needsReview: false, expectedBalanceMinor: null } });
    return ignored.count ? okToast(request, t.admin.sms.ignored, { ok: true }) : { ok: false };
  }
  if (intent === "approve") {
    if (!(await approveHeldSms(id))) return { ok: false };
    return okToast(request, t.admin.sms.approved, { ok: true });
  }
  if (intent === "reread") {
    const result = await rereadSms(id);
    if (result === "parsed") return okToast(request, t.admin.sms.rereadParsed, { ok: true });
    return data({ ok: false, error: result === "duplicate" ? t.admin.sms.duplicate : t.admin.sms.rereadUnchanged }, { status: 400 });
  }
  // Only an SMS that was read as incoming money can go back to the inbox.
  if (intent === "restore" && (await restoreSms(id))) {
    return okToast(request, t.admin.sms.restored, { ok: true });
  }
  return { ok: false };
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.nav.sms);

export default function SmsInbox({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const s = t.admin.sms;
  const [params] = useSearchParams();
  const status = params.get("status") ?? "";
  const provider = params.get("provider") ?? "";
  const tabLink = (key: string) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (key) next.set("status", key);
    else next.delete("status");
    const qs = next.toString();
    return lp(`/admin/sms${qs ? `?${qs}` : ""}`);
  };
  const label: Record<(typeof TABS)[number], string> = { "": s.all, PARSED: s.incoming, unmatched: s.unmatched, held: s.heldTab, IGNORED: s.ignoredTab };
  const [viewing, setViewing] = useState<(typeof loaderData.sms)[number] | null>(null);
  const details: [string, string][] = viewing
    ? [
        [s.received, formatDateTime(viewing.receivedAt, locale, timeZone)],
        [s.sender, viewing.sender],
        ...(viewing.source ? ([[viewing.byStaff ? s.byStaff : s.phone, viewing.source]] as [string, string][]) : []),
        [s.wallet, viewing.wallet?.label ?? s.noWallet],
        [s.amount, viewing.amountMinor != null ? formatPrice(viewing.amountMinor, locale) : "—"],
        [s.trxId, viewing.trxId ?? "—"],
        [s.payer, viewing.payerNumber ? formatPhone(viewing.payerNumber, locale) : "—"],
        [s.balance, viewing.balanceMinor != null ? formatPrice(viewing.balanceMinor, locale) : "—"],
      ]
    : [];
  return (
    <div>
      <Modal
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        title={
          viewing ? (
            <span className="flex items-center gap-xs">
              {viewing.provider ? (
                <span aria-hidden>
                  <ProviderBadge provider={viewing.provider} logoUrl={viewing.wallet?.logoUrl} size="sm" />
                </span>
              ) : null}
              {viewing.provider ? PROVIDER_NAMES[viewing.provider] : viewing.sender}
            </span>
          ) : null
        }
      >
        {viewing ? (
          <>
            <p className="whitespace-pre-line break-words rounded-lg bg-surface-soft p-md text-body-sm text-ink">{viewing.body}</p>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-md gap-y-xs text-body-sm">
              {details.map(([term, value]) => (
                <div key={term} className="contents">
                  <dt className="text-muted">{term}</dt>
                  <dd className={clsx("break-words text-ink", term === s.trxId && "text-code")}>{value}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}
      </Modal>
      <PageHeader title={t.admin.nav.sms} description={s.hint} actions={<AddButton to="/admin/sms/new">{s.add}</AddButton>} />
      <nav className={tabsNav} aria-label={t.admin.crud.status}>
        {TABS.map((key) => (
          <Link
            key={key}
            to={tabLink(key)}
            className={tabClass(status === key)}
          >
            {label[key]}
          </Link>
        ))}
      </nav>
      <FormError message={actionData && "error" in actionData ? String(actionData.error) : null} />
      <SearchBox>
        {status ? <input type="hidden" name="status" value={status} /> : null}
        <Select name="provider" defaultValue={provider} aria-label={s.provider} onChange={(e) => e.currentTarget.form?.requestSubmit()}>
          <option value="">{s.allProviders}</option>
          {PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {PROVIDER_NAMES[p]}
            </option>
          ))}
          <option value="qr">{t.admin.methods.kinds.QR}</option>
        </Select>
      </SearchBox>
      <Table>
        <thead>
          <tr>
            <th>{s.received}</th>
            <th>{s.wallet}</th>
            <th>{s.amount}</th>
            <th>{s.trxId}</th>
            <th>{s.payer}</th>
            <th>{t.admin.crud.status}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {loaderData.sms.map((x) => (
            <tr key={x.id} className="align-top hover:bg-surface-soft">
              <td className="whitespace-nowrap">
                {formatDateTime(x.receivedAt, locale, timeZone)}
                <div className="text-caption text-muted">{x.source ? (x.byStaff ? `${s.byStaff}: ${x.source}` : x.source) : x.sender}</div>
              </td>
              <td>
                {x.provider && (x.wallet || !x.method) ? (
                  <span className="flex items-center gap-xs">
                    <ProviderBadge provider={x.provider} logoUrl={x.wallet?.logoUrl} size="sm" />
                    <span className="text-body-sm">{x.wallet?.label ?? <span className="text-warning-ink">{s.noWallet}</span>}</span>
                  </span>
                ) : x.method ? (
                  <span className="flex items-center gap-xs">
                    <MethodBadge kind="QR" logoUrl={x.method.logoUrl} label={x.method.label} size="sm" />
                    <span className="text-body-sm">{x.method.label}</span>
                  </span>
                ) : (
                  <span className="text-caption text-muted">{x.sender}</span>
                )}
                <button type="button" onClick={() => setViewing(x)} className="mt-xxs text-caption text-muted underline-offset-4 hover:text-ink hover:underline">
                  {s.showSms}
                </button>
              </td>
              <td className="whitespace-nowrap font-semibold text-ink">{x.amountMinor != null ? formatPrice(x.amountMinor, locale) : "—"}</td>
              <td className="text-code">{x.trxId ?? "—"}</td>
              <td className="whitespace-nowrap text-code">{x.payerNumber ? formatPhone(x.payerNumber, locale) : "—"}</td>
              <td>
                {x.paymentId ? (
                  <Link to={lp(`/admin/payments/${x.paymentId}`)} className="inline-flex">
                    <Pill className={clsx(tone.ok, "hover:underline")}>{s.matched}</Pill>
                  </Link>
                ) : x.held ? (
                  <>
                    <Pill className={tone.bad}>{s.held}</Pill>
                    <p className="mt-xxs max-w-[14rem] text-caption text-muted">
                      {x.expectedBalanceMinor != null
                        ? interpolate(s.heldMismatch, { expected: formatPrice(x.expectedBalanceMinor, locale), actual: x.balanceMinor != null ? formatPrice(x.balanceMinor, locale) : "—" })
                        : s.heldUnknown}
                    </p>
                  </>
                ) : (
                  <Pill className={x.status === "PARSED" ? tone.ok : tone.lapsed}>{s.statuses[x.status]}</Pill>
                )}
              </td>
              <td>
                {x.held && !x.paymentId ? (
                  <Form method="post" className="mb-xxs flex justify-end">
                    <input type="hidden" name="id" value={x.id} />
                    <input type="hidden" name="intent" value="approve" />
                    <button type="submit" className={smallBtn} title={s.approveHint}>
                      <CheckCheck className="size-3.5" /> <span className="sr-only sm:not-sr-only">{s.approve}</span>
                    </button>
                  </Form>
                ) : null}
                {x.canReread ? (
                  <Form method="post" className="flex justify-end">
                    <input type="hidden" name="id" value={x.id} />
                    <input type="hidden" name="intent" value="reread" />
                    <button type="submit" className={smallBtn} title={s.rereadHint}>
                      <RefreshCw className="size-3.5" /> <span className="sr-only sm:not-sr-only">{s.reread}</span>
                    </button>
                  </Form>
                ) : !x.paymentId && (x.status === "PARSED" || x.canRestore) ? (
                  <Form method="post" className="flex justify-end">
                    <input type="hidden" name="id" value={x.id} />
                    <input type="hidden" name="intent" value={x.status === "PARSED" ? "ignore" : "restore"} />
                    <button type="submit" className={smallBtn}>
                      {x.status === "PARSED" ? <EyeOff className="size-3.5" /> : <RotateCcw className="size-3.5" />}
                      <span className="sr-only sm:not-sr-only">{x.status === "PARSED" ? s.ignore : s.restore}</span>
                    </button>
                  </Form>
                ) : null}
              </td>
            </tr>
          ))}
          {!loaderData.sms.length ? <EmptyRow colSpan={7}>{s.empty}</EmptyRow> : null}
        </tbody>
      </Table>
      <Pager page={loaderData.page} pages={loaderData.pages} />
    </div>
  );
}
