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

/** A moment's calendar date in a timezone ("14 December 2026"). */
export function formatDate(date: Date | string, locale: Locale, timeZone: string): string {
  return new Intl.DateTimeFormat(locale === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone }).format(new Date(date));
}

/** A day key ("2026-12-14") as a date; keys are already calendar days, so no timezone applies. */
export const formatDay = (key: string, locale: Locale) => formatDate(`${key}T00:00:00Z`, locale, "UTC");

/**
 * A moment's date and time in a timezone: "14 Dec 2026, 19:05" in English, and in Bangla the
 * time of day as a word before the time ("১৪ ডিসে, ২০২৬, সন্ধ্যা ৭:০৫"), never AM/PM.
 */
export function formatDateTime(date: Date | string, locale: Locale, timeZone: string): string {
  const moment = new Date(date);
  if (locale === "en") return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(moment);
  const day = new Intl.DateTimeFormat("bn-BD", { day: "numeric", month: "short", year: "numeric", timeZone }).format(moment);
  const parts = new Intl.DateTimeFormat("bn-BD", { hour: "numeric", minute: "2-digit", hourCycle: "h12", dayPeriod: "short", timeZone }).formatToParts(moment);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? "";
  // Everyday Bangla says রাত, not the formal রাত্রি.
  return `${day}, ${value("dayPeriod").replace("রাত্রি", "রাত")} ${value("hour")}:${value("minute")}`;
}

/** Show digits in a free-form string (e.g. "2-3") in the locale's numerals. */
export function localizeDigits(value: string, locale: Locale): string {
  return locale === "bn" ? toBanglaDigits(value) : value;
}

/** File size for people: "240 KB", "1.4 MB" (Bangla digits in bn). */
export function formatBytes(bytes: number, locale: Locale): string {
  if (bytes < 1024 * 1024) return `${formatNumber(Math.max(1, Math.round(bytes / 1024)), locale)} KB`;
  const mb = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024);
  return `${locale === "bn" ? toBanglaDigits(mb) : mb} MB`;
}
