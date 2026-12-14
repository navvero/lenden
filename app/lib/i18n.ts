import { bn } from "~/locales/bn";
import { en } from "~/locales/en";

const LOCALES = ["bn", "en"] as const;
export type Locale = (typeof LOCALES)[number];

export type Dictionary = typeof bn;
const dictionaries: Record<Locale, Dictionary> = { bn, en };

/** The product name in each language when Settings → Branding sets none. */
export const DEFAULT_BRAND_NAME: Record<Locale, string> = { bn: bn.brand.name, en: en.brand.name };

const branded = new Map<string, Dictionary>();

/** Copy of a dictionary value with every `{brand}` replaced by the product name. */
function withBrand<T>(value: T, name: string): T {
  if (typeof value === "string") return value.replaceAll("{brand}", name) as T;
  if (Array.isArray(value)) return value.map((item) => withBrand(item, name)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withBrand(item, name)])) as T;
  return value;
}

/**
 * The dictionary for a locale with the product name (`brand.name` and every `{brand}` in the
 * copy) set to `brand`, or to Lenden's own name when it is empty. Components get it from `useT()`;
 * server code that writes branded copy (emails, alerts) uses `brandDictionary()`.
 */
export function getDictionary(locale: Locale, brand?: string): Dictionary {
  const name = brand || DEFAULT_BRAND_NAME[locale];
  const key = `${locale}:${name}`;
  let dictionary = branded.get(key);
  if (!dictionary) {
    dictionary = { ...withBrand(dictionaries[locale], name), brand: { ...withBrand(dictionaries[locale].brand, name), name } };
    if (branded.size >= 8) branded.clear();
    branded.set(key, dictionary);
  }
  return dictionary;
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
