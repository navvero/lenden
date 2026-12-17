import type { Route } from "./+types/brand-icon";
import { monogram, NEUTRAL_BRAND_COLOR } from "~/lib/branding";
import { siteBranding } from "~/lib/branding.server";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * The favicon and home-screen icon of a customised brand that uploaded no icon: the monogram from
 * `BrandMark` (first letter on the brand colour, the providers' ribbon along the foot).
 */
export async function loader({ request }: Route.LoaderArgs) {
  const branding = await siteBranding(new URL(request.url).searchParams.get("lang") === "bn" ? "bn" : "en");
  const color = branding.color?.primary ?? NEUTRAL_BRAND_COLOR;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><clipPath id="t"><rect width="64" height="64" rx="16"/></clipPath></defs><g clip-path="url(#t)"><rect width="64" height="64" fill="${color}"/><rect y="54" width="16" height="10" fill="#E2136E"/><rect x="16" y="54" width="16" height="10" fill="#FFC20E"/><rect x="32" y="54" width="16" height="10" fill="#0E8C87"/><rect x="48" y="54" width="16" height="10" fill="#8C3494"/></g><text x="32" y="30" dominant-baseline="central" text-anchor="middle" fill="#FFFFFF" font-size="32" font-weight="800" font-family="Anek Bangla, Hind Siliguri, sans-serif">${esc(monogram(branding.name))}</text></svg>`;
  return new Response(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=300" } });
}
