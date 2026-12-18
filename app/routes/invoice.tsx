import { dayStart } from "~/lib/timezone";
import { clsx } from "clsx";
import { metaT } from "~/lib/meta";
import { Printer } from "lucide-react";
import { data, Form, redirect, useNavigation } from "react-router";
import type { Route } from "./+types/invoice";
import { CheckoutContact, CheckoutShell } from "~/components/layout/CheckoutShell";
import { Button } from "~/components/ui/Button";
import { RichContent } from "~/components/ui/RichContent";
import { db } from "~/lib/db.server";
import { formatDate, formatDateTime, formatNumber, formatPrice } from "~/lib/format";
import { getDictionary, localizePath } from "~/lib/i18n";
import { paymentForInvoice } from "~/lib/invoices.server";
import { expireStalePayments } from "~/lib/payments.server";
import { formatPhone } from "~/lib/phone";
import { clientIp, hit, isLimited } from "~/lib/rate-limit.server";
import { requireLocale } from "~/lib/route.server";
import { checkoutBusiness, getGeneralSettings, systemTimeZone } from "~/lib/settings.server";
import { useTimeZone, useSystemTimeZone } from "~/lib/timezone-context";
import { useLocale, useT } from "~/lib/use-app";

/** The public invoice: what's owed, a "Pay now" button while open, and a print view. Drafts are not public. */
export async function loader({ params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await expireStalePayments();
  const invoice = await db.invoice.findUnique({ where: { publicId: params.publicId }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  if (!invoice || invoice.status === "DRAFT") throw data("Not Found", { status: 404 });
  const general = await getGeneralSettings();
  return {
    locale,
    business: checkoutBusiness(general),
    website: general.website,
    invoice: {
      number: invoice.number,
      status: invoice.status,
      customerName: invoice.customerName,
      customerPhone: invoice.customerPhone,
      customerEmail: invoice.customerEmail,
      customerAddress: invoice.customerAddress,
      issueDate: invoice.issueDate.toISOString(),
      dueDate: invoice.dueDate?.toISOString() ?? null,
      // From the day after the due date: due dates are the start of the due day (system timezone).
      overdue: invoice.status === "OPEN" && Boolean(invoice.dueDate && invoice.dueDate < dayStart(new Date(), await systemTimeZone())),
      subtotalMinor: invoice.subtotalMinor,
      discountMinor: invoice.discountMinor,
      totalMinor: invoice.totalMinor,
      note: invoice.note,
      paidAt: invoice.paidAt?.toISOString() ?? null,
      items: invoice.items.map((i) => ({ id: i.id, description: i.description, quantity: i.quantity, unitPriceMinor: i.unitPriceMinor })),
    },
  };
}

/** "Pay now": reuse the open payment for this invoice or start one, then go to the checkout. */
export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const invoice = await db.invoice.findUnique({ where: { publicId: params.publicId } });
  if (!invoice || invoice.status !== "OPEN") throw redirect(localizePath(`/invoice/${params.publicId}`, locale));
  const key = `invoice:${clientIp(request)}`;
  if (isLimited(key, 20)) return data({ error: getDictionary(locale).checkout.errors.tooMany }, { status: 429 });
  hit(key, 15 * 60 * 1000);
  const payment = await paymentForInvoice(invoice, locale, request);
  throw redirect(localizePath(`/pay/${payment.publicId}`, locale));
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) => {
  const t = metaT(matches);
  return [{ title: `${loaderData?.invoice.number ?? t.invoice.title} · ${loaderData?.business.name || t.brand.name}` }, { name: "robots", content: "noindex, nofollow" }];
};

export default function InvoicePage({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const v = t.invoice;
  const locale = useLocale();
  const timeZone = useTimeZone();
  const calendarZone = useSystemTimeZone();
  const busy = useNavigation().state !== "idle";
  const { business, invoice: x } = loaderData;
  const stamp = x.status === "PAID" ? v.paidStamp : x.status === "VOID" ? v.voidStamp : x.overdue ? v.overdue : null;
  return (
    <CheckoutShell business={business} wide>
      <article className="overflow-hidden rounded-xl border border-hairline bg-canvas shadow-raised print:border-0 print:shadow-none">
        <div className="h-1.5 bg-stripe print:hidden" aria-hidden />
        <div className="p-lg sm:p-xl print:p-0">
        <header className="flex flex-col gap-md border-b border-hairline-soft pb-lg sm:flex-row sm:justify-between">
          <div className="flex items-start gap-sm">
            {business.logoUrl ? <img src={business.logoUrl} alt="" className="size-12 rounded-md object-contain" /> : null}
            <div>
              <p className="text-title-md text-ink">{business.name || t.brand.name}</p>
              <p className="text-caption text-muted">{[business.phone ? formatPhone(business.phone, locale) : "", business.email, loaderData.website].filter(Boolean).join(" · ")}</p>
            </div>
          </div>
          <div className="sm:text-right">
            <p className="text-display-sm text-ink">{v.title}</p>
            <p className="text-code text-body">{x.number}</p>
            {stamp ? (
              <span
                className={clsx(
                  "mt-xs inline-block -rotate-3 rounded-md border-2 px-sm py-xxs text-title-sm uppercase tracking-wider",
                  x.status === "PAID" ? "border-success text-success" : "border-error text-error",
                )}
              >
                {stamp}
              </span>
            ) : null}
          </div>
        </header>

        <section className="grid gap-md py-lg sm:grid-cols-2">
          <div>
            <p className="text-caption-uppercase text-muted">{v.billTo}</p>
            <p className="mt-xxs text-title-sm text-ink">{x.customerName}</p>
            {x.customerAddress ? <p className="whitespace-pre-line text-body-sm text-body">{x.customerAddress}</p> : null}
            <p className="text-body-sm text-body">{[x.customerPhone ? formatPhone(x.customerPhone, locale) : "", x.customerEmail].filter(Boolean).join(" · ")}</p>
          </div>
          <dl className="grid grid-cols-[auto_1fr] content-start gap-x-md gap-y-xxs self-start text-body-sm sm:justify-self-end">
            <dt className="text-muted">{v.issued}</dt>
            <dd className="text-ink">{formatDate(x.issueDate, locale, calendarZone)}</dd>
            {x.dueDate ? (
              <>
                <dt className="text-muted">{v.due}</dt>
                <dd className={x.overdue ? "text-error" : "text-ink"}>{formatDate(x.dueDate, locale, calendarZone)}</dd>
              </>
            ) : null}
            {x.paidAt ? (
              <>
                <dt className="text-muted">{v.paid}</dt>
                <dd className="text-ink">{formatDateTime(x.paidAt, locale, timeZone)}</dd>
              </>
            ) : null}
          </dl>
        </section>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-body-sm">
            <thead>
              <tr className="border-b border-hairline text-left text-caption text-muted">
                <th className="py-xs pr-sm font-medium">{v.item}</th>
                <th className="py-xs pr-sm text-right font-medium">{v.qty}</th>
                <th className="py-xs pr-sm text-right font-medium">{v.price}</th>
                <th className="py-xs text-right font-medium">{v.amount}</th>
              </tr>
            </thead>
            <tbody>
              {x.items.map((i) => (
                <tr key={i.id} className="border-b border-hairline-soft">
                  <td className="py-xs pr-sm text-ink">{i.description}</td>
                  <td className="py-xs pr-sm text-right">{formatNumber(i.quantity, locale)}</td>
                  <td className="whitespace-nowrap py-xs pr-sm text-right">{formatPrice(i.unitPriceMinor, locale)}</td>
                  <td className="whitespace-nowrap py-xs text-right text-ink">{formatPrice(i.quantity * i.unitPriceMinor, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto mt-md grid w-full max-w-[18rem] grid-cols-[1fr_auto] gap-y-xxs text-body-sm">
          <dt className="text-muted">{v.subtotal}</dt>
          <dd className="text-right text-ink">{formatPrice(x.subtotalMinor, locale)}</dd>
          {x.discountMinor ? (
            <>
              <dt className="text-muted">{v.discount}</dt>
              <dd className="text-right text-ink">−{formatPrice(x.discountMinor, locale)}</dd>
            </>
          ) : null}
          <dt className="mt-xxs border-t-2 border-ink pt-xs text-title-md text-ink">{v.total}</dt>
          <dd className="mt-xxs border-t-2 border-ink pt-xs text-right text-display-sm text-ink tabular-nums">{formatPrice(x.totalMinor, locale)}</dd>
        </dl>

        {x.note ? <RichContent value={x.note} className="mt-lg border-t border-hairline-soft pt-md text-body-sm" /> : null}

        <div className="mt-lg flex justify-end print:hidden">
          <button type="button" onClick={() => window.print()} className="inline-flex h-11 items-center justify-center gap-xs rounded-md border border-hairline bg-canvas px-5 text-button text-ink transition-colors hover:border-ink/25">
            <Printer className="size-4" /> {v.print}
          </button>
        </div>
        {actionData?.error ? (
          <p role="alert" className="mt-sm rounded-md bg-error-soft p-sm text-body-sm text-error">
            {actionData.error}
          </p>
        ) : null}
        {x.status === "VOID" ? <p className="mt-md text-body-sm text-muted">{v.voidBody}</p> : null}
        <div className="print:hidden">
          <CheckoutContact business={business} />
        </div>
        </div>
        {x.status === "OPEN" ? (
          <Form method="post" className="flex flex-col gap-md bg-surface-dark p-lg text-on-dark sm:flex-row sm:items-center sm:justify-between sm:px-xl print:hidden">
            <div>
              <p className="text-caption font-semibold text-on-dark-soft">{v.total}</p>
              <p className="text-display-md text-accent tabular-nums">{formatPrice(x.totalMinor, locale)}</p>
            </div>
            <Button type="submit" disabled={busy} className="w-full sm:w-auto sm:min-w-[12rem]">
              {busy ? t.common.loading : v.payNow}
            </Button>
          </Form>
        ) : null}
      </article>
    </CheckoutShell>
  );
}
