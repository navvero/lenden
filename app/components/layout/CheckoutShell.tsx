import { ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { BrandMark } from "~/components/brand/Brand";
import { monogram } from "~/lib/branding";
import { DeveloperCredit } from "~/components/layout/DeveloperCredit";
import { localizePath, stripLocale } from "~/lib/i18n";
import { formatPhone, telHref } from "~/lib/phone";
import { useLocale, useT } from "~/lib/use-app";

/** The owner's business as payers see it (from `checkoutBusiness()`). */
type CheckoutBusiness = { name: string; logoUrl: string | null; phone: string; email: string };

/** Frame for the public payer pages (checkout, payment links, invoices): the owner's business, language switch, one column. */
export function CheckoutShell({ business, wide, children }: { business: CheckoutBusiness; wide?: boolean; children: ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const { pathname, search } = useLocation();
  return (
    <div className="flex min-h-dvh flex-col bg-surface-soft print:bg-canvas">
      <div className="h-1.5 bg-stripe print:hidden" aria-hidden />
      <header className="container-content flex h-16 items-center justify-between gap-md print:hidden">
        <span className="flex min-w-0 items-center gap-sm">
          {business.logoUrl ? (
            <img src={business.logoUrl} alt="" className="size-10 rounded-md border border-hairline bg-canvas object-contain" />
          ) : business.name ? (
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-dark text-title-md text-accent" aria-hidden>
              {monogram(business.name)}
            </span>
          ) : (
            <BrandMark className="size-10 shrink-0" />
          )}
          <span className="truncate text-title-lg text-ink">{business.name || t.brand.name}</span>
        </span>
        <Link
          to={localizePath(stripLocale(pathname), locale === "bn" ? "en" : "bn") + search}
          reloadDocument
          className="inline-flex h-9 shrink-0 items-center rounded-pill border border-hairline bg-canvas px-3 text-caption font-semibold text-ink transition-colors hover:border-ink/25"
        >
          {t.nav.switchLanguage}
        </Link>
      </header>
      <main className="container-content flex flex-1 justify-center pb-xxl pt-xs print:p-0">
        <div className={wide ? "w-full max-w-[48rem]" : "w-full max-w-[32rem]"}>{children}</div>
      </main>
      <footer className="container-content flex flex-col items-center gap-xxs pb-lg text-caption text-muted print:hidden">
        <span className="flex items-center gap-xs">
          <ShieldCheck className="size-4 text-success" aria-hidden />
          <span>{t.checkout.securedBy}</span>
          <BrandMark className="size-5" />
        </span>
        <DeveloperCredit />
      </footer>
    </div>
  );
}

/** "Need help?" with the owner's phone and email, when set. */
export function CheckoutContact({ business }: { business: CheckoutBusiness }) {
  const t = useT();
  const locale = useLocale();
  if (!business.phone && !business.email) return null;
  return (
    <p className="mt-md text-center text-body-sm text-muted">
      {t.checkout.contact}{" "}
      {business.phone ? (
        <a href={telHref(business.phone)} className="text-primary underline underline-offset-4">
          {formatPhone(business.phone, locale)}
        </a>
      ) : null}
      {business.phone && business.email ? " · " : null}
      {business.email ? (
        <a href={`mailto:${business.email}`} className="text-primary underline underline-offset-4">
          {business.email}
        </a>
      ) : null}
    </p>
  );
}
