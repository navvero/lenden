import type { Payment, Prisma } from "~/generated/prisma/client";

/** Payments waiting for their SMS: the payer gave a TrxID or the number they send from. */
export const waitingWhere: Prisma.PaymentWhereInput = { status: "PENDING", OR: [{ submittedTrxId: { not: null } }, { submittedPayer: { not: null } }] };

export const isWaiting = (p: Pick<Payment, "status" | "submittedTrxId" | "submittedPayer">) => p.status === "PENDING" && Boolean(p.submittedTrxId || p.submittedPayer);
