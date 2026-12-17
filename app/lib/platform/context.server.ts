import { waitUntil } from "@vercel/functions";

/**
 * Work that may finish after the response (emails, webhooks, alerts). On Vercel `waitUntil` keeps
 * the function alive until it settles; on the Docker server it does nothing, because the one
 * long-running process finishes the work on its own.
 */
export function runAfterResponse(work: Promise<unknown>) {
  waitUntil(work);
}
