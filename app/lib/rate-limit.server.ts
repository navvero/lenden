/**
 * Small in-memory fixed-window limiter. Good enough for a single app instance; use a shared
 * store (e.g. Redis) if the app is ever scaled to several instances.
 */
const buckets = new Map<string, { count: number; resetAt: number }>();

/**
 * The visitor's IP. On Vercel it is X-Real-IP, which Vercel sets itself (a client could send its
 * own CF-Connecting-IP there). The Docker server sits behind Cloudflare, which sets
 * CF-Connecting-IP and appends to (rather than replaces) any X-Forwarded-For the client sent, so
 * its header comes first.
 */
export function clientIp(request: Request): string {
  if (process.env.VERCEL) return request.headers.get("x-real-ip")?.trim() || "local";
  return request.headers.get("cf-connecting-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

/** True once the key has reached its limit (refuse the attempt); call `hit` on each failed attempt. */
export function isLimited(key: string, limit: number): boolean {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < Date.now()) return false;
  return bucket.count >= limit;
}

export function hit(key: string, windowMs: number) {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) buckets.set(key, { count: 1, resetAt: now + windowMs });
  else bucket.count += 1;
  if (buckets.size > 10_000) {
    for (const [k, b] of buckets) if (b.resetAt < now) buckets.delete(k);
  }
}

export function reset(key: string) {
  buckets.delete(key);
}
