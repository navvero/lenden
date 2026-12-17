import type { Dictionary } from "./i18n";

/** A webhook delivery's last problem in words: the stored code from `deliver()` plus the status the app answered with. */
export function deliveryProblem(t: Dictionary, code: number | null, error: string | null) {
  const e = t.admin.apps.deliveryErrors;
  if (error === "http" || (!error && code != null)) return code != null ? `HTTP ${code}` : "—";
  if (error === "no_url" || error === "app_off" || error === "private_url" || error === "timeout" || error === "network") return e[error];
  return "—";
}
