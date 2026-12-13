import { redirect } from "react-router";
import type { Route } from "./+types/logout";
import { logout } from "~/lib/auth.server";
import { getDictionary, localizePath } from "~/lib/i18n";
import { requireLocale } from "~/lib/route.server";
import { getSession } from "~/lib/session.server";

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const session = await getSession(request);
  session.flash("toast", { kind: "success", message: getDictionary(locale).auth.loggedOut });
  return logout(request, localizePath("/login", locale), session);
}

export function loader({ params }: Route.LoaderArgs) {
  throw redirect(localizePath("/", requireLocale(params)));
}
