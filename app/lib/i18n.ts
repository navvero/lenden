import { bn } from "~/locales/bn";
import { en } from "~/locales/en";

const LOCALES = ["bn", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export type Dictionary = typeof bn;
const dictionaries: Record<Locale, Dictionary> = { bn, en };

export function getDictionary(locale: Locale): Dictionary {
  return dictionaries[locale];
}

/** Resolve the locale from the optional `:lang` route param. Unknown values are a 404. */
export function localeFromParam(lang: string | undefined): Locale | null {
  if (lang === undefined) return "bn";
  if (lang === "en") return "en";
  return null;
}

/** Resolve the locale from a pathname (used by the root route, which has no `:lang` param). */
export function localeFromPath(pathname: string): Locale {
  return pathname === "/en" || pathname.startsWith("/en/") ? "en" : "bn";
}

/** Prefix an app path with the locale segment. `path` must start with "/". */
export function localizePath(path: string, locale: Locale): string {
  if (locale === "bn") return path;
  return path === "/" ? "/en" : `/en${path}`;
}

/** Strip the locale segment from a pathname, returning the bn path. */
export function stripLocale(pathname: string): string {
  if (pathname === "/en") return "/";
  if (pathname.startsWith("/en/")) return pathname.slice(3);
  return pathname;
}

/** Pick the Bangla or English variant of a translated DB field pair. */
export function pick<T extends Record<string, unknown>, K extends string>(
  record: T,
  field: K,
  locale: Locale,
): string {
  const key = `${field}${locale === "bn" ? "Bn" : "En"}`;
  return String(record[key] ?? "");
}

/** Replace `{name}` placeholders in a dictionary string. */
export function interpolate(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? `{${key}}`));
}
