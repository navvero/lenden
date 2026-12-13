import type { Role } from "~/generated/prisma/enums";
import { requireRole, type SessionUser } from "./auth.server";
import { getSession, sessionStorage } from "./session.server";
import { data, redirect } from "react-router";

const STAFF_ROLES: Role[] = ["STAFF", "ADMIN"];

/** Staff or admin. */
export function requireStaff(request: Request): Promise<SessionUser> {
  return requireRole(request, STAFF_ROLES);
}

/** Admin only: team accounts and settings. */
export function requireAdmin(request: Request): Promise<SessionUser> {
  return requireRole(request, ["ADMIN"]);
}

/** Return action data with a success toast attached. */
export async function okToast<T>(request: Request, message: string, payload: T) {
  const session = await getSession(request);
  session.flash("toast", { kind: "success", message });
  return data(payload, { headers: { "Set-Cookie": await sessionStorage.commitSession(session) } });
}

/** Redirect (e.g. back to a list page) with a success toast. */
export async function redirectToast(request: Request, to: string, message: string): Promise<never> {
  const session = await getSession(request);
  session.flash("toast", { kind: "success", message });
  throw redirect(to, { headers: { "Set-Cookie": await sessionStorage.commitSession(session) } });
}

/** Parse a Taka amount from a form field into poisha. Returns null for blank. */
export function takaToMinor(value: FormDataEntryValue | null): number | null {
  const s = String(value ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}
