import { z } from "zod";
import type { Locale } from "./i18n";
import type { WalletProvider } from "~/generated/prisma/enums";
import { readSetting } from "./setting-store.server";
import { DEFAULT_TIME_ZONE, isTimeZone } from "./timezone";
import { PROVIDER_SENDERS } from "./sms-parser";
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
  /** System timezone: where days start for the server's own work (see app/lib/timezone.ts). */
  timeZone: z.string().trim().refine(isTimeZone).default(DEFAULT_TIME_ZONE),
  /** Minutes a payer has to pay before a payment expires. */
  paymentExpiryMinutes: z.union([z.literal(""), z.string().trim().regex(/^\d{1,4}$/)]).default("30"),
  /** Language of the owner's emails and chat alerts. */
  ownerLocale: z.union([z.literal(""), z.literal("bn"), z.literal("en")]).default("bn"),
  /** Email the owner a summary of yesterday each morning; anything but "off" (also "") means on. */
  dailySummary: z.union([z.literal(""), z.literal("on"), z.literal("off")]).default("on"),
  /** Email open invoices' customers before and after the due date; anything but "off" means on. */
  invoiceReminders: z.union([z.literal(""), z.literal("on"), z.literal("off")]).default("on"),
  /** Days before the due date for the first reminder (0 = on the due date). */
  reminderDaysBefore: z.union([z.literal(""), z.string().trim().regex(/^\d{1,2}$/)]).default("2"),
  /** Days between reminders once the invoice is overdue. */
  reminderEveryDays: z.union([z.literal(""), z.string().trim().regex(/^\d{1,2}$/)]).default("3"),
  /** Reminders per invoice at most. */
  reminderMax: z.union([z.literal(""), z.string().trim().regex(/^\d{1,2}$/)]).default("3"),
  /** Put in front of new invoice numbers, e.g. "INV-" → INV-0001. */
  invoicePrefix: z.union([z.literal(""), z.string().trim().regex(/^[A-Za-z0-9-/]{1,12}$/)]).default("INV-"),
});
type GeneralSettings = z.infer<typeof generalSettingsSchema>;

/** Read settings field by field, so one bad stored value never blanks the rest. */
const lenientSchema = z.object(
  Object.fromEntries(Object.entries(generalSettingsSchema.shape).map(([key, field]) => [key, (field as z.ZodType).catch("")])) as {
    [K in keyof typeof generalSettingsSchema.shape]: z.ZodCatch<(typeof generalSettingsSchema.shape)[K]>;
  },
);

export async function getGeneralSettings(): Promise<GeneralSettings> {
  return lenientSchema.parse(await readSetting("general")) as GeneralSettings;
}

/** The system timezone from Settings (Asia/Dhaka until changed). */
export async function systemTimeZone() {
  const zone = (await getGeneralSettings()).timeZone;
  return isTimeZone(zone) ? zone : DEFAULT_TIME_ZONE;
}

/** Language of the owner's emails and chat alerts (Settings), Bangla by default. */
export async function ownerLocale(): Promise<Locale> {
  return (await getGeneralSettings()).ownerLocale === "en" ? "en" : "bn";
}

const DEFAULT_EXPIRY_MINUTES = 30;

/** Payment lifetime from settings, kept between 5 minutes and 7 days. */
export async function paymentExpiryMinutes() {
  const n = Number((await getGeneralSettings()).paymentExpiryMinutes);
  return Number.isFinite(n) && n > 0 ? Math.min(Math.max(n, 5), 7 * 24 * 60) : DEFAULT_EXPIRY_MINUTES;
}

/** The business as payers see it on public pages. */
export function checkoutBusiness(general: GeneralSettings) {
  return {
    name: general.businessName,
    logoUrl: general.logoUrl || null,
    phone: general.phone,
    email: general.email,
  };
}

/**
 * Admin → Settings → SMS senders: extra sender ids per provider (comma separated), added to the
 * built-in ones. Stored in the "senders" setting row as { BKASH: "bKash Ltd, 01…" }.
 */
export async function getExtraSenders(): Promise<Partial<Record<WalletProvider, string>>> {
  const stored = await readSetting("senders");
  return Object.fromEntries(Object.entries(stored).filter(([k, v]) => k in PROVIDER_SENDERS && typeof v === "string")) as Partial<Record<WalletProvider, string>>;
}

export const splitSenders = (value: string) =>
  value
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x.length >= 2 && x.length <= 40)
    .slice(0, 10);

/** Built-in plus extra sender ids for every provider: what the phones forward and what SMS are read as. */
export async function getSenderMap(): Promise<Record<WalletProvider, string[]>> {
  const extra = await getExtraSenders();
  return Object.fromEntries(
    (Object.entries(PROVIDER_SENDERS) as [WalletProvider, string[]][]).map(([provider, own]) => [provider, [...new Set([...own, ...splitSenders(extra[provider] ?? "")])]]),
  ) as Record<WalletProvider, string[]>;
}
