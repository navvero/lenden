import { data, Links, Meta, Outlet, Scripts, ScrollRestoration, useRouteLoaderData } from "react-router";
import type { Route } from "./+types/root";
import { ConfirmProvider } from "~/components/ui/Confirm";
import { Toast } from "~/components/ui/Toast";
import { getUser } from "~/lib/auth.server";
import { localeFromPath } from "~/lib/i18n";
import { getSession, sessionStorage } from "~/lib/session.server";
import { systemTimeZone } from "~/lib/settings.server";
import { TimeZoneProvider } from "~/lib/timezone-context";
import { viewerTimeZone } from "~/lib/timezone.server";
import "./styles/app.css";

export const links: Route.LinksFunction = () => [
  { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
  { rel: "preconnect", href: "https://fonts.googleapis.com" },
  { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
  {
    rel: "stylesheet",
    href: "https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&family=JetBrains+Mono:wght@500&family=Manrope:wght@400;500;600;700;800&display=swap",
  },
];

export async function loader({ request, url }: Route.LoaderArgs) {
  const locale = localeFromPath(url.pathname);
  const session = await getSession(request);
  const toast = session.get("toast") ?? null;
  const user = await getUser(request);
  const [system, viewer] = await Promise.all([systemTimeZone(), viewerTimeZone(request)]);
  return data(
    { locale, user, toast, timeZone: { system, viewer } },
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
  return (
    <html lang={rootData?.locale ?? "bn"}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#0E1A16" />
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
