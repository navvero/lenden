import { redirect } from "react-router";
import type { Route } from "./+types/home";
import { getUser } from "~/lib/auth.server";
import { localizePath } from "~/lib/i18n";
import { requireLocale } from "~/lib/route.server";

/** There is no public home page: the team goes to the dashboard, everyone else to sign-in. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  throw redirect(localizePath((await getUser(request)) ? "/admin" : "/login", locale));
}

/** Never rendered (the loader always redirects); its presence keeps this a page route, so errors render as pages. */
export default function Home() {
  return null;
}
