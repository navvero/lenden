import { randomBytes } from "node:crypto";
import type { PaymentLink } from "~/generated/prisma/client";
import { db } from "./db.server";
import { localizePath, type Locale } from "./i18n";
import { createPayment } from "./payments.server";
import { publicOrigin } from "./site.server";

/** Lower-case letters and digits, easy to read out. */
export function newSlug() {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(randomBytes(8), (b) => alphabet[b % alphabet.length]).join("");
}

export const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

type LinkState = "open" | "inactive" | "expired" | "used";

/** Whether a link still takes payments, given how many payments it has taken (paid, or paid and refunded). */
export function linkStateFrom(link: Pick<PaymentLink, "isActive" | "expiresAt" | "singleUse">, takenCount: number): LinkState {
  if (!link.isActive) return "inactive";
  if (link.expiresAt && link.expiresAt < new Date()) return "expired";
  return link.singleUse && takenCount > 0 ? "used" : "open";
}

/** Whether a link still takes payments. A payment refunded later still used a single-use link up. */
export async function linkState(link: PaymentLink): Promise<LinkState> {
  const taken = link.singleUse ? await db.payment.count({ where: { linkId: link.id, status: { in: ["PAID", "REFUNDED"] } } }) : 0;
  return linkStateFrom(link, taken);
}

export function linkUrl(slug: string, request?: Request) {
  return `${publicOrigin(request)}/l/${slug}`;
}

/** A payer filled in the link's form: make the payment they'll pay at /pay. */
export function startLinkPayment(
  link: PaymentLink,
  input: { amountMinor: number; name: string | null; phone: string | null; email: string | null; answers: { label: string; value: string }[]; locale: Locale },
  request: Request,
) {
  return createPayment({
    amountMinor: input.amountMinor,
    description: link.title,
    customerName: input.name,
    customerPhone: input.phone,
    customerEmail: input.email,
    linkId: link.id,
    answers: input.answers.length ? input.answers : null,
    locale: input.locale,
    successUrl: link.successUrl,
    cancelUrl: `${publicOrigin(request)}${localizePath(`/l/${link.slug}`, input.locale)}`,
  });
}
