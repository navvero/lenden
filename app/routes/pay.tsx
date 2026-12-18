import { clsx } from "clsx";
import QRCode from "qrcode";
import { metaT } from "~/lib/meta";
import { Check, CircleAlert, FileClock, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { data, Form, redirect, useNavigation, useRevalidator } from "react-router";
import type { Route } from "./+types/pay";
import { RichContent } from "~/components/ui/RichContent";
import { Button } from "~/components/ui/Button";
import { CopyButton } from "~/components/ui/CopyButton";
import { MethodBadge } from "~/components/methods/MethodBadge";
import { PROVIDER_BG, ProviderBadge } from "~/components/wallet/ProviderBadge";
import { ChosenHeader, CopyRow, LiveStatus, MethodTile, NumberedSteps, OrderSummary, StepIndicator, TextAction } from "~/components/checkout/CheckoutParts";
import { CheckoutContact, CheckoutShell } from "~/components/layout/CheckoutShell";
import { returnUrl } from "~/lib/apps.server";
import { dynamicQr } from "~/lib/bangla-qr";
import { db } from "~/lib/db.server";
import { formatDateTime, formatPrice, localizeDigits } from "~/lib/format";
import { getDictionary, interpolate, localizePath, pick } from "~/lib/i18n";
import { methodFields, methodsFor, PROOF_ACCEPT, submitProof } from "~/lib/methods.server";
import { isWaiting } from "~/lib/payment-state";
import { expireStalePayments, normalizeTrxId, reserveExactAmount, reserveQrAmount, submitPayer, submitTrxId, TRX_ID, WAIT_FOR_SMS_MS, walletsFor } from "~/lib/payments.server";
import { formatLocalPhone } from "~/lib/phone";
import { bdPhone } from "~/lib/validation";
import { PhoneField } from "~/components/ui/PhoneField";
import { clientIp, hit, isLimited } from "~/lib/rate-limit.server";
import { requireLocale } from "~/lib/route.server";
import { checkoutBusiness, getGeneralSettings } from "~/lib/settings.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useT } from "~/lib/use-app";
import { feeFor, PROVIDER_NAMES, walletName } from "~/lib/wallets";

type BankKey = "bankName" | "accountName" | "accountNumber" | "branch" | "routingNumber" | "swift";

/** The public checkout page a payer opens. Everything here is in the payer's language. */
export async function loader({ params, url }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await expireStalePayments();
  const payment = await db.payment.findUnique({ where: { publicId: params.publicId }, include: { wallet: true, method: true } });
  if (!payment) throw data("Not Found", { status: 404 });
  const general = await getGeneralSettings();
  const open = payment.status === "PENDING";
  const [wallets, usable, methods] = open
    ? await Promise.all([walletsFor(payment.amountMinor), walletsFor(payment.amountMinor, { dailyLimit: false }), methodsFor(payment.amountMinor)])
    : [[], [], []];
  // "?pick=1" reopens the picker even when the payer already chose a wallet.
  const picking = url.searchParams.has("pick");
  // A payer coming back to a dynamic QR payment sees its QR again.
  const methodId = url.searchParams.get("method") ?? (!picking && !url.searchParams.has("wallet") && payment.methodId && payment.payableMinor != null ? payment.methodId : null);
  const chosenMethod = methods.find((m) => m.id === methodId) ?? null;
  // Dynamic Bangla QR: a QR with this payment's unique amount; "?proof=1" falls back to sending proof.
  const qrMethod = chosenMethod?.kind === "QR" && chosenMethod.qrMode === "DYNAMIC" && chosenMethod.qrPayload && !url.searchParams.has("proof") ? chosenMethod : null;
  const qrPayableMinor = qrMethod ? await reserveQrAmount(payment, qrMethod) : null;
  const qrText = qrMethod?.qrPayload && qrPayableMinor != null ? dynamicQr(qrMethod.qrPayload, qrPayableMinor, payment.publicId) : null;
  const qrSvg = qrText ? await QRCode.toString(qrText, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#111111", light: "#FFFFFF" } }) : null;
  const requested = url.searchParams.get("wallet") ?? (!picking && (payment.submittedTrxId || payment.submittedPayer || payment.payableMinor != null) ? payment.walletId : null);
  // The chosen wallet stays chosen even when the payer's own money has since filled its daily limit.
  const chosenWallet = usable.find((w) => w.id === requested) ?? null;
  // Exact-amount wallets: hold a unique amount for this payer while they stay on that wallet.
  const payableMinor = chosenWallet?.exactAmount && !payment.submittedTrxId ? await reserveExactAmount(payment, chosenWallet) : null;
  // Past its time, but money the payer may already have sent (a TrxID, a number, an exact amount shown)
  // can still pay it for a while: the page keeps checking instead of saying it expired.
  const late = (payment.status === "EXPIRED" || (open && payment.expiresAt <= new Date())) && Boolean(payment.submittedTrxId || payment.submittedPayer || payment.payableMinor != null) && payment.expiresAt.getTime() > Date.now() - WAIT_FOR_SMS_MS;
  // Back to the app that asked for the payment: its success page once paid, otherwise its cancel page.
  const back = payment.status === "PAID" ? payment.successUrl : payment.cancelUrl;
  return {
    locale,
    business: checkoutBusiness(general),
    payment: {
      publicId: payment.publicId,
      status: payment.status,
      amountMinor: payment.amountMinor,
      feeMinor: payment.feeMinor,
      paidAmountMinor: payment.paidAmountMinor,
      description: payment.description,
      expiresAt: payment.expiresAt.toISOString(),
      submittedTrxId: payment.submittedTrxId,
      submittedPayer: payment.submittedPayer,
      walletId: payment.walletId,
      trxId: payment.trxId,
      paidAt: payment.paidAt?.toISOString() ?? null,
      wallet: payment.wallet ? { provider: payment.wallet.provider, label: payment.wallet.label } : null,
      method: payment.method ? { kind: payment.method.kind, label: payment.method.label } : null,
      submittedAt: payment.submittedAt?.toISOString() ?? null,
      reviewNote: payment.reviewNote,
      // The unique amount a dynamic QR asked for: what the payer sent, so what proof and review show.
      payableMinor: payment.methodId && payment.payableMinor != null ? payment.payableMinor : null,
      methodId: payment.methodId,
    },
    late,
    // A refunded payment has no page to go back to: its order was settled and undone.
    backUrl: back && payment.status !== "REFUNDED" ? returnUrl(back, payment.publicId, payment.status) : null,
    wallets: (chosenWallet && !wallets.some((w) => w.id === chosenWallet.id) ? [...wallets, chosenWallet] : wallets).map((w) => ({
      id: w.id,
      provider: w.provider,
      type: w.type,
      label: w.label,
      number: w.number,
      logoUrl: w.logoUrl,
      qrUrl: w.qrUrl,
      feeMinor: feeFor(w, payment.amountMinor),
      matchByPayer: w.matchByPayer,
      instructions: pick(w, "instructions", locale),
    })),
    chosen: chosenMethod ? null : (chosenWallet?.id ?? null),
    payableMinor: chosenMethod ? null : payableMinor,
    methods: methods.map((m) => ({ id: m.id, kind: m.kind, label: m.label, logoUrl: m.logoUrl, feeMinor: feeFor(m, payment.amountMinor) })),
    method: chosenMethod
      ? {
          id: chosenMethod.id,
          feeMinor: feeFor(chosenMethod, payment.amountMinor),
          kind: chosenMethod.kind,
          label: chosenMethod.label,
          qrUrl: chosenMethod.qrUrl,
          dynamic: qrSvg && qrPayableMinor != null ? { svg: qrSvg, payableMinor: qrPayableMinor } : null,
          bank: [
            ["bankName", chosenMethod.bankName],
            ["accountName", chosenMethod.accountName],
            ["accountNumber", chosenMethod.accountNumber],
            ["branch", chosenMethod.branch],
            ["routingNumber", chosenMethod.routingNumber],
            ["swift", chosenMethod.swift],
          ].filter(([, v]) => v) as [BankKey, string][],
          instructions: pick(chosenMethod, "instructions", locale),
          fields: methodFields(chosenMethod).map((f) => ({ id: f.id, type: f.type, label: pick(f, "label", locale), required: f.required, options: f.options })),
        }
      : null,
    proofAccept: PROOF_ACCEPT,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale).checkout;
  const form = await request.formData();
  const payment = await db.payment.findUnique({ where: { publicId: params.publicId } });
  if (!payment) throw data("Not Found", { status: 404 });
  // 10 wrong tries per payment and network every 15 minutes.
  const limitKey = `trx:${clientIp(request)}:${payment.id}`;
  if (isLimited(limitKey, 10)) return data({ error: t.errors.tooMany }, { status: 429 });
  if (payment.locale !== locale) await db.payment.update({ where: { id: payment.id }, data: { locale } });

  // Bank transfer / QR: the payer sends proof for staff to check.
  if (form.has("methodId")) {
    const method = (await methodsFor(payment.amountMinor)).find((m) => m.id === String(form.get("methodId")));
    if (!method) return data({ error: t.errors.wallet }, { status: 400 });
    const result = await submitProof(payment, method, form, locale);
    if (!result.ok) {
      hit(limitKey, 15 * 60 * 1000);
      return data({ error: result.problem === "required" ? interpolate(t.errors.required, { field: result.field ?? "" }) : t.errors[result.problem] }, { status: 400 });
    }
    throw redirect(localizePath(`/pay/${payment.publicId}`, locale));
  }

  // Payer-number wallets: the payer says which number they send from.
  if (form.has("payerNumber")) {
    const phone = bdPhone.safeParse(String(form.get("payerNumber") ?? ""));
    if (!phone.success) return data({ error: t.errors.payerNumber }, { status: 400 });
    const wallet = (await walletsFor(payment.amountMinor, { dailyLimit: false })).find((w) => w.id === String(form.get("walletId") ?? "") && w.matchByPayer);
    if (!wallet) return data({ error: t.errors.wallet }, { status: 400 });
    const result = await submitPayer(payment, wallet, phone.data);
    if (!result.ok) {
      hit(limitKey, 15 * 60 * 1000);
      return data({ error: t.errors[result.problem] }, { status: 400 });
    }
    throw redirect(localizePath(`/pay/${payment.publicId}`, locale));
  }

  const trxId = normalizeTrxId(String(form.get("trxId") ?? ""));
  if (!TRX_ID.test(trxId)) return data({ error: t.errors.format }, { status: 400 });
  const wallet = (await walletsFor(payment.amountMinor, { dailyLimit: false })).find((w) => w.id === String(form.get("walletId") ?? ""));
  if (!wallet) return data({ error: t.errors.wallet }, { status: 400 });
  const result = await submitTrxId(payment, wallet, trxId);
  if (!result.ok) {
    hit(limitKey, 15 * 60 * 1000);
    return data({ error: t.errors[result.problem] }, { status: 400 });
  }
  throw redirect(localizePath(`/pay/${payment.publicId}`, locale));
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) => {
  const t = metaT(matches);
  const name = loaderData?.business.name || t.brand.name;
  return [{ title: `${t.checkout.title} · ${name}` }, { name: "robots", content: "noindex, nofollow" }];
};

/** mm:ss until `until`, updated every second; null once past. */
function useCountdown(until: string) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (now === null) return "";
  const left = Math.max(0, Math.floor((new Date(until).getTime() - now) / 1000));
  if (!left) return null;
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(s).padStart(2, "0")}`;
}

export default function Pay({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const c = t.checkout;
  const locale = useLocale();
  const timeZone = useTimeZone();
  const { business, payment, wallets, chosen, backUrl, payableMinor, methods, method, proofAccept } = loaderData;
  const busy = useNavigation().state !== "idle";
  const revalidator = useRevalidator();
  const countdown = useCountdown(payment.expiresAt);
  const waiting = isWaiting(payment);
  const exact = payment.status === "PENDING" && (payableMinor != null || Boolean(method?.dynamic));
  const late = loaderData.late;
  // Payer-number wallets ask for the sending number; the payer can switch to the TrxID instead.
  const [useTrx, setUseTrx] = useState(false);
  // "Use my number instead" after a TrxID was given: the number form again.
  const [preferNumber, setPreferNumber] = useState(false);
  // "Wrong number?" / "Wrong TrxID?" reopen the form while the payment waits.
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<"wallets" | "methods">(wallets.length ? "wallets" : "methods");

  // While the payer waits (a number or TrxID given, or an exact amount shown), look for the SMS every few seconds.
  useEffect(() => {
    if (!waiting && !exact && !late) return;
    const timer = setInterval(() => {
      if (revalidator.state === "idle" && document.visibilityState === "visible") void revalidator.revalidate();
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, exact, late, revalidator]);

  if (payment.status === "PAID") {
    return (
      <CheckoutShell business={business}>
        <section className="overflow-hidden rounded-xl bg-canvas shadow-raised">
          <div className="relative bg-surface-dark px-lg pb-xl pt-xl text-center text-on-dark">
            <span className="mx-auto inline-flex size-16 animate-stamp items-center justify-center rounded-full bg-success text-white ring-8 ring-success/25">
              <Check className="size-8" strokeWidth={3} aria-hidden />
            </span>
            <h1 className="mt-md text-display-sm text-on-dark">{c.paidTitle}</h1>
            <p className="mt-xxs text-body-sm text-on-dark-soft">{c.paidBody}</p>
            <p className="mt-md text-display-lg text-accent tabular-nums">{formatPrice(payment.paidAmountMinor ?? payment.amountMinor + payment.feeMinor, locale)}</p>
            <div className="absolute inset-x-0 bottom-0 h-1.5 bg-stripe" aria-hidden />
          </div>
          <Perforation />
          <dl className="grid gap-sm px-lg pb-lg pt-xs text-body-sm">
            {payment.description ? <Row label={c.for} value={payment.description} /> : null}
            {payment.wallet ? <Row label={c.paidTo} value={walletName(payment.wallet)} /> : null}
            {payment.method ? <Row label={c.paidTo} value={payment.method.label} /> : null}
            {payment.trxId ? <Row label="TrxID" value={payment.trxId} code /> : null}
            {payment.paidAt ? <Row label={c.paidAt} value={formatDateTime(payment.paidAt, locale, timeZone)} /> : null}
            <Row label={c.paymentId} value={payment.publicId} code />
          </dl>
          {backUrl ? (
            <div className="px-lg pb-lg">
              <BackLink href={backUrl} label={c.backToSite} auto />
            </div>
          ) : null}
        </section>
      </CheckoutShell>
    );
  }

  if (payment.status === "REVIEW") {
    return (
      <CheckoutShell business={business}>
        <section className="rounded-xl border border-hairline bg-canvas p-lg text-center shadow-raised sm:p-xl">
          <span className="mx-auto inline-flex size-16 items-center justify-center rounded-full border-2 border-dashed border-accent-ink/40 bg-accent-soft text-accent-ink">
            <FileClock className="size-7" aria-hidden />
          </span>
          <h1 className="mt-sm text-display-sm">{c.reviewTitle}</h1>
          <p className="mt-xxs text-body-sm text-muted">{c.reviewBody}</p>
          <dl className="mt-lg grid gap-sm text-left text-body-sm">
            <Row label={c.amount} value={formatPrice(payment.payableMinor ?? payment.amountMinor + payment.feeMinor, locale)} />
            {payment.description ? <Row label={c.for} value={payment.description} /> : null}
            {payment.method ? <Row label={c.paidTo} value={payment.method.label} /> : null}
            {payment.submittedAt ? <Row label={c.sentAt} value={formatDateTime(payment.submittedAt, locale, timeZone)} /> : null}
          </dl>
          <CheckoutContact business={business} />
        </section>
      </CheckoutShell>
    );
  }

  if (late) {
    return (
      <CheckoutShell business={business}>
        <section className="rounded-xl border border-hairline bg-canvas p-lg text-center shadow-raised sm:p-xl">
          <LiveStatus title={c.lateTitle} body={c.lateBody} />
          <CheckoutContact business={business} />
          {/* A payer who only looked and didn't pay can still go back. */}
          {backUrl ? <BackLink href={backUrl} label={c.backToSite} /> : null}
        </section>
      </CheckoutShell>
    );
  }

  if (payment.status !== "PENDING" || countdown === null) {
    const cancelled = payment.status === "CANCELLED";
    const refunded = payment.status === "REFUNDED";
    return (
      <CheckoutShell business={business}>
        <section className="rounded-xl border border-hairline bg-canvas p-lg text-center shadow-raised sm:p-xl">
          <span className="mx-auto inline-flex size-16 items-center justify-center rounded-full bg-surface-card text-muted">
            <CircleAlert className="size-7" aria-hidden />
          </span>
          <h1 className="mt-sm text-display-sm">{refunded ? c.refundedTitle : cancelled ? c.cancelledTitle : c.expiredTitle}</h1>
          <p className="mt-xxs text-body-sm text-muted">{refunded ? c.refundedBody : cancelled ? c.cancelledBody : c.expiredBody}</p>
          <CheckoutContact business={business} />
          {backUrl ? <BackLink href={backUrl} label={c.backToSite} /> : null}
        </section>
      </CheckoutShell>
    );
  }

  const wallet = method ? null : (wallets.find((w) => w.id === chosen) ?? null);
  // The number the payer gave applies to this wallet only.
  const payerGiven = Boolean(wallet && payment.submittedPayer && payment.walletId === wallet.id);
  const trxGiven = Boolean(wallet && payment.submittedTrxId && payment.walletId === wallet.id);
  // A TrxID already given on this wallet is shown as such, also after a reload, until the payer asks for the number form.
  const askNumber = Boolean(wallet?.matchByPayer && !exact && !useTrx && (!trxGiven || preferNumber) && (!payerGiven || editing));
  const step: 0 | 1 | 2 = method ? 2 : !wallet ? 0 : askNumber ? 1 : 2;
  const feeMinor = method ? method.feeMinor : wallet ? wallet.feeMinor : null;
  const dueMinor = payment.amountMinor + (feeMinor ?? 0);
  // Falling back to proof after a dynamic QR: the payer was asked for (and likely sent) its unique amount.
  const proofAmount = method && method.id === payment.methodId && payment.payableMinor != null ? payment.payableMinor : dueMinor;
  const sendDisplay = (minor: number) => formatPrice(minor, locale);
  const local = (number: string) => formatLocalPhone(number, locale);
  const error = actionData?.error ? (
    <p role="alert" className="rounded-md bg-error-soft p-sm text-body-sm text-error">
      {actionData.error}
    </p>
  ) : null;

  return (
    <CheckoutShell business={business}>
      <div className="grid gap-md">
        <OrderSummary description={payment.description} amountMinor={payment.amountMinor} feeMinor={feeMinor} countdown={countdown || null} publicId={payment.publicId} />

        {payment.reviewNote && !waiting ? (
          <p role="alert" className="rounded-md bg-error-soft p-sm text-body-sm text-error">
            {interpolate(c.proofRejected, { note: payment.reviewNote })}
          </p>
        ) : null}

        {!wallets.length && !methods.length ? (
          <section className="rounded-xl border border-hairline bg-canvas p-lg text-center shadow-raised">
            <p className="text-body-sm text-body">{c.noWallets}</p>
            <CheckoutContact business={business} />
          </section>
        ) : (
          <section className="overflow-hidden rounded-xl border border-hairline bg-canvas shadow-raised">
            <div className="border-b border-hairline-soft bg-surface-soft/60 px-md py-sm sm:px-lg">
              <StepIndicator current={step} />
            </div>

            {step === 0 ? (
              <div className="p-md sm:p-lg">
                <h1 className="text-title-lg text-ink">{c.payWith}</h1>
                {wallets.length && methods.length ? (
                  <div className="mt-sm grid grid-cols-2 gap-xxs rounded-lg bg-surface-card p-xxs" role="tablist">
                    {(["wallets", "methods"] as const).map((key) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={tab === key}
                        onClick={() => setTab(key)}
                        className={clsx("h-10 rounded-md text-caption font-semibold transition-colors", tab === key ? "bg-canvas text-ink shadow-subtle" : "text-muted hover:text-ink")}
                      >
                        {c.tabs[key]}
                      </button>
                    ))}
                  </div>
                ) : null}
                <ul className="mt-sm grid grid-cols-2 gap-xs sm:grid-cols-3">
                  {tab === "wallets"
                    ? wallets.map((w) => (
                        <li key={w.id}>
                          <MethodTile
                            to={`?wallet=${w.id}`}
                            badge={<ProviderBadge provider={w.provider} logoUrl={w.logoUrl} size="lg" />}
                            name={PROVIDER_NAMES[w.provider]}
                            caption={`${w.label} · ${c.howTo[w.type]}`}
                            feeMinor={w.feeMinor}
                          />
                        </li>
                      ))
                    : methods.map((m) => (
                        <li key={m.id}>
                          <MethodTile to={`?method=${m.id}`} badge={<MethodBadge kind={m.kind} logoUrl={m.logoUrl} label={m.label} size="lg" />} name={m.label} caption={c.methodKinds[m.kind]} feeMinor={m.feeMinor} />
                        </li>
                      ))}
                </ul>
                <p className="mt-md flex items-start gap-xs text-caption text-muted">
                  <ShieldCheck className="mt-[1px] size-4 shrink-0 text-success" aria-hidden />
                  {interpolate(c.directNote, { business: business.name || t.brand.name })}
                </p>
              </div>
            ) : null}

            {wallet ? (
              <ChosenHeader
                badge={<ProviderBadge provider={wallet.provider} logoUrl={wallet.logoUrl} />}
                name={PROVIDER_NAMES[wallet.provider]}
                caption={`${wallet.label} · ${c.howTo[wallet.type]}`}
                stripClass={PROVIDER_BG[wallet.provider]}
                changeTo="?pick=1"
              />
            ) : null}
            {method ? (
              <ChosenHeader badge={<MethodBadge kind={method.kind} label={method.label} />} name={method.label} caption={c.methodKinds[method.kind]} stripClass="bg-ink" changeTo="?pick=1" />
            ) : null}

            {wallet && askNumber ? (
              <div className="p-md sm:p-lg">
                <h1 className="text-title-lg text-ink">{interpolate(c.numberTitle, { provider: PROVIDER_NAMES[wallet.provider] })}</h1>
                <p className="mt-xxs text-body-sm text-muted">{c.numberBody}</p>
                <Form method="post" className="mt-md flex flex-col gap-sm" noValidate>
                  <input type="hidden" name="walletId" value={wallet.id} />
                  <PhoneField label={interpolate(c.payerLabel, { provider: PROVIDER_NAMES[wallet.provider] })} name="payerNumber" defaultValue={payment.submittedPayer ?? undefined} required />
                  {error}
                  <Button type="submit" disabled={busy} className="w-full">
                    {busy ? t.common.loading : c.continue}
                  </Button>
                </Form>
                <div className="mt-sm text-center">
                  <TextAction onClick={() => setUseTrx(true)}>{c.useTrxInstead}</TextAction>
                </div>
              </div>
            ) : null}

            {wallet && !askNumber ? (
              <div className="grid gap-md p-md sm:p-lg">
                <h1 className="text-title-lg text-ink">{interpolate(c.sendTitle, { amount: sendDisplay(payableMinor ?? dueMinor), provider: PROVIDER_NAMES[wallet.provider] })}</h1>
                <div className="grid gap-xs">
                  <CopyRow label={c.sendTo} value={`0${wallet.number.slice(4)}`} display={local(wallet.number)} />
                  <CopyRow
                    label={exact ? c.sendExact : c.sendAmount}
                    value={payableMinor != null ? (payableMinor / 100).toFixed(2) : String(dueMinor / 100)}
                    display={sendDisplay(payableMinor ?? dueMinor)}
                    emphasis={exact}
                  />
                </div>
                {wallet.qrUrl ? (
                  <div className="rounded-lg bg-surface-soft p-md text-center">
                    <img src={wallet.qrUrl} alt={interpolate(c.walletQrAlt, { provider: PROVIDER_NAMES[wallet.provider] })} className="mx-auto size-56 rounded-md bg-canvas object-contain" />
                    <p className="mt-xs text-caption text-muted">{interpolate(c.walletQr, { provider: PROVIDER_NAMES[wallet.provider], amount: sendDisplay(payableMinor ?? dueMinor) })}</p>
                  </div>
                ) : null}
                {wallet.instructions ? (
                  <RichContent value={wallet.instructions} className="text-body-sm" />
                ) : (
                  <NumberedSteps
                    steps={c.steps[wallet.type].map((s) => interpolate(s, { provider: PROVIDER_NAMES[wallet.provider], number: local(wallet.number), amount: sendDisplay(payableMinor ?? dueMinor) }))}
                  />
                )}

                {exact && !useTrx ? (
                  <LiveStatus title={c.waitingTitle} body={c.exactHint}>
                    {/* Sent a slightly different amount? The TrxID still works. */}
                    <TextAction onClick={() => setUseTrx(true)}>{c.exactUseTrx}</TextAction>
                  </LiveStatus>
                ) : wallet.matchByPayer && !useTrx && payerGiven ? (
                  <LiveStatus title={c.waitingTitle} body={interpolate(c.waitingPayerBody, { number: local(payment.submittedPayer ?? "") })}>
                    <TextAction onClick={() => setEditing(true)}>{c.wrongPayer}</TextAction>
                    <TextAction onClick={() => setUseTrx(true)}>{c.useTrxInstead}</TextAction>
                  </LiveStatus>
                ) : trxGiven && !editing ? (
                  <LiveStatus title={c.waitingTitle} body={interpolate(c.waitingBody, { trx: payment.submittedTrxId ?? "" })}>
                    <TextAction onClick={() => setEditing(true)}>{c.wrongTrx}</TextAction>
                  </LiveStatus>
                ) : (
                  <Form method="post" className="flex flex-col gap-sm rounded-lg border border-hairline p-md" noValidate>
                    <input type="hidden" name="walletId" value={wallet.id} />
                    <label className="flex flex-col gap-xxs">
                      <span className="text-caption text-body-strong">{c.trxLabel}</span>
                      <input
                        name="trxId"
                        required
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        maxLength={24}
                        placeholder="8N7A6D5EE7"
                        className="h-14 rounded-md border border-hairline bg-canvas px-3.5 text-code text-[18px] uppercase tracking-wider text-ink outline-hidden transition-shadow hover:border-ink/25 focus:border-primary focus:ring-[3px] focus:ring-primary/20"
                      />
                      <span className="text-caption text-muted">{c.trxHint}</span>
                    </label>
                    {error}
                    <Button type="submit" disabled={busy} className="w-full">
                      {busy ? t.common.loading : c.verify}
                    </Button>
                    {exact ? (
                      <div className="text-center">
                        <TextAction onClick={() => setUseTrx(false)}>{c.exactBack}</TextAction>
                      </div>
                    ) : wallet.matchByPayer ? (
                      <div className="text-center">
                        <TextAction
                          onClick={() => {
                            setUseTrx(false);
                            setEditing(false);
                            setPreferNumber(true);
                          }}
                        >
                          {c.usePayerInstead}
                        </TextAction>
                      </div>
                    ) : null}
                  </Form>
                )}
              </div>
            ) : null}

            {method?.dynamic ? (
              <div className="grid gap-md p-md sm:p-lg">
                <h1 className="text-title-lg text-ink">{interpolate(c.qrDynamicTitle, { amount: sendDisplay(method.dynamic.payableMinor) })}</h1>
                <div className="rounded-lg bg-surface-soft p-md text-center">
                  <div
                    role="img"
                    aria-label={interpolate(c.qrDynamicAlt, { amount: sendDisplay(method.dynamic.payableMinor) })}
                    className="mx-auto size-60 rounded-md bg-white p-xs [&_svg]:size-full"
                    dangerouslySetInnerHTML={{ __html: method.dynamic.svg }}
                  />
                  <p className="mt-xs text-caption text-muted">{c.qrDynamicHint}</p>
                </div>
                <CopyRow label={c.sendExact} value={(method.dynamic.payableMinor / 100).toFixed(2)} display={sendDisplay(method.dynamic.payableMinor)} emphasis />
                {method.instructions ? <RichContent value={method.instructions} className="text-body-sm" /> : null}
                <LiveStatus title={c.waitingTitle} body={c.qrDynamicWaiting} />
                <p className="text-center text-caption text-muted">
                  {c.qrDynamicStuck}{" "}
                  <a href={`?method=${method.id}&proof=1`} className="font-semibold text-primary underline-offset-2 hover:underline">
                    {c.qrDynamicProof}
                  </a>
                </p>
              </div>
            ) : method ? (
              <div className="grid gap-md p-md sm:p-lg">
                <h1 className="text-title-lg text-ink">{method.kind === "QR" ? c.step2Qr : c.step2Bank}</h1>
                {method.kind === "QR" && method.qrUrl ? (
                  <div className="rounded-lg bg-surface-soft p-md text-center">
                    <img src={method.qrUrl} alt={method.label} className="mx-auto size-56 rounded-md bg-canvas object-contain" />
                    <p className="mt-xs text-caption text-muted">{c.qrHint}</p>
                  </div>
                ) : null}
                {method.bank.length ? (
                  <dl className="grid gap-xs rounded-lg bg-surface-soft p-sm text-body-sm">
                    {method.bank.map(([key, value]) => (
                      <div key={key} className="flex items-center justify-between gap-sm">
                        <span className="min-w-0">
                          <dt className="block text-caption text-muted">{c.bank[key]}</dt>
                          <dd className={clsx("block break-words text-ink", key === "accountNumber" || key === "routingNumber" || key === "swift" ? "text-code" : "")}>{value}</dd>
                        </span>
                        {key === "accountNumber" ? <CopyButton value={value} /> : null}
                      </div>
                    ))}
                  </dl>
                ) : null}
                <CopyRow label={c.sendAmount} value={String(proofAmount / 100)} display={sendDisplay(proofAmount)} />
                {method.instructions ? <RichContent value={method.instructions} className="text-body-sm" /> : null}

                <Form method="post" encType="multipart/form-data" className="flex flex-col gap-sm rounded-lg border border-hairline p-md" noValidate>
                  <h2 className="text-title-sm text-ink">{c.step3Proof}</h2>
                  <input type="hidden" name="methodId" value={method.id} />
                  {method.fields.map((f) => (
                    <label key={f.id} className="flex flex-col gap-xxs">
                      <span className="text-caption text-body-strong">
                        {f.label}
                        {f.required ? null : <span className="font-normal text-muted"> ({c.optional})</span>}
                      </span>
                      {f.type === "textarea" ? (
                        <textarea name={`field_${f.id}`} required={f.required} maxLength={1000} rows={3} className="rounded-md border border-hairline bg-canvas px-3.5 py-2.5 text-body-sm text-ink outline-hidden focus:border-primary focus:ring-[3px] focus:ring-primary/20" />
                      ) : f.type === "select" ? (
                        <select name={`field_${f.id}`} required={f.required} defaultValue="" className="h-12 rounded-md border border-hairline bg-canvas px-3 text-body-sm text-ink outline-hidden focus:border-primary focus:ring-[3px] focus:ring-primary/20">
                          <option value="" disabled>
                            {c.choose}
                          </option>
                          {f.options.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      ) : f.type === "file" ? (
                        <input
                          name={`field_${f.id}`}
                          type="file"
                          required={f.required}
                          accept={proofAccept}
                          className="rounded-md border border-dashed border-hairline bg-canvas p-sm text-body-sm text-ink file:mr-sm file:rounded-md file:border-0 file:bg-surface-card file:px-sm file:py-xxs file:text-caption file:font-semibold file:text-ink"
                        />
                      ) : (
                        <input name={`field_${f.id}`} required={f.required} maxLength={200} autoComplete="off" className="h-12 rounded-md border border-hairline bg-canvas px-3.5 text-body-sm text-ink outline-hidden focus:border-primary focus:ring-[3px] focus:ring-primary/20" />
                      )}
                      {f.type === "file" ? <span className="text-caption text-muted">{c.proofHint}</span> : null}
                    </label>
                  ))}
                  {error}
                  <Button type="submit" disabled={busy} className="w-full">
                    {busy ? t.common.loading : c.sendForReview}
                  </Button>
                </Form>
              </div>
            ) : null}
          </section>
        )}

        {/* Not once money may be on its way: a TrxID or number given, or an exact amount shown. */}
        {backUrl && !waiting && !exact ? (
          <p className="text-center">
            <a href={backUrl} className="text-caption text-muted underline underline-offset-4 hover:text-ink">
              {c.leave}
            </a>
          </p>
        ) : null}
      </div>
    </CheckoutShell>
  );
}

/** Button back to the app; with `auto`, it also goes there by itself after a few seconds. */
function BackLink({ href, label, auto }: { href: string; label: string; auto?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const [left, setLeft] = useState(auto ? 5 : 0);
  useEffect(() => {
    if (!auto) return;
    const timer = setInterval(() => setLeft((n) => (n > 0 ? n - 1 : 0)), 1000);
    return () => clearInterval(timer);
  }, [auto]);
  useEffect(() => {
    if (auto && left === 0 && /^https?:\/\//.test(href)) window.location.assign(href);
  }, [auto, left, href]);
  return (
    <div className="mt-lg">
      <a href={href} className="inline-flex h-12 w-full items-center justify-center rounded-md bg-primary px-5 text-button text-on-primary shadow-subtle transition-colors hover:bg-primary-active">
        {label}
      </a>
      {auto && left > 0 ? <p className="mt-xs text-caption text-muted">{interpolate(t.checkout.redirecting, { n: localizeDigits(String(left), locale) })}</p> : null}
    </div>
  );
}

/** The torn edge between the paid header and its receipt rows. */
function Perforation() {
  return (
    <div className="relative h-8" aria-hidden>
      <span className="absolute -left-3 top-1/2 size-6 -translate-y-1/2 rounded-full bg-surface-soft" />
      <span className="absolute -right-3 top-1/2 size-6 -translate-y-1/2 rounded-full bg-surface-soft" />
      <span className="absolute inset-x-md top-1/2 border-t-2 border-dashed border-hairline" />
    </div>
  );
}

function Row({ label, value, code }: { label: string; value: string; code?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-md border-b border-hairline-soft pb-xs last:border-b-0">
      <dt className="text-muted">{label}</dt>
      <dd className={clsx("text-right text-ink", code && "text-code")}>{value}</dd>
    </div>
  );
}

