import { db } from "~/lib/db.server";

/** GET /api/health — for uptime monitors: 200 when the app and database answer, 503 otherwise. */
export async function loader() {
  try {
    await db.$queryRaw`SELECT 1`;
    return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
