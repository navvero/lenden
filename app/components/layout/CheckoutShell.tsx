import type { CSSProperties, ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { LendenMark } from "~/components/brand/Wordmark";
import { localizePath, stripLocale } from "~/lib/i18n";
import { formatPhone, telHref } from "~/lib/phone";
import { useLocale, useT } from "~/lib/use-app";

/** The owner's business as payers see it (from `checkoutBusiness()`). */
type CheckoutBusiness = { name: string; logoUrl: string | null; phone: string; email: string; brand: { primary: string; active: string; soft: string } | null };

/** Frame for the public payer pages (checkout, payment links, invoices): the owner's brand, language switch, one column. */
export function CheckoutShell({ business, wide, children }: { business: CheckoutBusiness; wide?: boolean; children: ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const { pathname, search } = useLocation();
  // The owner's brand colour replaces the primary tokens on payer pages only.
  const brand = business.brand
    ? ({ "--color-primary": business.brand.primary, "--color-primary-active": business.brand.active, "--color-primary-soft": business.brand.soft } as CSSProperties)
    : undefined;
  return (
    <div className="flex min-h-dvh flex-col bg-surface-soft print:bg-canvas" style={brand}>
      <header className="container-content flex h-16 items-center justify-between gap-md print:hidden">
        <span className="flex min-w-0 items-center gap-sm">
          {business.logoUrl ? <img src={business.logoUrl} alt="" className="size-9 rounded-md object-contain" /> : null}
          <span className="truncate text-title-md text-ink">{business.name || t.brand.name}</span>
        </span>
        <Link
          to={localizePath(stripLocale(pathname), locale === "bn" ? "en" : "bn") + search}
          reloadDocument
          className="inline-flex h-9 shrink-0 items-center rounded-pill border border-hairline bg-canvas px-3 text-caption text-ink hover:bg-surface-soft"
        >
          {t.nav.switchLanguage}
        </Link>
      </header>
      <main className="container-content flex flex-1 justify-center pb-xxl pt-xs print:p-0">
        <div className={wide ? "w-full max-w-[48rem]" : "w-full max-w-[32rem]"}>{children}</div>
      </main>
      <footer className="container-content flex items-center justify-center gap-xs pb-lg text-caption text-muted print:hidden">
        <LendenMark className="size-4" /> {t.checkout.securedBy}
      </footer>
    </div>
  );
}

/** "Need help?" with the owner's phone and email, when set. */
export function CheckoutContact({ business }: { business: CheckoutBusiness }) {
  const t = useT();
  if (!business.phone && !business.email) return null;
  return (
    <p className="mt-md text-body-sm text-muted">
      {t.checkout.contact}{" "}
      {business.phone ? (
        <a href={telHref(business.phone)} className="text-primary underline underline-offset-4">
          {formatPhone(business.phone)}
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
