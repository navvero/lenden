import { CircleAlert } from "lucide-react";
import { metaT } from "~/lib/meta";
import { data, Form, redirect, useNavigation } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/link";
import { CheckoutContact, CheckoutShell } from "~/components/layout/CheckoutShell";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { PhoneField } from "~/components/ui/PhoneField";
import { takaToMinor } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { formatPrice } from "~/lib/format";
import { getDictionary, interpolate, localizePath, pick } from "~/lib/i18n";
import { linkState, startLinkPayment } from "~/lib/links.server";
import { methodFields } from "~/lib/methods.server";
import { MAX_PAYMENT_MINOR } from "~/lib/payments.server";
import { clientIp, hit, isLimited } from "~/lib/rate-limit.server";
import { requireLocale } from "~/lib/route.server";
import { checkoutBusiness, getGeneralSettings } from "~/lib/settings.server";
import { useLocale, useT } from "~/lib/use-app";
import { bdPhone } from "~/lib/validation";

/** Public payment link page: the payer enters the amount (if open) and their details, then pays at /pay. */
export async function loader({ params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  const link = await db.paymentLink.findUnique({ where: { slug: params.slug } });
  if (!link) throw data("Not Found", { status: 404 });
  const state = await linkState(link);
  const open = state === "open";
  return {
    locale,
    business: checkoutBusiness(await getGeneralSettings()),
    state,
    // A closed link shows only its title: its description, prices and questions are for open ones.
    link: {
      title: link.title,
      description: open ? link.description : "",
      amountMinor: open ? link.amountMinor : null,
      minAmountMinor: open ? link.minAmountMinor : null,
      maxAmountMinor: open ? link.maxAmountMinor : null,
      askName: open && link.askName,
      askPhone: open && link.askPhone,
      askEmail: open && link.askEmail,
      fields: open ? methodFields(link).map((f) => ({ id: f.id, type: f.type, label: pick(f, "label", locale), required: f.required, options: f.options })) : [],
    },
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale).paymentLink;
  const link = await db.paymentLink.findUnique({ where: { slug: params.slug } });
  if (!link) throw data("Not Found", { status: 404 });
  if ((await linkState(link)) !== "open") return data({ errors: { form: t.closed } as Record<string, string> }, { status: 400 });
  // Every submit makes a payment: 20 per network per 15 minutes is plenty for real payers.
  const key = `link:${clientIp(request)}`;
  if (isLimited(key, 20)) return data({ errors: { form: getDictionary(locale).checkout.errors.tooMany } }, { status: 429 });
  hit(key, 15 * 60 * 1000);

  const form = await request.formData();
  const errors: Record<string, string> = {};
  const err = getDictionary(locale).errors;
  let amountMinor = link.amountMinor;
  if (amountMinor == null) {
    const typed = takaToMinor(form.get("amount"));
    const min = link.minAmountMinor ?? 100;
    const max = link.maxAmountMinor ?? MAX_PAYMENT_MINOR;
    if (typed == null || Number.isNaN(typed) || typed < min || typed > max) errors.amount = t.badAmount;
    else amountMinor = typed;
  }
  const name = String(form.get("name") ?? "").trim().slice(0, 80);
  if (link.askName && name.length < 2) errors.name = err.required;
  const phone = link.askPhone ? bdPhone.safeParse(String(form.get("phone") ?? "")) : null;
  if (phone && !phone.success) errors.phone = err.phone;
  const email = link.askEmail ? z.email().max(120).safeParse(String(form.get("email") ?? "").trim().toLowerCase()) : null;
  if (email && !email.success) errors.email = err.email;
  const answers: { label: string; value: string }[] = [];
  for (const f of methodFields(link)) {
    if (f.type === "file") continue;
    const value = String(form.get(`field_${f.id}`) ?? "").trim().slice(0, f.type === "textarea" ? 1000 : 200);
    if ((f.required && !value) || (f.type === "select" && value && !f.options.includes(value))) errors[`field_${f.id}`] = err.required;
    else if (value) answers.push({ label: pick(f, "label", locale), value });
  }
  if (Object.keys(errors).length || amountMinor == null) return data({ errors }, { status: 400 });

  const payment = await startLinkPayment(
    link,
    { amountMinor, name: link.askName ? name : null, phone: phone?.success ? phone.data : null, email: email?.success ? email.data : null, answers, locale },
    request,
  );
  throw redirect(localizePath(`/pay/${payment.publicId}`, locale));
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) => {
  const t = metaT(matches);
  return [{ title: `${loaderData?.link.title ?? t.checkout.title} · ${loaderData?.business.name || t.brand.name}` }, { name: "robots", content: "noindex, nofollow" }];
};

export default function LinkPage({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const l = t.paymentLink;
  const locale = useLocale();
  const { business, state, link } = loaderData;
  const busy = useNavigation().state !== "idle";
  const errors: Record<string, string> = actionData?.errors ?? {};
  const range =
    link.amountMinor == null
      ? link.maxAmountMinor != null
        ? interpolate(l.range, { min: formatPrice(link.minAmountMinor ?? 100, locale), max: formatPrice(link.maxAmountMinor, locale) })
        : interpolate(l.min, { min: formatPrice(link.minAmountMinor ?? 100, locale) })
      : null;
  return (
    <CheckoutShell business={business}>
      <section className="overflow-hidden rounded-xl bg-canvas shadow-raised">
        <div className="relative bg-surface-dark px-lg pb-lg pt-lg text-on-dark sm:px-xl sm:pt-xl">
          <h1 className="text-display-sm text-on-dark">{link.title}</h1>
          {link.description ? <p className="mt-xs whitespace-pre-line text-body-sm text-on-dark-soft">{link.description}</p> : null}
          {state === "open" && link.amountMinor != null ? (
            <div className="mt-md">
              <p className="text-caption font-semibold text-on-dark-soft">{t.checkout.amount}</p>
              <p className="mt-xxs text-display-lg text-accent tabular-nums">{formatPrice(link.amountMinor, locale)}</p>
            </div>
          ) : null}
          <div className="absolute inset-x-0 bottom-0 h-1.5 bg-stripe" aria-hidden />
        </div>
        {state !== "open" ? (
          <div className="p-lg text-center sm:p-xl">
            <span className="mx-auto inline-flex size-14 items-center justify-center rounded-full bg-surface-card text-muted">
              <CircleAlert className="size-7" aria-hidden />
            </span>
            <p className="mt-sm text-body-md text-ink">{l.states[state]}</p>
            <CheckoutContact business={business} />
          </div>
        ) : (
          <Form method="post" className="flex flex-col gap-md p-lg sm:p-xl" noValidate>
            {link.amountMinor == null ? (
              <Input label={l.amount} name="amount" type="number" inputMode="decimal" min={1} step="0.01" required hint={range ?? undefined} error={errors.amount} />
            ) : null}
            {link.askName ? <Input label={t.auth.name} name="name" autoComplete="name" required maxLength={80} error={errors.name} /> : null}
            {link.askPhone ? <PhoneField label={t.auth.phone} name="phone" required error={errors.phone} /> : null}
            {link.askEmail ? <Input label={t.auth.email} name="email" type="email" autoComplete="email" required error={errors.email} hint={l.emailHint} /> : null}
            {link.fields.map((f) =>
              f.type === "select" ? (
                <label key={f.id} className="flex flex-col gap-xxs">
                  <span className="text-caption font-semibold text-body-strong">{f.label}</span>
                  <select name={`field_${f.id}`} required={f.required} defaultValue="" className="h-12 rounded-md border border-hairline bg-canvas px-3 text-body-sm text-ink outline-hidden focus:border-primary focus:ring-[3px] focus:ring-primary/20">
                    <option value="" disabled>
                      {t.checkout.choose}
                    </option>
                    {f.options.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  {errors[`field_${f.id}`] ? <span className="text-caption text-error">{errors[`field_${f.id}`]}</span> : null}
                </label>
              ) : f.type === "textarea" ? (
                <label key={f.id} className="flex flex-col gap-xxs">
                  <span className="text-caption font-semibold text-body-strong">{f.label}</span>
                  <textarea name={`field_${f.id}`} required={f.required} rows={3} maxLength={1000} className="rounded-md border border-hairline bg-canvas px-3.5 py-2.5 text-body-sm text-ink outline-hidden focus:border-primary focus:ring-[3px] focus:ring-primary/20" />
                  {errors[`field_${f.id}`] ? <span className="text-caption text-error">{errors[`field_${f.id}`]}</span> : null}
                </label>
              ) : (
                <Input key={f.id} label={f.label} name={`field_${f.id}`} required={f.required} maxLength={200} error={errors[`field_${f.id}`]} />
              ),
            )}
            {errors.form ? (
              <p role="alert" className="rounded-md bg-error-soft p-sm text-body-sm text-error">
                {errors.form}
              </p>
            ) : null}
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? t.common.loading : l.continue}
            </Button>
          </Form>
        )}
      </section>
    </CheckoutShell>
  );
}
