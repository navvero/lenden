import type { Route } from "./+types/payment-cancel";
import { requireApp } from "~/lib/api-auth.server";
import { apiError, apiOk, methodNotAllowed } from "~/lib/api.server";
import { serializePayment } from "~/lib/apps.server";
import { db } from "~/lib/db.server";
import { cancelPayment } from "~/lib/payments.server";

/** POST /api/v1/payments/:id/cancel — close a pending payment (e.g. the order was cancelled). */
export async function action({ request, params }: Route.ActionArgs) {
  if (request.method !== "POST") return methodNotAllowed();
  const app = await requireApp(request);
  if (app instanceof Response) return app;
  const payment = await db.payment.findFirst({ where: { publicId: params.id, appId: app.id } });
  if (!payment) return apiError(404, "not_found", "No such payment for this app.");
  if (!(await cancelPayment(payment.id, null))) return apiError(409, "not_pending", "Only pending payments can be cancelled.");
  const fresh = await db.payment.findUniqueOrThrow({ where: { id: payment.id }, include: { wallet: { select: { provider: true, number: true } } } });
  return apiOk({ payment: serializePayment(fresh, request) });
}

export const loader = methodNotAllowed;
