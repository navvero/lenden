import { z } from "zod";
import { brandShades, HEX } from "./color";
import type { Branding } from "./branding";
import { DEFAULT_BRAND_NAME, getDictionary, type Locale } from "./i18n";
import { readSetting } from "./setting-store.server";

const mediaUrl = z.union([z.literal(""), z.url()]).default("");

/** Admin → Settings → Branding, stored in the "branding" setting row. Empty means Lenden's own. */
export const brandingSchema = z.object({
  /** Product name (both languages unless `nameBn` is set). */
  name: z.string().trim().max(40).default(""),
  /** Product name on Bangla pages. */
  nameBn: z.string().trim().max(40).default(""),
  iconUrl: mediaUrl,
  logoUrl: mediaUrl,
  logoDarkUrl: mediaUrl,
  /** Primary colour (#RRGGBB) for buttons, links and highlights everywhere, emails included. */
  color: z.union([z.literal(""), z.string().trim().regex(HEX)]).default(""),
});
export type BrandingSettings = z.infer<typeof brandingSchema>;

/** Read field by field, so one bad stored value never blanks the rest. */
const lenientSchema = z.object(
  Object.fromEntries(Object.entries(brandingSchema.shape).map(([key, field]) => [key, field.catch("")])) as {
    [K in keyof typeof brandingSchema.shape]: z.ZodCatch<(typeof brandingSchema.shape)[K]>;
  },
);

export async function getBrandingSettings(): Promise<BrandingSettings> {
  return lenientSchema.parse(await readSetting("branding")) as BrandingSettings;
}

/** The site's branding for pages in `locale`. */
export async function siteBranding(locale: Locale): Promise<Branding> {
  const b = await getBrandingSettings();
  return {
    name: (locale === "bn" ? b.nameBn || b.name : b.name || b.nameBn) || DEFAULT_BRAND_NAME[locale],
    iconUrl: b.iconUrl || null,
    logoUrl: b.logoUrl || null,
    logoDarkUrl: b.logoDarkUrl || null,
    color: b.color ? brandShades(b.color) : null,
  };
}

/** The dictionary with the site's product name, for copy written on the server (emails, alerts). */
export async function brandDictionary(locale: Locale) {
  return getDictionary(locale, (await siteBranding(locale)).name);
}
