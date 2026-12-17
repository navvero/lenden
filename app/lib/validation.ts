import { z } from "zod";

/**
 * A web address (http or https only). Plain `z.url()` also takes `javascript:` and `data:` URLs,
 * which would run script when the page links or redirects to them.
 */
export const httpUrl = () => z.url({ protocol: /^https?$/ });

/**
 * Bangladeshi mobile number (013–019), stored with the country code: +8801XXXXXXXXX.
 * Accepts +880, 880 or 0 prefixes, spaces, dashes and Bangla digits.
 */
export const bdPhone = z
  .string()
  .trim()
  .transform((v) =>
    v
      .replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6))
      .replace(/[\s-]/g, "")
      .replace(/^\+?88/, ""),
  )
  .pipe(z.string().regex(/^01[3-9]\d{8}$/, "phone"))
  .transform((local) => `+88${local}`);

export const password = z.string().min(8, "passwordMin").max(128);

/** Flatten zod issues into `{ field: messageKey }`. The message is a dictionary key. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}
