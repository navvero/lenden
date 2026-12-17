import { createHash, randomBytes } from "node:crypto";
import { db } from "./db.server";
import { localizePath, type Locale } from "./i18n";
import { publicOrigin } from "./site.server";

const TTL_MS = 15 * 60 * 1000;
export const PHONE_UPLOAD_MAX_FILES = 30;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** A new QR session for this staff member; their older open sessions stop working. */
export async function createPhoneSession(userId: string) {
  const token = randomBytes(24).toString("base64url");
  await db.$transaction([
    db.phoneUploadSession.updateMany({ where: { userId, closedAt: null }, data: { closedAt: new Date() } }),
    db.phoneUploadSession.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + TTL_MS) } }),
  ]);
  return token;
}

/** The session behind a token while it is still open, or null. */
export async function findOpenSession(token: string) {
  if (!token || token.length > 64) return null;
  const session = await db.phoneUploadSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { _count: { select: { media: true } }, user: { select: { isActive: true } } },
  });
  // A team member who was turned off can't keep uploading through a link they opened earlier.
  if (!session || session.closedAt || session.expiresAt < new Date() || !session.user.isActive) return null;
  return session;
}

/** Files received so far in a session owned by `userId` (null when not theirs). */
export async function sessionStatus(token: string, userId: string) {
  const session = await db.phoneUploadSession.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { media: { orderBy: { createdAt: "asc" }, select: { id: true, url: true, fileName: true } } },
  });
  if (!session || session.userId !== userId) return null;
  return { open: !session.closedAt && session.expiresAt > new Date(), expiresAt: session.expiresAt.toISOString(), media: session.media };
}

export async function closePhoneSession(token: string, userId: string) {
  await db.phoneUploadSession.updateMany({ where: { tokenHash: hashToken(token), userId, closedAt: null }, data: { closedAt: new Date() } });
}

/** The link the phone opens. */
export function phoneUploadUrl(request: Request, token: string, locale: Locale) {
  return `${publicOrigin(request)}${localizePath(`/phone-upload/${token}`, locale)}`;
}
