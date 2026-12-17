import { useCallback } from "react";
import { useRouteLoaderData } from "react-router";
import type { loader as rootLoader } from "~/root";
import { DEFAULT_BRAND_NAME, getDictionary, localizePath, type Locale } from "./i18n";
import type { Branding } from "./branding";

const defaultBranding = (locale: Locale): Branding => ({ name: DEFAULT_BRAND_NAME[locale], custom: false, iconUrl: null, logoUrl: null, logoDarkUrl: null, color: null });

/** Data from the root loader: locale, signed-in user, flash toast and branding. */
function useRootData() {
  const data = useRouteLoaderData<typeof rootLoader>("root");
  return data ?? { locale: "bn" as Locale, user: null, toast: null, branding: defaultBranding("bn") };
}

export function useLocale(): Locale {
  return useRootData().locale;
}

/** Dictionary for the current locale, with the site's product name. */
export function useT() {
  const { locale, branding } = useRootData();
  return getDictionary(locale, branding.name);
}

/** The site's branding from Settings (Lenden's own where nothing is set). */
export function useBranding(): Branding {
  return useRootData().branding;
}

/** Returns a function that prefixes app paths with the current locale. */
export function useLocalePath() {
  const locale = useLocale();
  return useCallback((path: string) => localizePath(path, locale), [locale]);
}
