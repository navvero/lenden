import { z } from "zod";
import type { PayMethod, Payment, Prisma } from "~/generated/prisma/client";
import { db } from "./db.server";
import { alertOwner } from "./notify.server";
import { getDictionary, pick, type Locale } from "./i18n";
import { queueEmail, sendProofRejectedEmail, sendProofSubmittedEmail } from "./mail.server";
import { SIGNATURES } from "./media.server";
import { afterPaid, orderSettled, releaseAmount, withFee } from "./payments.server";
import { deleteObject, putObject, StorageError } from "./storage.server";

/**
 * Bank transfer and Bangla QR: methods staff check by hand. The payer sends money to the account
 * or QR code shown at checkout, fills in the method's fields (reference number, proof screenshot…)
 * and the payment waits in REVIEW until staff approve it (→ PAID) or reject it (→ open again,
 * with the reason shown to the payer).
 */

const FIELD_TYPES = ["text", "textarea", "select", "file"] as const;

const fieldSchema = z.object({
  id: z.string().min(1).max(40),
  type: z.enum(FIELD_TYPES),
  labelBn: z.string().trim().min(1).max(80),
  labelEn: z.string().trim().min(1).max(80),
  required: z.boolean(),
  options: z.array(z.string().trim().min(1).max(80)).max(20),
});
export type MethodField = z.infer<typeof fieldSchema>;

/** The method's fields; anything malformed in storage is skipped rather than breaking checkout. */
export function methodFields(method: Pick<PayMethod, "fields">): MethodField[] {
  return Array.isArray(method.fields) ? method.fields.flatMap((f) => (fieldSchema.safeParse(f).success ? [f as MethodField] : [])) : [];
}

/** Fields a new method starts with: a reference number and a proof file. */
export function defaultFields(kind: PayMethod["kind"]): MethodField[] {
  const bn = getDictionary("bn").admin.methods.starterFields;
  const en = getDictionary("en").admin.methods.starterFields;
  const reference = kind === "QR" ? "qrReference" : "bankReference";
  return [
    { id: "reference", type: "text", labelBn: bn[reference], labelEn: en[reference], required: true, options: [] },
    { id: "proof", type: "file", labelBn: bn.proof, labelEn: en.proof, required: kind === "BANK", options: [] },
  ];
}

