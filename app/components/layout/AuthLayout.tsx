import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { BrandLogo } from "~/components/brand/Brand";
import { DeveloperCredit } from "./DeveloperCredit";
import { ProviderBadge } from "~/components/wallet/ProviderBadge";
import { localizePath, stripLocale } from "~/lib/i18n";
import { useLocale, useT } from "~/lib/use-app";
import { PROVIDER_NAMES, PROVIDERS } from "~/lib/wallets";

/** Sign-in pages: the lacquer brand panel (tagline + the wallets Lenden reads) beside the form. */
export function AuthLayout({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  const t = useT();
  const locale = useLocale();
  const { pathname } = useLocation();
  return (
    <div className="grid min-h-dvh bg-surface-soft lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative flex flex-col bg-surface-dark text-on-dark">
        <div className="h-1.5 bg-stripe" aria-hidden />
        <div className="flex items-center justify-between px-md py-md sm:px-xl lg:px-xxl lg:pt-xl">
          <Link to={localizePath("/", locale)} aria-label={t.brand.name}>
            <BrandLogo tone="dark" />
          </Link>
          <Link
            to={localizePath(stripLocale(pathname), locale === "bn" ? "en" : "bn")}
            reloadDocument
            className="inline-flex h-9 items-center rounded-pill border border-surface-dark-elevated px-3 text-caption font-semibold text-on-dark transition-colors hover:bg-surface-dark-elevated lg:hidden"
          >
            {t.nav.switchLanguage}
          </Link>
        </div>
        <div className="hidden flex-1 flex-col justify-center px-xxl pb-xxl lg:flex">
          <p className="max-w-[13ch] text-display-lg text-on-dark">{t.brand.tagline}</p>
          <p className="mt-md max-w-[38ch] text-body-md text-on-dark-soft">{t.brand.description}</p>
          <ul className="mt-xl grid max-w-[30rem] grid-cols-3 gap-xs">
            {PROVIDERS.map((provider) => (
              <li key={provider} className="flex items-center gap-xs rounded-md bg-surface-dark-soft p-xs pr-sm">
                <ProviderBadge provider={provider} size="sm" />
                <span className="truncate text-caption text-on-dark">{PROVIDER_NAMES[provider]}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
      <main className="flex flex-col">
        <div className="hidden justify-end px-xl pt-lg lg:flex">
          <Link
            to={localizePath(stripLocale(pathname), locale === "bn" ? "en" : "bn")}
            reloadDocument
            className="inline-flex h-9 items-center rounded-pill border border-hairline bg-canvas px-3 text-caption font-semibold text-ink transition-colors hover:border-ink/25"
          >
            {t.nav.switchLanguage}
          </Link>
        </div>
        <section className="flex flex-1 items-center justify-center px-md py-xl sm:px-xl">
          <div className="w-full max-w-[26rem]">
            <h1 className="text-display-md">{title}</h1>
            <p className="mb-xl mt-xs text-body-md text-muted">{body}</p>
            {children}
          </div>
        </section>
        <footer className="flex justify-center px-md pb-lg">
          <DeveloperCredit />
        </footer>
      </main>
    </div>
  );
}
