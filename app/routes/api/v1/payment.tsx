import type { Route } from "./+types/payment";
import { requireApp } from "~/lib/api-auth.server";
import { apiError, apiOk, methodNotAllowed } from "~/lib/api.server";
import { serializePayment } from "~/lib/apps.server";
import { db } from "~/lib/db.server";
import { expireStalePayments } from "~/lib/payments.server";

/** GET /api/v1/payments/:id — one of this app's payments. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const app = await requireApp(request);
  if (app instanceof Response) return app;
  await expireStalePayments();
  const payment = await db.payment.findFirst({ where: { publicId: params.id, appId: app.id }, include: { wallet: { select: { provider: true, number: true } } } });
  if (!payment) return apiError(404, "not_found", "No such payment for this app.");
  return apiOk({ payment: serializePayment(payment, request) });
}

export const action = methodNotAllowed;
