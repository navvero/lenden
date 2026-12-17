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

const mix = (a: Rgb, b: Rgb, t: number) => a.map((c, i) => c + (b[i] - c) * t) as Rgb;
const BLACK: Rgb = [10, 10, 10];
const WHITE: Rgb = [255, 255, 255];
const ON_DARK: Rgb = toRgb("#F1EFE8");

/** Contrast ratio between two colours (WCAG). */
function contrast(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `hex` mixed towards `target` just enough to reach `ratio` contrast against `background`. */
function readableOn(hex: string, target: Rgb, background: string, ratio: number) {
  for (let t = 0; t <= 1; t += 0.05) {
    const candidate = toHex(mix(toRgb(hex), target, t));
    if (contrast(candidate, background) >= ratio) return candidate;
  }
  return toHex(target);
}

/** RGB → HSL (h in degrees, s and l from 0 to 1) and back. */
function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function fromHsl(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

/**
 * The brand's hue, bright and saturated enough to stand out on its dark surfaces (what Lenden's
 * chrome yellow does): lightness rises until the contrast reaches `ratio`. Greys stay grey.
 */
function vividOn(hex: string, background: string, ratio: number) {
  const [h, s] = toHsl(toRgb(hex));
  const saturation = s < 0.25 ? s : Math.max(s, 0.7);
  for (let l = 0.5; l <= 0.92; l += 0.02) {
    const candidate = toHex(fromHsl(h, saturation, l));
    if (contrast(candidate, background) >= ratio) return candidate;
  }
  return readableOn(hex, WHITE, background, ratio);
}

/**
 * Every colour token that carries Lenden's own look, made from the brand colour: the primary and
 * its shades, the dark surfaces (admin rail, hero cards) and ink in the brand's hue, and an accent
 * that stays readable on those surfaces. Provider colours (and the ribbon made of them) and the
 * success/error colours are not Lenden's, so they stay.
 */
export function brandPalette(hex: string) {
  const rgb = toRgb(hex);
  const surfaceDark = toHex(mix(rgb, BLACK, 0.84));
  const accent = vividOn(hex, surfaceDark, 6);
  return {
    primary: hex.toUpperCase(),
    active: toHex(rgb.map((c) => c * 0.78) as Rgb),
    disabled: toHex(mix(rgb, WHITE, 0.75)),
    soft: toHex(mix(rgb, WHITE, 0.88)),
    ink: surfaceDark,
    surfaceDark,
    surfaceDarkSoft: toHex(mix(rgb, BLACK, 0.76)),
    surfaceDarkElevated: toHex(mix(rgb, BLACK, 0.64)),
    onDarkSoft: toHex(mix(ON_DARK, toRgb(surfaceDark), 0.36)),
    accent,
    accentInk: readableOn(toHex(rgb.map((c) => c * 0.78) as Rgb), BLACK, "#FFFFFF", 4.5),
    accentSoft: toHex(mix(rgb, WHITE, 0.86)),
  };
}

export type BrandPalette = ReturnType<typeof brandPalette>;
