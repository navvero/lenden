import { z } from "zod";

/** JSON error body every API route uses: `{ error: { code, message } }`. */
export function apiError(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}

export function apiOk(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/** Parse a JSON request body with a schema; null when it isn't JSON or doesn't match. */
export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T> | null> {
  if (Number(request.headers.get("content-length") ?? 0) > 256 * 1024) return null;
  const raw = await request.json().catch(() => undefined);
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** Only POST is served by the device API. */
export function methodNotAllowed() {
  return apiError(405, "method_not_allowed", "Use POST.");
}
