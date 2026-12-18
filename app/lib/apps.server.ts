import { createHash, randomBytes } from "node:crypto";
import type { App, Payment, Wallet } from "~/generated/prisma/client";
import { db } from "./db.server";
import { checkoutUrl } from "./site.server";
import { providerSlug } from "./wallets";

/**
 * Apps are the owner's websites that create payments through the REST API. Each has one API key
 * (`lak_…`, only its SHA-256 is stored, shown once) and a webhook secret (`whsec_…`, kept so
 * deliveries can be signed).
 */
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export const newWebhookSecret = () => `whsec_${randomBytes(24).toString("base64url")}`;

/** A fresh API key for the app; the old one stops working. Returns the key to show once. */
export async function rotateApiKey(appId: string) {
  const key = `lak_${randomBytes(32).toString("base64url")}`;
  await db.app.update({ where: { id: appId }, data: { keyHash: sha256(key), keyPrefix: key.slice(0, 10) } });
  return key;
}

export function revokeApiKey(appId: string) {
  return db.app.update({ where: { id: appId }, data: { keyHash: null, keyPrefix: null } });
}

/** The active app behind `Authorization: Bearer lak_…`, or null. */
export async function authenticateApp(request: Request) {
  const key = request.headers.get("authorization")?.match(/^Bearer\s+(lak_[A-Za-z0-9_-]{20,80})$/)?.[1];
  if (!key) return null;
  const app = await db.app.findUnique({ where: { keyHash: sha256(key) } });
  if (!app?.isActive) return null;
  // Touch at most once a minute.
  if (!app.lastUsedAt || Date.now() - app.lastUsedAt.getTime() > 60_000) await db.app.update({ where: { id: app.id }, data: { lastUsedAt: new Date() } });
  return app;
}

/** The hostname-like entries of an allowed-domains list, tidied: no scheme, path, port or "*." (subdomains always match), no repeats. */
export function parseDomains(value: string) {
  const hosts = value
    .split(/[\s,]+/)
    .map((d) =>
      d
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/[/?#].*$/, "")
        .replace(/:\d+$/, "")
        .replace(/^\*\./, "")
        .replace(/\.$/, ""),
    )
    .filter(Boolean);
  return [...new Set(hosts)];
}

/** Is every entry a real hostname (e.g. shop.example.com, localhost)? A typo would otherwise never match. */
export const domainsValid = (value: string) => parseDomains(value).every((d) => /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/.test(d));

/** A return URL the app may send payers to: http(s), and on one of its allowed hosts when it lists any. */
export function returnUrlAllowed(app: Pick<App, "allowedDomains">, url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
  const domains = parseDomains(app.allowedDomains);
  if (!domains.length) return true;
  const host = parsed.hostname.toLowerCase();
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Where the payer goes after the checkout, with the payment's id and result added. */
export function returnUrl(base: string, publicId: string, status: Payment["status"]) {
  const url = new URL(base);
  // Only web addresses: the checkout links and redirects to it.
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  url.searchParams.set("payment_id", publicId);
  url.searchParams.set("status", status.toLowerCase());
  return url.toString();
}

const taka = (minor: number | null) => (minor == null ? null : (minor / 100).toFixed(2));

/** The payment as the API and webhooks show it (`request` makes checkoutUrl match the caller's address in development). */
export function serializePayment(p: Payment & { wallet?: Pick<Wallet, "provider" | "number"> | null }, request?: Request) {
  return {
    id: p.publicId,
    status: p.status.toLowerCase(),
    amount: taka(p.amountMinor),
    // Fee of the wallet or method the payer chose; they pay amount + fee.
    fee: taka(p.feeMinor),
    currency: "BDT",
    description: p.description,
    externalId: p.externalId,
    metadata: p.metadata ?? null,
    customer: { name: p.customerName, phone: p.customerPhone, email: p.customerEmail },
    checkoutUrl: checkoutUrl(p.publicId, request),
    expiresAt: p.expiresAt.toISOString(),
    createdAt: p.createdAt.toISOString(),
    paidAt: p.paidAt?.toISOString() ?? null,
    paidAmount: taka(p.paidAmountMinor),
    refundedAmount: taka(p.refundedMinor),
    provider: p.status === "PAID" && p.wallet ? providerSlug(p.wallet.provider) : null,
    trxId: p.trxId,
    payerNumber: p.payerNumber,
    // false while a smart-verified payment still waits for its SMS (it may yet be cancelled).
    smsConfirmed: p.status === "PAID" ? !p.awaitingSms : null,
  };
}
