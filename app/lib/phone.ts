import { localizeDigits } from "./format";
import type { Locale } from "./i18n";
/** Wallets and accounts are Bangladeshi, so the country is fixed. */
export const PHONE_COUNTRY = { code: "BD", dial: "+880" } as const;

const BN_DIGIT = /[০-৯]/g;

/** Turn Bangla digits into ASCII digits. */
export function asciiDigits(value: string): string {
  return value.replace(BN_DIGIT, (d) => String(d.charCodeAt(0) - 0x09e6));
}

/** The digits of a search box, as they'd appear inside a stored number ("০১৭১২" or "+880 1712" → "01712"). */
export const phoneSearch = (q: string) => asciiDigits(q).replace(/\D/g, "").replace(/^0?88/, "");

/** National part for the input: "+8801712345678" (or typed "01712345678") → "1712345678". */
export function nationalPart(value: string | null | undefined): string {
  const digits = asciiDigits(String(value ?? "")).replace(/\D/g, "");
  if (digits.startsWith("880")) return digits.slice(3);
  return digits.replace(/^0+/, "");
}

/** E.164 value submitted by the phone field: "1712345678" → "+8801712345678". Empty stays empty. */
export function joinPhone(national: string): string {
  const digits = asciiDigits(national).replace(/\D/g, "").replace(/^0+/, "");
  return digits ? `${PHONE_COUNTRY.dial}${digits}` : "";
}

/** Readable form of a stored number in the page's numerals: "+8801712345678" → "+880 1712-345678" (Bangla digits in bn). */
export function formatPhone(value: string, locale: Locale): string {
  const n = nationalPart(value);
  return localizeDigits(n.length === 10 ? `${PHONE_COUNTRY.dial} ${n.slice(0, 4)}-${n.slice(4)}` : `${PHONE_COUNTRY.dial} ${n}`, locale);
}

/** The number as typed in a wallet app: "+8801712345678" → "01712-345678" (Bangla digits in bn). */
export function formatLocalPhone(value: string, locale: Locale): string {
  const n = nationalPart(value);
  return localizeDigits(n.length === 10 ? `0${n.slice(0, 4)}-${n.slice(4)}` : `0${n}`, locale);
}

/** tel: href for a stored number. */
export function telHref(value: string): string {
  return `tel:${joinPhone(nationalPart(value))}`;
}
