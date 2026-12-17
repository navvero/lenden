import { argon2idAsync } from "@noble/hashes/argon2.js";
import { randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Argon2id in plain JavaScript for Cloudflare Workers, which can't load native modules. Same
 * PHC strings and defaults as @node-rs/argon2 (m=19456, t=2, p=1), so hashes work on both.
 */
const DEFAULTS = { m: 19456, t: 2, p: 1 };
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64").replace(/=+$/, "");

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const out = await argon2idAsync(password, salt, { ...DEFAULTS, dkLen: 32, version: 0x13 });
  return `$argon2id$v=19$m=${DEFAULTS.m},t=${DEFAULTS.t},p=${DEFAULTS.p}$${b64(salt)}$${b64(out)}`;
}

export async function verifyPassword(passwordHash: string, password: string) {
  try {
    const [, algorithm, version, params, salt, expected] = passwordHash.split("$");
    if (algorithm !== "argon2id" || version !== "v=19") return false;
    const p = Object.fromEntries(params.split(",").map((pair) => pair.split("=")));
    const want = Buffer.from(expected, "base64");
    const got = await argon2idAsync(password, Buffer.from(salt, "base64"), { m: Number(p.m), t: Number(p.t), p: Number(p.p), dkLen: want.length, version: 0x13 });
    return timingSafeEqual(Buffer.from(got), want);
  } catch {
    return false;
  }
}
