import { hash, verify } from "@node-rs/argon2";
import { redirect } from "react-router";
import type { Role } from "~/generated/prisma/enums";
import { db } from "./db.server";
import { localeFromPath, localizePath } from "./i18n";
import { pageUrl } from "./route.server";
import { getSession, sessionStorage, type AppSession } from "./session.server";

export const hashPassword = (password: string) => hash(password);
/** Never throws: an unusable hash simply doesn't match. */
export const verifyPassword = (passwordHash: string, password: string) => verify(passwordHash, password).catch(() => false);

const publicUserSelect = { id: true, name: true, phone: true, email: true, role: true } as const;
export type SessionUser = { id: string; name: string; phone: string; email: string | null; role: Role };

export async function getUser(request: Request): Promise<SessionUser | null> {
  const session = await getSession(request);
  const userId = session.get("userId");
  if (!userId) return null;
  return db.user.findFirst({ where: { id: userId, isActive: true }, select: publicUserSelect });
}

async function requireUser(request: Request): Promise<SessionUser> {
  const user = await getUser(request);
  if (!user) {
    const url = pageUrl(request);
    const locale = localeFromPath(url.pathname);
    const next = encodeURIComponent(url.pathname + url.search);
    throw redirect(`${localizePath("/login", locale)}?next=${next}`);
  }
  return user;
}

export async function requireRole(request: Request, roles: Role[]): Promise<SessionUser> {
  const user = await requireUser(request);
  if (!roles.includes(user.role)) throw new Response("Forbidden", { status: 403 });
  return user;
}

/** Only allow same-site relative redirects. */
export function safeNext(next: string | null, fallback: string): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return fallback;
  return next;
}

export async function createUserSession(request: Request, userId: string, to: string, existing?: AppSession) {
  const session = existing ?? (await getSession(request));
  session.set("userId", userId);
  return redirect(to, { headers: { "Set-Cookie": await sessionStorage.commitSession(session) } });
}

export async function logout(request: Request, to: string, existing?: AppSession) {
  const session = existing ?? (await getSession(request));
  session.unset("userId");
  return redirect(to, { headers: { "Set-Cookie": await sessionStorage.commitSession(session) } });
}
