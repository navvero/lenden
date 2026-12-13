import type { Locale } from "./i18n";

const BN_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"];

/** Convert ASCII digits to Bangla digits. */
function toBanglaDigits(value: string): string {
  return value.replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}

export function formatNumber(value: number, locale: Locale): string {
  const formatted = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
  return locale === "bn" ? toBanglaDigits(formatted) : formatted;
}

/** Format an amount stored in poisha as Taka: 145000 → "৳১,৪৫০", 125050 → "৳১,২৫০.৫০" (paisa only when there are any). */
export function formatPrice(minor: number, locale: Locale): string {
  const paisa = minor % 100 !== 0;
  const formatted = new Intl.NumberFormat("en-IN", { minimumFractionDigits: paisa ? 2 : 0, maximumFractionDigits: 2 }).format(minor / 100);
  return `৳${locale === "bn" ? toBanglaDigits(formatted) : formatted}`;
}

export function formatDate(date: Date | string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(date));
}

/** Date and time, e.g. "13 Dec 2026, 10:20" (Bangladesh time). */
export function formatDateTime(date: Date | string, locale: Locale): string {
  return new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Dhaka",
  }).format(new Date(date));
}

/** Show digits in a free-form string (e.g. "2-3") in the locale's numerals. */
export function localizeDigits(value: string, locale: Locale): string {
  return locale === "bn" ? toBanglaDigits(value) : value;
}

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** Start of the given day in Bangladesh time (UTC+6, no DST), as a UTC Date. */
export function dhakaDayStart(date: Date, daysAgo = 0): Date {
  const local = new Date(date.getTime() + DHAKA_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - DHAKA_OFFSET_MS - daysAgo * 86400000);
}

/** YYYY-MM-DD key of a date in Bangladesh time. */
export function dhakaDateKey(date: Date): string {
  return new Date(date.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

/** File size for people: "240 KB", "1.4 MB" (Bangla digits in bn). */
export function formatBytes(bytes: number, locale: Locale): string {
  if (bytes < 1024 * 1024) return `${formatNumber(Math.max(1, Math.round(bytes / 1024)), locale)} KB`;
  return `${formatNumber(Math.round((bytes / 1024 / 1024) * 10) / 10, locale)} MB`;
}