/** Read the method form's repeated field rows (fieldId, fieldType, fieldLabelBn, fieldLabelEn, fieldRequired, fieldOptions). */
export function readFieldRows(form: FormData): MethodField[] | null {
  const ids = form.getAll("fieldId").map(String);
  const rows = ids.map((id, i) => ({
    id: id || `f${i + 1}`,
    type: String(form.getAll("fieldType")[i] ?? "text"),
    labelBn: String(form.getAll("fieldLabelBn")[i] ?? ""),
    labelEn: String(form.getAll("fieldLabelEn")[i] ?? ""),
    required: form.getAll("fieldRequired")[i] === "yes",
    options: String(form.getAll("fieldOptions")[i] ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  }));
  const parsed = z.array(fieldSchema).max(12).safeParse(rows.filter((r) => r.labelBn || r.labelEn));
  if (!parsed.success) return null;
  // Ids must stay unique: they name the inputs at checkout.
  const seen = new Set<string>();
  return parsed.data.map((f, i) => {
    const id = seen.has(f.id) ? `f${i + 1}` : f.id;
    seen.add(id);
    return { ...f, options: f.type === "select" ? f.options : [] };
  });
}

/** Active methods that take this amount, in checkout order. */
export async function methodsFor(amountMinor: number) {
  const methods = await db.payMethod.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  return methods.filter((m) => (m.minAmountMinor == null || amountMinor >= m.minAmountMinor) && (m.maxAmountMinor == null || amountMinor <= m.maxAmountMinor));
}

/** Proof files: images or PDF, checked by their first bytes rather than the declared type. */
const PROOF_MAX_BYTES = 5 * 1024 * 1024;
const PROOF_TYPES = [...SIGNATURES, { type: "application/pdf", ext: "pdf", test: (b: Buffer) => b.subarray(0, 5).toString() === "%PDF-" }];
export const PROOF_ACCEPT = PROOF_TYPES.map((t) => t.type).join(",");

type ProofProblem = "required" | "file_type" | "file_size" | "storage" | "closed";
type Submitted = { label: string; type: MethodField["type"]; value: string };

/** A proof file that passed the checks, ready to upload. */
type CheckedProof = { bytes: Buffer; ext: string; type: string };

async function checkProof(file: File): Promise<CheckedProof | ProofProblem> {
  if (file.size > PROOF_MAX_BYTES) return "file_size";
  const bytes = Buffer.from(await file.arrayBuffer());
  const kind = PROOF_TYPES.find((t) => t.test(bytes));
  return kind ? { bytes, ext: kind.ext, type: kind.type } : "file_type";
}

/** Remove files uploaded for a submission that didn't go through. */
async function discard(keys: string[]) {
  for (const key of keys) await deleteObject(key).catch((error) => console.error("Proof cleanup failed:", error));
}

/**
 * The payer paid by a bank/QR method and sends what it asks for: the payment moves to REVIEW.
 * Every field is checked before anything is uploaded, and files are removed again when the
 * payment can't take the submission, so failed tries leave nothing in storage.
 */
export async function submitProof(open: Payment, method: PayMethod, form: FormData, locale: Locale): Promise<{ ok: true } | { ok: false; problem: ProofProblem; field?: string }> {
  if (open.status !== "PENDING" || open.expiresAt < new Date()) return { ok: false, problem: "closed" };
  const answers: ({ label: string; type: MethodField["type"]; value: string } | { label: string; type: "file"; proof: CheckedProof })[] = [];
  for (const field of methodFields(method)) {
    const label = pick(field, "label", locale);
    if (field.type === "file") {
      const file = form.get(`field_${field.id}`);
      if (!(file instanceof File) || !file.size) {
        if (field.required) return { ok: false, problem: "required", field: label };
        continue;
      }
      const proof = await checkProof(file);
      if (typeof proof === "string") return { ok: false, problem: proof, field: label };
      answers.push({ label, type: "file", proof });
      continue;
    }
    const value = String(form.get(`field_${field.id}`) ?? "").trim().slice(0, field.type === "textarea" ? 1000 : 200);
    if (field.type === "select" && value && !field.options.includes(value)) return { ok: false, problem: "required", field: label };
    if (!value) {
      if (field.required) return { ok: false, problem: "required", field: label };
      continue;
    }
    answers.push({ label, type: field.type, value });
  }
  const uploadedKeys: string[] = [];
  const submitted: Submitted[] = [];
  for (const answer of answers) {
    if (!("proof" in answer)) {
      submitted.push(answer);
      continue;
    }
    try {
      const { key, url } = await putObject(answer.proof.bytes, `proof.${answer.proof.ext}`, answer.proof.type);
      uploadedKeys.push(key);
      submitted.push({ label: answer.label, type: "file", value: url });
    } catch (error) {
      await discard(uploadedKeys);
      if (error instanceof StorageError) return { ok: false, problem: "storage", field: answer.label };
      throw error;
    }
  }
  const payment = await withFee(open, method);
  const updated = await db.payment.updateMany({
    where: { id: payment.id, status: "PENDING" },
    data: {
      status: "REVIEW",
      methodId: method.id,
      walletId: null,
      // A dynamic QR's amount stays reserved: the payer sending proof may already have sent it, and its SMS still pays.
      ...(method.kind === "QR" && method.qrMode === "DYNAMIC" && payment.methodId === method.id ? {} : releaseAmount(payment)),
      submittedTrxId: null,
      submittedPayer: null,
      submission: { fields: submitted } as Prisma.InputJsonObject,
      submittedAt: new Date(),
      reviewNote: null,
    },
  });
  if (!updated.count) {
    await discard(uploadedKeys);
    return { ok: false, problem: "closed" };
  }
  await db.paymentEvent.create({ data: { paymentId: payment.id, type: "PROOF_SUBMITTED" } });
  queueEmail(() => sendProofSubmittedEmail(payment.id));
  alertOwner("review", payment.id);
  return { ok: true };
}

/** What the payer filled in, as stored. */
export function submissionFields(submission: Prisma.JsonValue | null): Submitted[] {
  const fields = submission && typeof submission === "object" && !Array.isArray(submission) ? (submission as { fields?: unknown }).fields : null;
  return Array.isArray(fields) ? (fields.filter((f) => f && typeof f === "object" && "label" in f && "value" in f) as Submitted[]) : [];
}

/** Staff saw the money: the payment is paid with what actually arrived. */
export async function approveProof(paymentId: string, userId: string, receivedMinor: number, note: string | null) {
  // Not when what it was for was already paid another way: that would charge twice.
  const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { id: true, invoiceId: true, linkId: true, payableMinor: true } });
  if (!payment || (await orderSettled(payment))) return false;
  const updated = await db.payment.updateMany({ where: { id: paymentId, status: "REVIEW" }, data: { ...releaseAmount(payment), status: "PAID", paidAt: new Date(), paidAmountMinor: receivedMinor } });
  if (!updated.count) return false;
  await db.paymentEvent.create({ data: { paymentId, type: "PAID", userId, note } });
  await afterPaid(paymentId);
  return true;
}

/** Staff couldn't find the money: the payment opens again (for an hour at least) and the payer sees why. */
export async function rejectProof(paymentId: string, userId: string, note: string) {
  const payment = await db.payment.findUnique({ where: { id: paymentId }, select: { expiresAt: true } });
  if (!payment) return false;
  const updated = await db.payment.updateMany({
    where: { id: paymentId, status: "REVIEW" },
    data: { status: "PENDING", reviewNote: note, expiresAt: new Date(Math.max(payment.expiresAt.getTime(), Date.now() + 60 * 60 * 1000)) },
  });
  if (!updated.count) return false;
  await db.paymentEvent.create({ data: { paymentId, type: "REJECTED", userId, note } });
  queueEmail(() => sendProofRejectedEmail(paymentId));
  return true;
}
