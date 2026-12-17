import { data, Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteLoaderData } from "react-router";
import type { Route } from "./+types/root";
import { ConfirmProvider } from "~/components/ui/Confirm";
import { Toast } from "~/components/ui/Toast";
import { getUser } from "~/lib/auth.server";
import { brandStyle, DEFAULT_ICONS, siteIcon, themeColor } from "~/lib/branding";
import { siteBranding } from "~/lib/branding.server";
import { localeFromPath } from "~/lib/i18n";
import { getSession, sessionStorage } from "~/lib/session.server";
import { systemTimeZone } from "~/lib/settings.server";
import { TimeZoneProvider } from "~/lib/timezone-context";
import { viewerTimeZone } from "~/lib/timezone.server";
import "./styles/app.css";

export const links: Route.LinksFunction = () => [
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Anek+Bangla:wdth,wght@75..100,400..800&family=JetBrains+Mono:wght@500;700&display=swap",
  },
];

export async function loader({ request, url }: Route.LoaderArgs) {
  const locale = localeFromPath(url.pathname);
  const session = await getSession(request);
  const toast = session.get("toast") ?? null;
  const user = await getUser(request);
  const [system, viewer, branding] = await Promise.all([systemTimeZone(), viewerTimeZone(request), siteBranding(locale)]);
  return data(
    { locale, user, toast, timeZone: { system, viewer }, branding },
    toast ? { headers: { "Set-Cookie": await sessionStorage.commitSession(session) } } : undefined,
  );
}

/** Security headers for every document response (HSTS only in production, which is always HTTPS). */
export const headers: Route.HeadersFunction = () => ({
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  ...(process.env.NODE_ENV === "production" ? { "Strict-Transport-Security": "max-age=31536000; includeSubDomains" } : {}),
});

export function Layout({ children }: { children: React.ReactNode }) {
  const rootData = useRouteLoaderData<typeof loader>("root");
  const branding = rootData?.branding;
  // Branding from Settings recolours the primary tokens and replaces the icons site-wide.
  return (
    <html lang={rootData?.locale ?? "bn"} style={branding ? brandStyle(branding) : undefined}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content={themeColor(branding)} />
        {branding?.custom ? (
          <>
            <link rel="icon" href={siteIcon(branding, rootData?.locale ?? "bn")} />
            {/* iOS ignores SVG touch icons: only an uploaded icon is offered there. */}
            {branding.iconUrl ? <link rel="apple-touch-icon" href={branding.iconUrl} /> : null}
          </>
        ) : (
          <>
            <link rel="icon" href={DEFAULT_ICONS.svg} type="image/svg+xml" />
            <link rel="apple-touch-icon" href={DEFAULT_ICONS.apple} />
          </>
        )}
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="robots" content="noindex, nofollow" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <Toast toast={rootData?.toast ?? null} />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App({ loaderData }: Route.ComponentProps) {
  return (
    <TimeZoneProvider viewer={loaderData.timeZone.viewer} system={loaderData.timeZone.system}>
      <ConfirmProvider>
        <Outlet />
      </ConfirmProvider>
    </TimeZoneProvider>
  );
}

export { ErrorBoundary } from "~/components/layout/ErrorPage";
