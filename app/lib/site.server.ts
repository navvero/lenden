/**
 * The address people and phones should use to reach this server: SITE_URL in production; in
 * development the address of the current request (so a phone on the LAN gets the LAN address).
 */
export function publicOrigin(request?: Request) {
  const site = process.env.SITE_URL?.replace(/\/$/, "");
  if (process.env.NODE_ENV === "production" && site) return site;
  return request ? new URL(request.url).origin : (site ?? "http://localhost:5173");
}

/** Checkout link for a payment. */
export function checkoutUrl(publicId: string, request?: Request) {
  return `${publicOrigin(request)}/pay/${publicId}`;
}
