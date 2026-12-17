import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { BrandLogo } from "~/components/brand/Brand";
import { DeveloperCredit } from "./DeveloperCredit";
import { localizePath, stripLocale } from "~/lib/i18n";
import { useLocale, useT } from "~/lib/use-app";

/** Frame for pages outside the admin (sign-in, errors): logo, language switch and the page. */
export function PublicShell({ children }: { children: ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const { pathname } = useLocation();
  return (
    <div className="flex min-h-dvh flex-col bg-surface-soft">
      <div className="h-1.5 bg-stripe" aria-hidden />
      <header className="container-content flex h-16 items-center justify-between">
        <Link to={localizePath("/", locale)} aria-label={t.brand.name}>
          <BrandLogo />
        </Link>
        <Link
          to={localizePath(stripLocale(pathname), locale === "bn" ? "en" : "bn")}
          reloadDocument
          className="inline-flex h-9 items-center rounded-pill border border-hairline bg-canvas px-3 text-caption font-semibold text-ink transition-colors hover:border-ink/25"
        >
          {t.nav.switchLanguage}
        </Link>
      </header>
      <main className="flex flex-1 flex-col">{children}</main>
      <footer className="container-content flex justify-center pb-lg">
        <DeveloperCredit />
      </footer>
    </div>
  );
}
