import type { BrandPalette } from "./color";

/**
 * The site's branding (Admin → Settings → Branding) as pages use it. With nothing set, it is
 * Lenden's own: its name from the dictionaries, the mark in `components/brand/Brand.tsx`, its
 * colours from DESIGN.md and the icons in `public/`. Once anything is set (`custom`), nothing of
 * Lenden's shows: no Lenden mark (a monogram of the name instead, until an icon is uploaded) and
 * no Lenden colours (the brand colour's palette, or a neutral one). The providers' ribbon stays.
 */
export type Branding = {
  /** Product name in the current language. */
  name: string;
  /** Anything in Settings → Branding is set. */
  custom: boolean;
  /** Square icon: favicon, home-screen icon and the mark next to the name. */
  iconUrl: string | null;
  /** Wide logo for light backgrounds; replaces mark + name. */
  logoUrl: string | null;
  /** Wide logo for dark backgrounds (the admin sidebar); falls back to the mark + name. */
  logoDarkUrl: string | null;
  /** Every Lenden colour token made from the brand colour, or null for Lenden's own. */
  color: BrandPalette | null;
};

/** Lenden's teal (DESIGN.md `primary`). */
export const DEFAULT_BRAND_COLOR = "#0F766E";

/** The palette a customised brand gets when it sets no colour of its own: neutral graphite, not Lenden's teal. */
export const NEUTRAL_BRAND_COLOR = "#374151";

/** Lenden's own icons, served from `public/`. */
// The PNGs live under /icons/, not at the paths browsers try on their own (/apple-touch-icon.png),
// so a customised brand never shows Lenden's icon by accident.
export const DEFAULT_ICONS = { svg: "/favicon.svg", png192: "/icons/icon-192.png", png512: "/icons/icon-512.png", apple: "/icons/apple-touch-icon.png" } as const;

/** A customised brand without an uploaded icon: a monogram generated from its name and colour. */
const MONOGRAM_ICON = "/brand-icon.svg";

/** Lenden's dark surface, for `theme-color` when nothing is customised. */
const DEFAULT_SURFACE_DARK = "#0F1F1C";

/** The first letter of the name, for the monogram. */
export const monogram = (name: string) => (Array.from(name.trim())[0] ?? "").toLocaleUpperCase();

/** The favicon / home-screen icon to use; the monogram takes the page's language, so its letter matches the name shown. */
export const siteIcon = (branding: Branding, locale: "bn" | "en") => branding.iconUrl ?? (branding.custom ? `${MONOGRAM_ICON}?lang=${locale}` : DEFAULT_ICONS.svg);

/** Colour of the browser's toolbar (`theme-color`). */
export const themeColor = (branding: Branding | undefined) => branding?.color?.surfaceDark ?? DEFAULT_SURFACE_DARK;

/** CSS variables that recolour every Lenden colour token, for a `style` attribute. */
export function brandStyle(branding: Branding): Record<string, string> | undefined {
  const c = branding.color;
  if (!c) return undefined;
  return {
    "--color-primary": c.primary,
    "--color-primary-active": c.active,
    "--color-primary-disabled": c.disabled,
    "--color-primary-soft": c.soft,
    "--color-ink": c.ink,
    "--color-surface-dark": c.surfaceDark,
    "--color-surface-dark-soft": c.surfaceDarkSoft,
    "--color-surface-dark-elevated": c.surfaceDarkElevated,
    "--color-on-dark-soft": c.onDarkSoft,
    "--color-accent": c.accent,
    "--color-accent-ink": c.accentInk,
    "--color-accent-soft": c.accentSoft,
    "--color-body": c.body,
    "--color-body-strong": c.bodyStrong,
    "--color-muted": c.muted,
    "--color-muted-soft": c.mutedSoft,
    "--color-hairline": c.hairline,
    "--color-hairline-soft": c.hairlineSoft,
    "--color-surface-soft": c.surfaceSoft,
    "--color-surface-card": c.surfaceCard,
    "--color-on-dark": c.onDark,
  };
}
