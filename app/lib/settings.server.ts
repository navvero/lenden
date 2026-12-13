import { z } from "zod";
import { readSetting } from "./setting-store.server";
import { bdPhone } from "./validation";

/** Admin → Settings → General: who payers see on public pages and where notifications go. */
export const generalSettingsSchema = z.object({
  /** Business or personal name shown on checkout pages, links and invoices. */
  businessName: z.string().trim().max(80).default(""),
  /** Logo from the media library (full URL). */
  logoUrl: z.union([z.literal(""), z.url()]).default(""),
  /** Owner email: notifications and the contact line on public pages. */
  email: z.union([z.literal(""), z.email()]).default(""),
  /** Support phone with country code (+8801XXXXXXXXX). */
  phone: z.union([z.literal(""), bdPhone]).default(""),
  website: z.union([z.literal(""), z.url()]).default(""),
  /** Minutes a payer has to pay before a payment expires. */
  paymentExpiryMinutes: z.union([z.literal(""), z.string().trim().regex(/^\d{1,4}$/)]).default("30"),
  /** Email the owner a summary of yesterday each morning; anything but "off" (also "") means on. */
  dailySummary: z.union([z.literal(""), z.literal("on"), z.literal("off")]).default("on"),
  /** Put in front of new invoice numbers, e.g. "INV-" → INV-0001. */
  invoicePrefix: z.union([z.literal(""), z.string().trim().regex(/^[A-Za-z0-9-/]{1,12}$/)]).default("INV-"),
});
type GeneralSettings = z.infer<typeof generalSettingsSchema>;

/** Read settings field by field, so one bad stored value never blanks the rest. */
const lenientSchema = z.object(
  Object.fromEntries(Object.entries(generalSettingsSchema.shape).map(([key, field]) => [key, field.catch("")])) as {
    [K in keyof typeof generalSettingsSchema.shape]: z.ZodCatch<(typeof generalSettingsSchema.shape)[K]>;
  },
);

export async function getGeneralSettings(): Promise<GeneralSettings> {
  return lenientSchema.parse(await readSetting("general")) as GeneralSettings;
}

const DEFAULT_EXPIRY_MINUTES = 30;

/** Payment lifetime from settings, kept between 5 minutes and 7 days. */
export async function paymentExpiryMinutes() {
  const n = Number((await getGeneralSettings()).paymentExpiryMinutes);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.max(n, 5), 7 * 24 * 60) : DEFAULT_EXPIRY_MINUTES;
}

/** The business as payers see it on public pages. */
export function checkoutBusiness(general: GeneralSettings) {
  return { name: general.businessName, logoUrl: general.logoUrl || null, phone: general.phone, email: general.email };
}
