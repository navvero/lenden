/** Where a payment came from. Shared by the reports page (client) and its server code. */
export const SOURCES = ["manual", "api", "link", "invoice"] as const;
export type Source = (typeof SOURCES)[number];

export const sourceOf = (p: { appId: string | null; linkId: string | null; invoiceId: string | null }): Source =>
  p.appId ? "api" : p.linkId ? "link" : p.invoiceId ? "invoice" : "manual";
