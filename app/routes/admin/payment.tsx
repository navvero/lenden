import { ExternalLink, MessageSquareText } from "lucide-react";
import { data, Form, Link } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/payment";
import { EmptyRow, Field, FormError, PageHeader, Panel, paymentTone, Pill, smallBtn, smallPrimary, Table, TextArea, webhookTone, tone } from "~/components/admin/ui";
import { MethodBadge } from "~/components/methods/MethodBadge";
import { shownTrxId } from "~/lib/sms-parser";
import { ConfirmButton } from "~/components/ui/Confirm";
import { CopyButton } from "~/components/ui/CopyButton";
import { ProviderBadge } from "~/components/wallet/ProviderBadge";
import { okToast, requireStaff, takaToMinor } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { deliveryProblem } from "~/lib/delivery-error";
import { formatDateTime, formatPrice } from "~/lib/format";
import { getDictionary, interpolate } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { approveProof, rejectProof, submissionFields } from "~/lib/methods.server";
import { isWaiting } from "~/lib/payment-state";
import { cancelPayment, confirmSmartManually, expireStalePayments, markPaidWithoutSms, matchManually, MAX_PAYMENT_MINOR, orderSettled, refundableMinor, refundPayment, reverseSmartPayment } from "~/lib/payments.server";
import { checkoutUrl } from "~/lib/site.server";
import { redeliver } from "~/lib/webhooks.server";
import { formatPhone } from "~/lib/phone";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { PROVIDER_NAMES } from "~/lib/wallets";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const user = await requireStaff(request);
  await expireStalePayments();
  const payment = await db.payment.findUnique({
    where: { id: params.id },
    include: {
      wallet: true,
      method: { select: { id: true, kind: true, label: true, logoUrl: true } },
      customer: { select: { id: true, name: true, phone: true, email: true } },
      refunds: { orderBy: { createdAt: "asc" }, include: { user: { select: { name: true } } } },
      sms: true,
      createdBy: { select: { name: true } },
      app: { select: { id: true, name: true } },
      link: { select: { id: true, title: true } },
      invoice: { select: { id: true, number: true } },
      deliveries: { orderBy: { createdAt: "desc" }, take: 20 },
      events: { orderBy: { createdAt: "asc" }, include: { user: { select: { name: true } } } },
    },
  });
  if (!payment) throw data("Not Found", { status: 404 });
  // An open try whose invoice or single-use link was settled another way can't be paid by hand.
  const open = (payment.status === "PENDING" || payment.status === "EXPIRED") && !(await orderSettled(payment));
  // Unused money-received SMS of the last week big enough to pay this, for settling by hand.
  const candidates = open
    ? await db.walletSms.findMany({
        where: { status: "PARSED", needsReview: false, payment: null, amountMinor: { gte: payment.amountMinor + payment.feeMinor }, receivedAt: { gte: new Date(payment.createdAt.getTime() - 7 * 86400000) } },
        orderBy: { receivedAt: "desc" },
        take: 20,
        include: { wallet: { select: { label: true, logoUrl: true } }, method: { select: { label: true, logoUrl: true } } },
      })
    : [];
  return {
    locale,
    settleable: open,
    isAdmin: user.role === "ADMIN",
    link: checkoutUrl(payment.publicId, request),
    payment: {
      id: payment.id,
      status: payment.status,
      amountMinor: payment.amountMinor,
      paidAmountMinor: payment.paidAmountMinor,
      payableMinor: payment.payableMinor,
      feeMinor: payment.feeMinor,
      refundedMinor: payment.refundedMinor,
      refundable: payment.status === "PAID" && !payment.awaitingSms ? refundableMinor(payment) : 0,
      customer: payment.customer,
      answers: Array.isArray(payment.answers) ? (payment.answers as { label: string; value: string }[]) : [],
      refunds: payment.refunds.map((r) => ({ id: r.id, amountMinor: r.amountMinor, note: r.note, by: r.user?.name ?? null, at: r.createdAt.toISOString() })),
      awaitingSms: payment.status === "PAID" && payment.awaitingSms,
      method: payment.method,
      submission: submissionFields(payment.submission),
      submittedAt: payment.submittedAt?.toISOString() ?? null,
      reviewNote: payment.reviewNote,
      description: payment.description,
      customerName: payment.customerName,
      customerPhone: payment.customerPhone,
      customerEmail: payment.customerEmail,
      createdAt: payment.createdAt.toISOString(),
      createdBy: payment.createdBy?.name ?? null,
      expiresAt: payment.expiresAt.toISOString(),
      paidAt: payment.paidAt?.toISOString() ?? null,
      submittedTrxId: payment.submittedTrxId,
      submittedPayer: payment.submittedPayer,
      trxId: payment.trxId,
      payerNumber: payment.payerNumber,
      wallet: payment.wallet ? { provider: payment.wallet.provider, label: payment.wallet.label, logoUrl: payment.wallet.logoUrl, number: payment.wallet.number } : null,
      sms: payment.sms ? { body: payment.sms.body, receivedAt: payment.sms.receivedAt.toISOString() } : null,
      app: payment.app,
      link: payment.link,
      invoice: payment.invoice,
      externalId: payment.externalId,
      metadata: payment.metadata == null ? null : JSON.stringify(payment.metadata, null, 2),
    },
    deliveries: payment.deliveries.map((d) => ({ id: d.id, event: d.event, status: d.status, attempts: d.attempts, code: d.lastStatusCode, error: d.lastError, at: d.createdAt.toISOString() })),
    events: payment.events.map((e) => ({ id: e.id, type: e.type, trxId: e.trxId, note: e.note, by: e.user?.name ?? null, at: e.createdAt.toISOString() })),
    candidates: candidates.map((s) => ({
      id: s.id,
      provider: s.provider,
      wallet: s.wallet,
      method: s.method,
      sender: s.sender,
      amountMinor: s.amountMinor!,
      trxId: shownTrxId(s.trxId),
      payerNumber: s.payerNumber,
      receivedAt: s.receivedAt.toISOString(),
    })),
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const t = getDictionary(requireLocale(params));
  const p = t.admin.payments;
  const user = await requireStaff(request);
  const form = await request.formData();
  const intent = form.get("intent");
  const id = params.id;

  if (intent === "redeliver") {
    const deliveryId = String(form.get("deliveryId") ?? "");
    if (!(await db.webhookDelivery.findFirst({ where: { id: deliveryId, paymentId: id } }))) return data({ error: t.errors.invalid }, { status: 400 });
    return (await redeliver(deliveryId)) ? okToast(request, t.admin.apps.redelivered, { error: null as string | null }) : data({ error: t.admin.apps.redeliverFailed }, { status: 502 });
  }
  if (intent === "cancel") {
    return (await cancelPayment(id, user.id)) ? okToast(request, p.cancelled, { error: null as string | null }) : data({ error: p.notOpen }, { status: 400 });
  }
  if (intent === "match") {
    const problem = await matchManually(id, String(form.get("smsId") ?? ""), user.id);
    if (!problem) return okToast(request, p.markedPaid, { error: null as string | null });
    return data({ error: problem === "closed" ? p.notOpen : t.checkout.errors[problem] }, { status: 400 });
  }
  if (intent === "refund") {
    if (user.role !== "ADMIN") return data({ error: t.admin.users.adminOnly }, { status: 403 });
    const amount = takaToMinor(form.get("amount"));
    const note = z.string().trim().min(3).max(300).safeParse(form.get("note"));
    if (!amount) return data({ error: t.admin.wallets.badAmount }, { status: 400 });
    if (!note.success) return data({ error: p.noteRequired }, { status: 400 });
    const result = await refundPayment(id, user.id, amount, note.data);
    if (result === "ok") return okToast(request, p.refunded, { error: null as string | null });
    return data({ error: result === "too_much" ? p.refundTooMuch : p.notOpen }, { status: 400 });
  }
  if (intent === "approve-proof") {
    const received = takaToMinor(form.get("received"));
    if (!received || received > MAX_PAYMENT_MINOR) return data({ error: t.admin.wallets.badAmount }, { status: 400 });
    const note = String(form.get("note") ?? "").trim().slice(0, 300) || null;
    return (await approveProof(id, user.id, received, note)) ? okToast(request, p.markedPaid, { error: null as string | null }) : data({ error: p.notOpen }, { status: 400 });
  }
  if (intent === "reject-proof") {
    const note = z.string().trim().min(3).max(300).safeParse(form.get("note"));
    if (!note.success) return data({ error: p.noteRequired }, { status: 400 });
    return (await rejectProof(id, user.id, note.data)) ? okToast(request, p.proofRejected, { error: null as string | null }) : data({ error: p.notOpen }, { status: 400 });
  }
  if (intent === "smart-confirm" || intent === "smart-reverse") {
    if (intent === "smart-reverse" && user.role !== "ADMIN") return data({ error: t.admin.users.adminOnly }, { status: 403 });
    const note = z.string().trim().min(3).max(300).safeParse(form.get("note"));
    if (!note.success) return data({ error: p.noteRequired }, { status: 400 });
    const done = intent === "smart-confirm" ? await confirmSmartManually(id, user.id, note.data) : await reverseSmartPayment(id, user.id, note.data);
    return done ? okToast(request, intent === "smart-confirm" ? p.smartConfirmed : p.smartReversed, { error: null as string | null }) : data({ error: p.notOpen }, { status: 400 });
  }
  if (intent === "paid-without-sms") {
    if (user.role !== "ADMIN") return data({ error: t.admin.users.adminOnly }, { status: 403 });
    const note = z.string().trim().min(3).max(300).safeParse(form.get("note"));
    if (!note.success) return data({ error: p.noteRequired }, { status: 400 });
    return (await markPaidWithoutSms(id, user.id, note.data)) ? okToast(request, p.markedPaid, { error: null as string | null }) : data({ error: p.notOpen }, { status: 400 });
  }
  return data({ error: t.errors.invalid }, { status: 400 });
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.payments.title);

