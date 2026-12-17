import { z } from "zod";
import { brandPalette, HEX } from "./color";
import { NEUTRAL_BRAND_COLOR, type Branding } from "./branding";
import { DEFAULT_BRAND_NAME, getDictionary, type Locale } from "./i18n";
import { readSetting } from "./setting-store.server";
import { httpUrl } from "./validation";

const mediaUrl = z.union([z.literal(""), httpUrl()]).default("");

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
type BrandingSettings = z.infer<typeof brandingSchema>;

/** The stored branding (only ever saved through the schema above), with defaults for anything not set. */
export async function getBrandingSettings(): Promise<BrandingSettings> {
  return brandingSchema.parse(await readSetting("branding"));
}

/** The site's branding for pages in `locale`. */
export async function siteBranding(locale: Locale): Promise<Branding> {
  const b = await getBrandingSettings();
  const custom = Boolean(b.name || b.nameBn || b.iconUrl || b.logoUrl || b.logoDarkUrl || b.color);
  return {
    name: (locale === "bn" ? b.nameBn || b.name : b.name || b.nameBn) || DEFAULT_BRAND_NAME[locale],
    custom,
    iconUrl: b.iconUrl || null,
    logoUrl: b.logoUrl || null,
    logoDarkUrl: b.logoDarkUrl || null,
    color: custom ? brandPalette(b.color || NEUTRAL_BRAND_COLOR) : null,
  };
}

/** The dictionary with the site's product name, for copy written on the server (emails, alerts). */
export async function brandDictionary(locale: Locale) {
  return getDictionary(locale, (await siteBranding(locale)).name);
}
