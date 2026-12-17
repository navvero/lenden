import { z } from "zod";

/** JSON error body every API route uses: `{ error: { code, message } }`. */
export function apiError(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

export function apiOk(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

const MAX_BODY_BYTES = 256 * 1024;

/**
 * The parsed JSON body; `undefined` when it isn't JSON, `null` when it is larger than 256 KB. The
 * size is counted while reading, so a body without (or with a false) Content-Length can't get past it.
 */
export async function readJsonBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return null;
  if (!request.body) return undefined;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return undefined;
  }
}

/** Parse a JSON request body with a schema; null when it isn't JSON, is too large or doesn't match. */
export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T> | null> {
  const parsed = schema.safeParse(await readJsonBody(request));
  return parsed.success ? parsed.data : null;
}

/** For routes that only take POST. */
export function methodNotAllowed() {
  return apiError(405, "method_not_allowed", "Use POST.");
}

/** For routes that only take GET. */
export function getOnly() {
  return apiError(405, "method_not_allowed", "Use GET.");
}
