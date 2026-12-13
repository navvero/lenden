import { getDictionary, type Locale } from "./i18n";

/** Standard <title> + description for a page. Every page is private, so none is indexed. */
export function pageMeta(locale: Locale | undefined, title?: string, description?: string) {
  const t = getDictionary(locale ?? "bn");
  const fullTitle = title ? `${title} · ${t.brand.name}` : `${t.brand.name} · ${t.brand.tagline}`;
  return [{ title: fullTitle }, { name: "description", content: description || t.brand.description }, { name: "robots", content: "noindex, nofollow" }];
}
