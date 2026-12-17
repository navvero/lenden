import { localizeDigits } from "~/lib/format";
import { getDictionary } from "~/lib/i18n";

/**
 * Editor text in the site's language, from the `editor` section of the site's locale files (keyed
 * by the English text). The wrapper sets the locale on every render (server and browser alike), so
 * labels match during hydration.
 */
let current: "bn" | "en" = "bn";

export function setEditorLocale(locale: "bn" | "en") {
  current = locale;
}

/** English source text in the current editor language; `{n}` is filled from `values`. */
export function tr(text: string, values: Record<string, string | number> = {}): string {
  const heading = /^Heading (\d)$/.exec(text);
  if (heading) return tr("Heading {n}", { n: localizeDigits(heading[1], current) });
  const dictionary = getDictionary(current).editor as Record<string, string>;
  const template = dictionary[text] ?? text;
  return template.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ""));
}
