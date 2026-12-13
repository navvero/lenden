import { useCallback } from "react";
import { useRouteLoaderData } from "react-router";
import type { loader as rootLoader } from "~/root";
import { getDictionary, localizePath, type Locale } from "./i18n";

/** Data from the root loader: locale, signed-in user and flash toast. */
function useRootData() {
  const data = useRouteLoaderData<typeof rootLoader>("root");
  return data ?? { locale: "bn" as Locale, user: null, toast: null };
}

export function useLocale(): Locale {
  return useRootData().locale;
}

/** Dictionary for the current locale. */
export function useT() {
  return getDictionary(useLocale());
}

/** Returns a function that prefixes app paths with the current locale. */
export function useLocalePath() {
  const locale = useLocale();
  return useCallback((path: string) => localizePath(path, locale), [locale]);
}
