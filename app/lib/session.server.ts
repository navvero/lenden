import { createCookieSessionStorage } from "react-router";

/** `v` is the user's `sessionVersion` when the cookie was issued. */
type SessionData = { userId: string; v: number };
type FlashData = { toast: { kind: "success" | "error"; message: string } };

const secret = process.env.SESSION_SECRET;
if (!secret) throw new Error("SESSION_SECRET is not set");

export const sessionStorage = createCookieSessionStorage<SessionData, FlashData>({
  cookie: {
    name: "__lenden",
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secrets: [secret],
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30,
  },
});

export type AppSession = Awaited<ReturnType<typeof getSession>>;

export function getSession(request: Request) {
  return sessionStorage.getSession(request.headers.get("Cookie"));
}
