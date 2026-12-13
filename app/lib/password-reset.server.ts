import { createHash, randomBytes } from "node:crypto";
import { db } from "./db.server";

const TTL_MS = 60 * 60 * 1000;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** New single-use token; older unused tokens of the user stop working. */
export async function createResetToken(userId: string) {
  const token = randomBytes(32).toString("base64url");
  await db.$transaction([
    db.passwordResetToken.deleteMany({ where: { userId } }),
    db.passwordResetToken.create({ data: { userId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + TTL_MS) } }),
  ]);
  return token;
}

/** The token's row if it is still usable. */
export async function findResetToken(token: string) {
  if (!token || token.length > 100) return null;
  const row = await db.passwordResetToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } });
  if (!row || row.usedAt || row.expiresAt < new Date() || !row.user.isActive) return null;
  return row;
}