export default function PaymentDetail({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const p = t.admin.payments;
  const lp = useLocalePath();
  const { payment: x, events, candidates, link, deliveries } = loaderData;
  const waiting = isWaiting(x);
  const open = loaderData.settleable;
  const rows: [string, string | null][] = [
    [p.for, x.description || null],
    [t.auth.name, x.customerName],
    [t.auth.phone, x.customerPhone ? formatPhone(x.customerPhone, locale) : null],
    [t.auth.email, x.customerEmail],
    [p.created, `${formatDateTime(x.createdAt, locale, timeZone)}${x.createdBy ? ` · ${x.createdBy}` : x.app ? ` · ${x.app.name}` : ""}`],
    [p.externalId, x.externalId],
    // Only for payments that run out: a cancelled one was stopped, not timed out.
    [x.status === "PENDING" ? p.expires : p.expired, x.status === "PENDING" || x.status === "EXPIRED" ? formatDateTime(x.expiresAt, locale, timeZone) : null],
    [p.paidAt, x.paidAt ? formatDateTime(x.paidAt, locale, timeZone) : null],
    [p.fee, x.feeMinor ? formatPrice(x.feeMinor, locale) : null],
    [p.paidAmount, x.paidAmountMinor != null ? formatPrice(x.paidAmountMinor, locale) : null],
    [p.refundedAmount, x.refundedMinor ? formatPrice(x.refundedMinor, locale) : null],
    [p.payable, x.payableMinor != null && x.status !== "PAID" ? formatPrice(x.payableMinor, locale) : null],
    ["TrxID", x.trxId],
    [p.submittedTrx, x.submittedTrxId],
    [p.submittedPayer, x.submittedPayer ? formatPhone(x.submittedPayer, locale) : null],
    [p.payer, x.payerNumber ? formatPhone(x.payerNumber, locale) : null],
  ];
  return (
    <div>
      <PageHeader amount title={formatPrice(x.amountMinor, locale)} back={{ to: "/admin/payments", label: t.admin.nav.payments, history: true }}>
        <div className="mt-xs flex flex-wrap items-center gap-xs">
          <Pill className={waiting ? tone.wait : paymentTone[x.status]}>{waiting ? p.waiting : p.statuses[x.status]}</Pill>
          {x.awaitingSms ? <Pill className={tone.act}>{p.awaitingSms}</Pill> : null}
          {x.link ? (
            <Link to={lp(`/admin/links/${x.link.id}`)} className="text-caption text-primary underline underline-offset-4">
              {p.fromLink}: {x.link.title}
            </Link>
          ) : null}
          {x.invoice ? (
            <Link to={lp(`/admin/invoices/${x.invoice.id}`)} className="text-caption text-primary underline underline-offset-4">
              {p.fromInvoice}: {x.invoice.number}
            </Link>
          ) : null}
        </div>
      </PageHeader>
      <FormError message={actionData?.error} />

      <div className="grid gap-lg">
        <Panel title={p.link}>
          <p className="mb-sm text-body-sm text-muted">{p.linkHint}</p>
          <div className="flex flex-col gap-xs sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 break-all rounded-md border border-hairline bg-surface-soft px-sm py-xs text-code text-ink">{link}</code>
            <div className="flex gap-xs">
              <CopyButton value={link} />
              <a href={link} target="_blank" rel="noreferrer" className={smallBtn}>
                <ExternalLink className="size-3.5" /> {p.open}
              </a>
            </div>
          </div>
        </Panel>

        <Panel title={p.details}>
          <dl className="grid gap-sm sm:grid-cols-2">
            {rows
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="text-caption text-muted">{k}</dt>
                  <dd className={k === "TrxID" || k === p.submittedTrx ? "text-code text-ink" : "text-body-sm text-ink"}>{v}</dd>
                </div>
              ))}
            {x.customer ? (
              <div>
                <dt className="text-caption text-muted">{p.customerRecord}</dt>
                <dd>
                  <Link to={lp(`/admin/customers/${x.customer.id}`)} className="text-body-sm text-primary underline underline-offset-4">
                    {x.customer.name || (x.customer.phone ? formatPhone(x.customer.phone, locale) : x.customer.email)}
                  </Link>
                </dd>
              </div>
            ) : null}
            {x.wallet ? (
              <div>
                <dt className="text-caption text-muted">{p.wallet}</dt>
                <dd className="mt-xxs flex items-center gap-xs text-body-sm text-ink">
                  <ProviderBadge provider={x.wallet.provider} logoUrl={x.wallet.logoUrl} size="sm" /> {x.wallet.label}
                  <span className="text-code text-muted">{formatPhone(x.wallet.number, locale)}</span>
                </dd>
              </div>
            ) : null}
          </dl>
          {x.answers.length ? (
            <dl className="mt-md grid gap-sm border-t border-hairline-soft pt-md sm:grid-cols-2">
              {x.answers.map((a, i) => (
                <div key={i}>
                  <dt className="text-caption text-muted">{a.label}</dt>
                  <dd className="whitespace-pre-line text-body-sm text-ink">{a.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {x.metadata ? (
            <div className="mt-md">
              <p className="text-caption text-muted">{p.metadata}</p>
              <pre className="mt-xxs overflow-x-auto rounded-md bg-surface-soft p-sm text-code text-ink">{x.metadata}</pre>
            </div>
          ) : null}
          {x.sms ? (
            <figure className="mt-md max-w-[34rem]">
              <figcaption className="mb-xxs flex items-center gap-xxs text-caption text-muted">
                <MessageSquareText className="size-3.5" aria-hidden /> {p.proof} · {formatDateTime(x.sms.receivedAt, locale, timeZone)}
              </figcaption>
              <p className="whitespace-pre-line break-words rounded-lg rounded-tl-xs bg-surface-dark px-md py-sm text-body-sm text-on-dark">{x.sms.body}</p>
            </figure>
          ) : null}
        </Panel>

        {x.submission.length || x.method ? (
          <Panel title={p.proofTitle}>
            {x.method ? (
              <p className="mb-sm flex items-center gap-xs text-body-sm text-ink">
                <MethodBadge kind={x.method.kind} logoUrl={x.method.logoUrl} label={x.method.label} size="sm" /> {x.method.label}
                {x.submittedAt ? <span className="text-caption text-muted">· {formatDateTime(x.submittedAt, locale, timeZone)}</span> : null}
              </p>
            ) : null}
            <dl className="grid gap-sm sm:grid-cols-2">
              {x.submission.map((f, i) => (
                <div key={i} className={f.type === "textarea" || f.type === "file" ? "sm:col-span-2" : undefined}>
                  <dt className="text-caption text-muted">{f.label}</dt>
                  <dd className="mt-xxs text-body-sm text-ink">
                    {f.type === "file" ? (
                      <a href={f.value} target="_blank" rel="noreferrer" className="inline-flex flex-col gap-xxs text-primary underline underline-offset-4">
                        {/\.pdf$/i.test(f.value) ? p.openPdf : <img src={f.value} alt={f.label} className="max-h-72 max-w-full rounded-md border border-hairline object-contain" />}
                      </a>
                    ) : (
                      <span className={f.type === "textarea" ? "whitespace-pre-line" : "text-code"}>{f.value}</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
            {x.reviewNote && x.status !== "REVIEW" ? <p className="mt-sm rounded-md bg-error-soft p-sm text-body-sm text-error">{interpolate(p.lastRejected, { note: x.reviewNote })}</p> : null}
            {x.status === "REVIEW" ? (
              <div className="mt-md grid gap-md border-t border-hairline-soft pt-md sm:grid-cols-2">
                <Form method="post" className="flex flex-col gap-sm">
                  <input type="hidden" name="intent" value="approve-proof" />
                  <Field label={p.received} name="received" type="number" min={0.01} step="0.01" required defaultValue={String((x.method && x.payableMinor != null ? x.payableMinor : x.amountMinor + x.feeMinor) / 100)} hint={p.receivedHint} />
                  <Field label={p.noteOptional} name="note" maxLength={300} />
                  <ConfirmButton className={`${smallPrimary} self-start`} confirm={{ tone: "primary", body: p.approveConfirm, confirmLabel: p.approve }}>
                    {p.approve}
                  </ConfirmButton>
                </Form>
                <Form method="post" className="flex flex-col gap-sm">
                  <input type="hidden" name="intent" value="reject-proof" />
                  <TextArea label={p.rejectReason} name="note" rows={3} required minLength={3} maxLength={300} placeholder={p.rejectPlaceholder} />
                  <ConfirmButton className={`${smallBtn} self-start`} confirm={{ tone: "danger", body: p.rejectConfirm, confirmLabel: p.reject }}>
                    {p.reject}
                  </ConfirmButton>
                </Form>
              </div>
            ) : null}
          </Panel>
        ) : null}

        {x.awaitingSms ? (
          <Panel title={p.smartTitle}>
            <p className="mb-sm text-body-sm text-muted">{p.smartHint}</p>
            <Form method="post" className="flex flex-col gap-sm">
              <TextArea label={p.smartNote} name="note" rows={2} required minLength={3} maxLength={300} placeholder={p.smartNotePlaceholder} />
              <div className="flex flex-wrap gap-xs">
                <ConfirmButton name="intent" value="smart-confirm" className={smallPrimary} confirm={{ tone: "primary", body: p.smartConfirmBody, confirmLabel: p.smartConfirm }}>
                  {p.smartConfirm}
                </ConfirmButton>
                {loaderData.isAdmin ? (
                  <ConfirmButton name="intent" value="smart-reverse" className={smallBtn} confirm={{ tone: "danger", body: p.smartReverseBody, confirmLabel: p.smartReverse }}>
                    {p.smartReverse}
                  </ConfirmButton>
                ) : null}
              </div>
            </Form>
          </Panel>
        ) : null}

        {open ? (
          <Panel title={p.settle}>
            <p className="mb-sm text-body-sm text-muted">{p.settleHint}</p>
            <Table>
              <thead>
                <tr>
                  <th>{t.admin.sms.received}</th>
                  <th>{t.admin.sms.wallet}</th>
                  <th>{p.amount}</th>
                  <th>TrxID</th>
                  <th>{p.payer}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {candidates.map((s) => (
                  <tr key={s.id}>
                    <td className="whitespace-nowrap">{formatDateTime(s.receivedAt, locale, timeZone)}</td>
                    <td>
                      {s.provider ? (
                        <span className="flex items-center gap-xs">
                          <ProviderBadge provider={s.provider} logoUrl={s.wallet?.logoUrl} size="sm" />
                          <span className="text-body-sm">{s.wallet?.label ?? PROVIDER_NAMES[s.provider]}</span>
                        </span>
                      ) : (
                        <span className="flex items-center gap-xs">
                          <MethodBadge kind="QR" logoUrl={s.method?.logoUrl} label={s.method?.label ?? s.sender} size="sm" />
                          <span className="text-body-sm">{s.method?.label ?? s.sender}</span>
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap font-semibold">{formatPrice(s.amountMinor, locale)}</td>
                    <td className="text-code">{s.trxId ?? "—"}</td>
                    <td className="whitespace-nowrap text-code">{s.payerNumber ? formatPhone(s.payerNumber, locale) : "—"}</td>
                    <td>
                      <Form method="post" className="flex justify-end">
                        <input type="hidden" name="intent" value="match" />
                        <input type="hidden" name="smsId" value={s.id} />
                        <ConfirmButton className={smallPrimary} confirm={{ tone: "primary", body: p.useSmsConfirm, confirmLabel: p.useSms }}>
                          {p.useSms}
                        </ConfirmButton>
                      </Form>
                    </td>
                  </tr>
                ))}
                {!candidates.length ? <EmptyRow colSpan={6}>{p.noCandidates}</EmptyRow> : null}
              </tbody>
            </Table>
            {loaderData.isAdmin ? (
              <Form method="post" className="mt-md flex flex-col gap-sm border-t border-hairline-soft pt-md">
                <input type="hidden" name="intent" value="paid-without-sms" />
                <TextArea label={p.withoutSms} name="note" rows={2} required minLength={3} maxLength={300} placeholder={p.notePlaceholder} />
                <ConfirmButton className={`${smallBtn} self-start`} confirm={{ tone: "primary", body: p.withoutSmsConfirm, confirmLabel: p.markPaid }}>
                  {p.markPaid}
                </ConfirmButton>
              </Form>
            ) : null}
          </Panel>
        ) : null}

        {/* Cancelling stays possible even when the try can't be paid by hand any more. */}
        {x.status === "PENDING" ? (
          <Panel title={p.cancel}>
            <Form method="post">
              <input type="hidden" name="intent" value="cancel" />
              <ConfirmButton className={smallBtn} confirm={{ tone: "danger", body: p.cancelConfirm, confirmLabel: p.cancel }}>
                {p.cancel}
              </ConfirmButton>
            </Form>
          </Panel>
        ) : null}

        {x.refunds.length || (x.refundable > 0 && loaderData.isAdmin) ? (
          <Panel title={p.refunds}>
            {x.refunds.length ? (
              <ul className="mb-md grid gap-xs text-body-sm">
                {x.refunds.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-xs border-b border-hairline-soft pb-xs last:border-b-0">
                    <span>
                      <span className="font-semibold text-ink">{formatPrice(r.amountMinor, locale)}</span> <span className="text-muted">“{r.note}”</span>
                    </span>
                    <span className="text-caption text-muted">
                      {formatDateTime(r.at, locale, timeZone)}
                      {r.by ? ` · ${r.by}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {x.refundable > 0 && loaderData.isAdmin ? (
              // Keyed by what's refunded so far: after each refund the form starts again with the new remainder.
              <Form key={x.refundedMinor} method="post" className="grid gap-sm sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-end">
                <input type="hidden" name="intent" value="refund" />
                <Field label={p.refundAmount} name="amount" type="number" min={0.01} max={x.refundable / 100} step="0.01" required defaultValue={String(x.refundable / 100)} />
                <Field label={p.refundNote} name="note" required minLength={3} maxLength={300} placeholder={p.refundNotePlaceholder} />
                <ConfirmButton className={smallBtn} confirm={{ tone: "danger", body: p.refundConfirm, confirmLabel: p.refund }}>
                  {p.refund}
                </ConfirmButton>
                <p className="text-caption text-muted sm:col-span-3">{interpolate(p.refundHint, { amount: formatPrice(x.refundable, locale) })}</p>
              </Form>
            ) : null}
          </Panel>
        ) : null}

        {deliveries.length ? (
          <Panel title={t.admin.apps.deliveries}>
            <Table>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="whitespace-nowrap">{formatDateTime(d.at, locale, timeZone)}</td>
                    <td className="text-code">{d.event}</td>
                    <td>
                      <Pill className={webhookTone[d.status]}>{t.admin.apps.statuses[d.status]}</Pill>
                    </td>
                    <td className="text-caption">{deliveryProblem(t, d.code, d.error)}</td>
                    <td>
                      <Form method="post" className="flex justify-end">
                        <input type="hidden" name="intent" value="redeliver" />
                        <input type="hidden" name="deliveryId" value={d.id} />
                        <button type="submit" className={smallBtn}>
                          {t.admin.apps.resend}
                        </button>
                      </Form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Panel>
        ) : null}

        <Panel title={p.history}>
          <ol className="flex flex-col gap-sm">
            {events.map((e) => (
              <li key={e.id} className="flex flex-col gap-xxs border-l-2 border-hairline pl-sm sm:flex-row sm:items-baseline sm:gap-sm">
                <span className="whitespace-nowrap text-caption text-muted">{formatDateTime(e.at, locale, timeZone)}</span>
                <span className="text-body-sm text-ink">
                  {p.events[e.type]}
                  {e.trxId ? <span className="ml-xs text-code text-muted">{e.trxId}</span> : null}
                  {e.by ? <span className="text-muted"> · {e.by}</span> : null}
                  {e.note === "smart" || e.note === "amount_low" ? (
                    <span className="block text-caption text-muted">{e.note === "smart" ? p.eventSmart : p.eventShort}</span>
                  ) : e.note ? (
                    <span className="block text-caption text-muted">“{e.note}”</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </div>
  );
}
