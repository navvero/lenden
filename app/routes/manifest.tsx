import type { Route } from "./+types/manifest";
import { DEFAULT_ICONS, siteIcon, themeColor } from "~/lib/branding";
import { siteBranding } from "~/lib/branding.server";

/** Web app manifest, so the panel installs to a phone's home screen with the site's name and icon. */
export async function loader(_: Route.LoaderArgs) {
  const branding = await siteBranding("en");
  const icons = branding.custom
    ? [{ src: siteIcon(branding, "en"), sizes: "any", purpose: "any" }]
    : [
        { src: DEFAULT_ICONS.svg, sizes: "any", type: "image/svg+xml", purpose: "any" },
        { src: DEFAULT_ICONS.png192, sizes: "192x192", type: "image/png", purpose: "any" },
        { src: DEFAULT_ICONS.png512, sizes: "512x512", type: "image/png", purpose: "any" },
      ];
  const manifest = {
    name: branding.name,
    short_name: branding.name,
    start_url: "/admin",
    scope: "/",
    display: "standalone",
    background_color: "#F7F6F2",
    theme_color: themeColor(branding),
    icons,
  };
  return new Response(JSON.stringify(manifest), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=300" } });
}
