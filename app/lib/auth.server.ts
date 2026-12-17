import { redirect } from "react-router";
import type { Role } from "~/generated/prisma/enums";
import { db } from "./db.server";
import { localeFromPath, localizePath } from "./i18n";
import { pageUrl } from "./route.server";
import { getSession, sessionStorage, type AppSession } from "./session.server";
import { hash, verify } from "@node-rs/argon2";

/** Argon2id. */
export const hashPassword = (password: string) => hash(password);

/** Never throws: an unusable hash simply doesn't match. */
export const verifyPassword = (passwordHash: string, password: string) => verify(passwordHash, password).catch(() => false);

let dummy: Promise<string> | undefined;
/** A hash of a random password, checked when the phone has no account (see the login action). */
export function dummyHash() {
  dummy ??= hashPassword(crypto.randomUUID());
  return dummy;
}

const publicUserSelect = { id: true, name: true, phone: true, email: true, role: true } as const;
export type SessionUser = { id: string; name: string; phone: string; email: string | null; role: Role };

export async function getUser(request: Request): Promise<SessionUser | null> {
  const session = await getSession(request);
  const userId = session.get("userId");
  if (!userId) return null;
  return db.user.findFirst({ where: { id: userId, isActive: true, sessionVersion: session.get("v") ?? -1 }, select: publicUserSelect });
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

/**
 * Only same-site paths. Checked by resolving against a placeholder origin, because browsers read
 * forms like "/\\evil.com" or "/%09/evil.com" as another site.
 */
export function safeNext(next: string | null, fallback: string): string {
  if (!next || !next.startsWith("/")) return fallback;
  try {
    const url = new URL(next, "https://lenden.invalid");
    return url.origin === "https://lenden.invalid" ? url.pathname + url.search + url.hash : fallback;
  } catch {
    return fallback;
  }
}

/** Sign the user in on this browser (also used to re-issue the cookie after the user changes their own password). */
export async function signIn(session: AppSession, user: { id: string; sessionVersion: number }) {
  session.set("userId", user.id);
  session.set("v", user.sessionVersion);
  return sessionStorage.commitSession(session);
}

export async function createUserSession(request: Request, user: { id: string; sessionVersion: number }, to: string, existing?: AppSession) {
  const session = existing ?? (await getSession(request));
  return redirect(to, { headers: { "Set-Cookie": await signIn(session, user) } });
}

export async function logout(request: Request, to: string, existing?: AppSession) {
  const session = existing ?? (await getSession(request));
  session.unset("userId");
  session.unset("v");
  return redirect(to, { headers: { "Set-Cookie": await sessionStorage.commitSession(session) } });
}
