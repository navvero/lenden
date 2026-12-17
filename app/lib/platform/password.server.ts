import { hash, verify } from "@node-rs/argon2";

/** Argon2id (native). On Cloudflare Workers the build swaps in platform/password.worker.ts. */
export const hashPassword = (password: string) => hash(password);

export const verifyPassword = (passwordHash: string, password: string) => verify(passwordHash, password).catch(() => false);
