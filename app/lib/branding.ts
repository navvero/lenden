/**
 * The site's branding (Admin → Settings → Branding) as pages use it. Empty settings fall back to
 * Lenden's own: its name from the dictionaries, the mark in `components/brand/Brand.tsx`, its
 * green from DESIGN.md and the icons in `public/`.
 */
export type Branding = {
  /** Product name in the current language. */
  name: string;
  /** Square icon: favicon, home-screen icon and the mark next to the name. */
  iconUrl: string | null;
  /** Wide logo for light backgrounds; replaces mark + name. */
  logoUrl: string | null;
  /** Wide logo for dark backgrounds (the admin sidebar); falls back to the mark + name. */
  logoDarkUrl: string | null;
  /** Primary colour and its shades, or null for Lenden's green. */
  color: { primary: string; active: string; soft: string } | null;
};

/** Lenden's green (DESIGN.md `primary`). */
export const DEFAULT_BRAND_COLOR = "#12805C";

/** Lenden's own icons, served from `public/`. */
export const DEFAULT_ICONS = { svg: "/favicon.svg", png192: "/icon-192.png", png512: "/icon-512.png", apple: "/apple-touch-icon.png" } as const;

/** CSS variables that recolour the primary tokens, for a `style` attribute. */
export function brandStyle(branding: Branding): Record<string, string> | undefined {
  if (!branding.color) return undefined;
  return { "--color-primary": branding.color.primary, "--color-primary-active": branding.color.active, "--color-primary-soft": branding.color.soft };
}
