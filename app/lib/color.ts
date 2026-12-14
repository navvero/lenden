/** Hex colour helpers for the brand colour (Settings → Branding): contrast check and the shades the primary tokens need. */

type Rgb = [number, number, number];

const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as Rgb;
const toHex = (rgb: Rgb) => `#${rgb.map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`.toUpperCase();

/** WCAG relative luminance. */
function luminance(hex: string) {
  const [r, g, b] = toRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio of white text on this colour (4.5 or more reads well for button text). */
export const whiteContrast = (hex: string) => 1.05 / (luminance(hex) + 0.05);

export const HEX = /^#[0-9A-Fa-f]{6}$/;

/** The colour, a darker shade for pressed buttons and a light tint for selected rows. */
export function brandShades(hex: string) {
  const rgb = toRgb(hex);
  return {
    primary: hex.toUpperCase(),
    active: toHex(rgb.map((c) => c * 0.78) as Rgb),
    soft: toHex(rgb.map((c) => c + (255 - c) * 0.88) as Rgb),
  };
}
