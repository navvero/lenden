import { data } from "react-router";
import { localeFromParam, type Locale } from "./i18n";

/** Resolve the locale from route params, or throw a 404 for an unknown prefix. */
export function requireLocale(params: { lang?: string }): Locale {
  const locale = localeFromParam(params.lang);
  if (!locale) throw data("Not Found", { status: 404 });
  return locale;
}

/**
 * The page a request is for. Client navigations load data from `<path>.data?_routes=…`; this
 * strips that the same way React Router does (loaders also get it as their `url` argument).
 */
export function pageUrl(request: Request): URL {
  const url = new URL(request.url);
  url.pathname = url.pathname.endsWith("/_.data") ? url.pathname.slice(0, -"_.data".length) : url.pathname.replace(/\.data$/, "");
  url.searchParams.delete("_routes");
  return url;
}
