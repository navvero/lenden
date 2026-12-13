import { clsx } from "clsx";
import { CircleAlert, CircleCheck, Clock, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { data, Form, Link, redirect, useNavigation, useRevalidator } from "react-router";
import type { Route } from "./+types/pay";
import { RichContent } from "~/components/ui/RichContent";
import { Button } from "~/components/ui/Button";
import { CopyButton } from "~/components/ui/CopyButton";
import { ProviderBadge } from "~/components/wallet/ProviderBadge";
import { CheckoutContact, CheckoutShell } from "~/components/layout/CheckoutShell";
import { returnUrl } from "~/lib/apps.server";
import { db } from "~/lib/db.server";
import { formatDateTime, formatPrice, localizeDigits } from "~/lib/format";
import { getDictionary, interpolate, localizePath, pick } from "~/lib/i18n";
import { expireStalePayments, normalizeTrxId, reserveExactAmount, submitTrxId, TRX_ID, walletsFor } from "~/lib/payments.server";
import { formatPhone } from "~/lib/phone";
import { clientIp, hit, isLimited } from "~/lib/rate-limit.server";
import { requireLocale } from "~/lib/route.server";
import { checkoutBusiness, getGeneralSettings } from "~/lib/settings.server";
import { useLocale, useT } from "~/lib/use-app";
import { PROVIDER_NAMES, walletName } from "~/lib/wallets";

/** The public checkout page a payer opens. Everything here is in the payer's language. */
export async function loader({ params, url }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await expireStalePayments();
  const payment = await db.payment.findUnique({ where: { publicId: params.publicId }, include: { wallet: true } });
  if (!payment) throw data("Not Found", { status: 404 });
  const general = await getGeneralSettings();
  const open = payment.status === "PENDING";
  const wallets = open ? await walletsFor(payment.amountMinor) : [];
  const requested = url.searchParams.get("wallet") ?? (payment.submittedTrxId || payment.payableMinor != null ? payment.walletId : null);
  const chosenWallet = wallets.find((w) => w.id === requested) ?? null;
  // Exact-amount wallets: hold a unique amount for this payer while they stay on that wallet.
  const payableMinor = chosenWallet?.exactAmount && !payment.submittedTrxId ? await reserveExactAmount(payment, chosenWallet) : null;
  // Back to the app that asked for the payment: its success page once paid, otherwise its cancel page.
  const back = payment.status === "PAID" ? payment.successUrl : payment.cancelUrl;
  return {
    locale,
    business: checkoutBusiness(general),
    payment: {
      publicId: payment.publicId,
      status: payment.status,
      amountMinor: payment.amountMinor,
      paidAmountMinor: payment.paidAmountMinor,
      description: payment.description,
      expiresAt: payment.expiresAt.toISOString(),
      submittedTrxId: payment.submittedTrxId,
      trxId: payment.trxId,
      paidAt: payment.paidAt?.toISOString() ?? null,
      wallet: payment.wallet ? { provider: payment.wallet.provider, label: payment.wallet.label } : null,
    },
    backUrl: back ? returnUrl(back, payment.publicId, payment.status) : null,
    wallets: wallets.map((w) => ({
      id: w.id,
      provider: w.provider,
      type: w.type,
      label: w.label,
      number: w.number,
      logoUrl: w.logoUrl,
      instructions: pick(w, "instructions", locale),
    })),
    chosen: chosenWallet?.id ?? null,
    payableMinor,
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
  const trxId = normalizeTrxId(String(form.get("trxId") ?? ""));
  if (!TRX_ID.test(trxId)) return data({ error: t.errors.format }, { status: 400 });
  const wallet = (await walletsFor(payment.amountMinor)).find((w) => w.id === String(form.get("walletId") ?? ""));
  if (!wallet) return data({ error: t.errors.wallet }, { status: 400 });
  if (payment.locale !== locale) await db.payment.update({ where: { id: payment.id }, data: { locale } });
  const result = await submitTrxId(payment, wallet, trxId);
  if (!result.ok) {
    hit(limitKey, 15 * 60 * 1000);
    return data({ error: t.errors[result.problem] }, { status: 400 });
  }
  throw redirect(localizePath(`/pay/${payment.publicId}`, locale));
}

export const meta: Route.MetaFunction = ({ loaderData }) => {
  const t = getDictionary(loaderData?.locale ?? "bn");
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
  const { business, payment, wallets, chosen, backUrl, payableMinor } = loaderData;
  const busy = useNavigation().state !== "idle";
  const revalidator = useRevalidator();
  const countdown = useCountdown(payment.expiresAt);
  const waiting = payment.status === "PENDING" && Boolean(payment.submittedTrxId);
  const exact = payment.status === "PENDING" && payableMinor != null;
  const [retry, setRetry] = useState(false);

  // While the payer waits (after a TrxID, or after sending an exact amount), look for the SMS every few seconds.
  useEffect(() => {
    if (!waiting && !exact) return;
    const timer = setInterval(() => {
      if (revalidator.state === "idle" && document.visibilityState === "visible") void revalidator.revalidate();
    }, 5000);
    return () => clearInterval(timer);
  }, [waiting, exact, revalidator]);

  const wallet = wallets.find((w) => w.id === chosen) ?? null;
  const amount = (
    <div className="text-center">
      <p className="text-caption-uppercase text-muted">{c.amount}</p>
      <p className="mt-xxs text-amount text-ink">{formatPrice(payment.amountMinor, locale)}</p>
      {payment.description ? <p className="mt-xxs text-body-sm text-muted">{payment.description}</p> : null}
    </div>
  );

  if (payment.status === "PAID") {
    return (
      <CheckoutShell business={business}>
        <section className="rounded-xl border border-hairline bg-canvas p-lg text-center shadow-subtle sm:p-xl">
          <CircleCheck className="mx-auto size-12 text-success" aria-hidden />
          <h1 className="mt-sm text-display-sm">{c.paidTitle}</h1>
          <p className="mt-xxs text-body-sm text-muted">{c.paidBody}</p>
          <dl className="mt-lg grid gap-sm text-left text-body-sm">
            <Row label={c.amount} value={formatPrice(payment.paidAmountMinor ?? payment.amountMinor, locale)} />
            {payment.description ? <Row label={c.for} value={payment.description} /> : null}
            {payment.wallet ? <Row label={c.paidTo} value={walletName(payment.wallet)} /> : null}
            {payment.trxId ? <Row label="TrxID" value={payment.trxId} code /> : null}
            {payment.paidAt ? <Row label={c.paidAt} value={formatDateTime(payment.paidAt, locale)} /> : null}
          </dl>
          {backUrl ? <BackLink href={backUrl} label={c.backToSite} auto /> : null}
        </section>
      </CheckoutShell>
    );
  }

  if (payment.status !== "PENDING" || countdown === null) {
    const cancelled = payment.status === "CANCELLED";
    return (
      <CheckoutShell business={business}>
        <section className="rounded-xl border border-hairline bg-canvas p-lg text-center shadow-subtle sm:p-xl">
          <CircleAlert className="mx-auto size-12 text-accent" aria-hidden />
          <h1 className="mt-sm text-display-sm">{cancelled ? c.cancelledTitle : c.expiredTitle}</h1>
          <p className="mt-xxs text-body-sm text-muted">{cancelled ? c.cancelledBody : c.expiredBody}</p>
          <CheckoutContact business={business} />
          {backUrl ? <BackLink href={backUrl} label={c.backToSite} /> : null}
        </section>
      </CheckoutShell>
    );
  }

  return (
    <CheckoutShell business={business}>
      <section className="rounded-xl border border-hairline bg-canvas p-lg shadow-subtle sm:p-xl">
        {amount}
        <p className="mt-sm flex items-center justify-center gap-xxs text-caption text-muted">
          <Clock className="size-3.5" aria-hidden /> {interpolate(c.timeLeft, { time: countdown ? localizeDigits(countdown, locale) : "…" })}
        </p>

        {waiting && !retry ? (
          <div className="mt-lg rounded-lg bg-accent-soft p-md text-center">
            <Loader2 className="mx-auto size-6 animate-spin text-ink" aria-hidden />
            <p className="mt-xs text-title-sm text-ink">{c.waitingTitle}</p>
            <p className="mt-xxs text-body-sm text-body">{interpolate(c.waitingBody, { trx: payment.submittedTrxId ?? "" })}</p>
            <button type="button" onClick={() => setRetry(true)} className="mt-sm text-caption text-primary underline underline-offset-4">
              {c.wrongTrx}
            </button>
          </div>
        ) : !wallets.length ? (
          <div className="mt-lg text-center">
            <p className="text-body-sm text-body">{c.noWallets}</p>
            <CheckoutContact business={business} />
          </div>
        ) : (
          <>
            <h2 className="mt-lg text-title-sm text-ink">{c.step1}</h2>
            <ul className="mt-xs grid gap-xs">
              {wallets.map((w) => (
                <li key={w.id}>
                  <Link
                    to={`?wallet=${w.id}`}
                    replace
                    preventScrollReset
                    aria-current={w.id === chosen ? "true" : undefined}
                    className={clsx(
                      "flex items-center gap-sm rounded-lg border p-sm transition-colors",
                      w.id === chosen ? "border-primary bg-primary-soft" : "border-hairline hover:bg-surface-soft",
                    )}
                  >
                    <ProviderBadge provider={w.provider} logoUrl={w.logoUrl} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-title-sm text-ink">{w.label}</span>
                      <span className="block text-caption text-muted">{c.howTo[w.type]}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>

            {wallet ? (
              <div className="mt-lg border-t border-hairline-soft pt-lg">
                <h2 className="text-title-sm text-ink">{interpolate(c.step2, { provider: PROVIDER_NAMES[wallet.provider] })}</h2>
                <div className="mt-xs flex items-center justify-between gap-sm rounded-lg bg-surface-soft p-sm">
                  <span>
                    <span className="block text-caption text-muted">{c.sendTo}</span>
                    <span className="block text-code text-[17px] text-ink">{formatPhone(wallet.number).replace("+880 ", "0")}</span>
                  </span>
                  <CopyButton value={`0${wallet.number.slice(4)}`} />
                </div>
                <div className={clsx("mt-xs flex items-center justify-between gap-sm rounded-lg p-sm", exact ? "border border-primary bg-primary-soft" : "bg-surface-soft")}>
                  <span>
                    <span className="block text-caption text-muted">{exact ? c.sendExact : c.sendAmount}</span>
                    <span className="block text-title-md text-ink">{formatPrice(payableMinor ?? payment.amountMinor, locale)}</span>
                  </span>
                  <CopyButton value={payableMinor != null ? (payableMinor / 100).toFixed(2) : String(payment.amountMinor / 100)} />
                </div>
                {exact ? (
                  <p className="mt-xs flex items-start gap-xs text-caption text-body">
                    <Loader2 className="mt-[2px] size-3.5 shrink-0 animate-spin text-primary" aria-hidden /> {c.exactHint}
                  </p>
                ) : null}
                {wallet.instructions ? <RichContent value={wallet.instructions} className="mt-sm text-body-sm" /> : <p className="mt-sm text-body-sm text-body">{c.defaultHelp[wallet.type]}</p>}

                <h2 className="mt-lg text-title-sm text-ink">{exact ? c.step3Optional : c.step3}</h2>
                <Form method="post" className="mt-xs flex flex-col gap-sm" noValidate>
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
                      className="h-12 rounded-md border border-hairline bg-canvas px-3.5 text-code text-[16px] uppercase tracking-wider text-ink outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/25"
                    />
                    <span className="text-caption text-muted">{c.trxHint}</span>
                  </label>
                  {actionData?.error ? (
                    <p role="alert" className="rounded-md bg-error-soft p-sm text-body-sm text-error">
                      {actionData.error}
                    </p>
                  ) : null}
                  <Button type="submit" disabled={busy} className="w-full">
                    {busy ? t.common.loading : c.verify}
                  </Button>
                </Form>
              </div>
            ) : null}
          </>
        )}
      </section>
      {backUrl && !waiting ? (
        <p className="mt-md text-center">
          <a href={backUrl} className="text-caption text-muted underline underline-offset-4 hover:text-ink">
            {c.leave}
          </a>
        </p>
      ) : null}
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
    if (auto && left === 0) window.location.assign(href);
  }, [auto, left, href]);
  return (
    <div className="mt-lg">
      <a href={href} className="inline-flex h-11 w-full items-center justify-center rounded-md bg-primary px-5 text-button text-on-primary active:bg-primary-active">
        {label}
      </a>
      {auto && left > 0 ? <p className="mt-xs text-caption text-muted">{interpolate(t.checkout.redirecting, { n: localizeDigits(String(left), locale) })}</p> : null}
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

