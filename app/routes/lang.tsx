import { Outlet } from "react-router";
import type { Route } from "./+types/lang";
import { requireLocale } from "~/lib/route.server";

export function loader({ params }: Route.LoaderArgs) {
  requireLocale(params);
  return null;
}

export default function LangRoute() {
  return <Outlet />;
}

export { ErrorBoundary } from "~/components/layout/ErrorPage";
