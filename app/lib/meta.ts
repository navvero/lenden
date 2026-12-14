import { getDictionary, type Locale } from "./i18n";

type MetaMatches = ReadonlyArray<{ id: string; loaderData?: unknown } | undefined>;

/** The dictionary for a meta function: locale and product name come from the root loader. */
export function metaT(matches: MetaMatches) {
  const root = matches.find((match) => match?.id === "root")?.loaderData as { locale?: Locale; branding?: { name: string } } | undefined;
  return getDictionary(root?.locale ?? "bn", root?.branding?.name);
}

/** Standard <title> + description for a page. Every page is private, so none is indexed. */
export function pageMeta(matches: MetaMatches, title?: string, description?: string) {
  const t = metaT(matches);
  const fullTitle = title ? `${title} · ${t.brand.name}` : `${t.brand.name} · ${t.brand.tagline}`;
  return [{ title: fullTitle }, { name: "description", content: description || t.brand.description }, { name: "robots", content: "noindex, nofollow" }];
}
