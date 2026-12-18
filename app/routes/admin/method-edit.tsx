import { useState } from "react";
import { data, Form, useFetcher, type ShouldRevalidateFunctionArgs } from "react-router";
import { z } from "zod";
import { httpUrl } from "~/lib/validation";
import type { Route } from "./+types/method-edit";
import { MediaUrlField } from "~/components/admin/MediaUrlField";
import { Check, DangerZone, Field, FormError, FormFooter, FormSection, PageHeader, Panel, Select } from "~/components/admin/ui";
import { RichTextField } from "~/components/form/RichTextEditor";
import { MethodFields } from "~/components/methods/MethodFields";
import { percentToBasisPoints, redirectToast, requireAdmin, takaToMinor } from "~/lib/admin.server";
import { readBanglaQr } from "~/lib/bangla-qr";
import { readQrImage } from "~/lib/bangla-qr.server";
import { db } from "~/lib/db.server";
import { formatPrice } from "~/lib/format";
import { sanitizeRichText } from "~/lib/html.server";
import { getDictionary, interpolate, localizePath } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { defaultFields, methodFields, readFieldRows } from "~/lib/methods.server";
import { requireLocale } from "~/lib/route.server";
import { getSenderMap } from "~/lib/settings.server";
import { parseCreditSms, parseSms, providerFromSender } from "~/lib/sms-parser";
import { useLocale, useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  if (params.id === "new") return { locale, method: null, fields: defaultFields("BANK"), paymentCount: 0, qr: null };
  const method = await db.payMethod.findUnique({ where: { id: params.id } });
  if (!method) throw data("Not Found", { status: 404 });
  // What the saved dynamic QR pays to, so the owner can check it is their account.
  const read = method.qrMode === "DYNAMIC" && method.qrPayload ? readBanglaQr(method.qrPayload) : null;
  return { locale, method, fields: methodFields(method), paymentCount: await db.payment.count({ where: { methodId: method.id } }), qr: read?.ok ? read.qr : null };
}

const text = (max: number) => z.string().trim().max(max);
const optionalMinor = z.number().int().min(0).nullable();
const schema = z.object({
  kind: z.enum(["BANK", "QR"]),
  label: z.string().trim().min(2).max(60),
  logoUrl: z.union([z.literal(""), httpUrl()]).transform((v) => v || null),
  qrUrl: z.union([z.literal(""), httpUrl()]).transform((v) => v || null),
  qrMode: z.enum(["STATIC", "DYNAMIC"]).default("STATIC"),
  smsSender: text(40),
  bankName: text(80),
  accountName: text(80),
  accountNumber: text(40),
  branch: text(80),
  routingNumber: text(20),
  swift: text(20),
  instructionsBn: z.string().max(20000),
  instructionsEn: z.string().max(20000),
  isActive: z.literal("on").optional(),
  sortOrder: z.coerce.number().int().min(0).max(999),
  minAmountMinor: optionalMinor,
  maxAmountMinor: optionalMinor,
  feeFixedMinor: z.number().int().min(0).max(1_000_000),
  feeBasisPoints: z.number().int().min(0).max(2000),
});

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const m = t.admin.methods;
  await requireAdmin(request);
  const id = params.id === "new" ? null : params.id;
  const list = localizePath("/admin/methods", locale);
  const form = await request.formData();

  // "Test with an SMS": what the money-received SMS reader gets from a pasted SMS (nothing saved).
  if (form.get("intent") === "testSms") {
    const body = String(form.get("smsSample") ?? "").slice(0, 1000);
    const provider = providerFromSender(String(form.get("smsSender") ?? ""), await getSenderMap());
    const wallet = provider ? parseSms(provider, body) : null;
    const credit = wallet ?? parseCreditSms(body);
    return { test: credit ? { amountMinor: credit.amountMinor, trxId: credit.trxId } : null };
  }

  if (form.get("intent") === "delete" && id) {
    // Payments keep pointing at the method they were paid with: turn it off instead.
    if (await db.payment.count({ where: { methodId: id } })) return data({ error: m.inUse }, { status: 400 });
    await db.payMethod.delete({ where: { id } });
    return redirectToast(request, list, t.admin.deleted);
  }

  const parsed = schema.safeParse({
    ...Object.fromEntries(form),
    minAmountMinor: takaToMinor(form.get("minAmount")),
    maxAmountMinor: takaToMinor(form.get("maxAmount")),
    feeFixedMinor: takaToMinor(form.get("feeFixed")) ?? 0,
    feeBasisPoints: percentToBasisPoints(form.get("feePercent")),
  });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    return data({ error: field.endsWith("Minor") || field === "feeBasisPoints" ? t.admin.wallets.badAmount : t.errors.invalid }, { status: 400 });
  }
  const { isActive, ...v } = parsed.data;
  if (v.minAmountMinor && v.maxAmountMinor && v.minAmountMinor > v.maxAmountMinor) return data({ error: t.admin.wallets.minOverMax }, { status: 400 });
  if (v.kind === "BANK" && (!v.bankName || !v.accountName || !v.accountNumber)) return data({ error: m.bankRequired }, { status: 400 });
  if (v.kind === "QR" && !v.qrUrl) return data({ error: m.qrRequired }, { status: 400 });
  // Bangla QR has a floor (NPSB's ৳50 today) the owner sets on purpose: no silent default.
  if (v.kind === "QR" && v.minAmountMinor == null) return data({ error: m.minRequired }, { status: 400 });
  // Dynamic Bangla QR: read the QR now (checkout adds each payment's amount to it) and know whose SMS pay it.
  const before = id ? await db.payMethod.findUnique({ where: { id }, select: { qrUrl: true, qrPayload: true } }) : null;
  let qrPayload: string | null = null;
  if (v.kind === "QR" && v.qrMode === "DYNAMIC" && v.qrUrl) {
    if (!v.smsSender) return data({ error: m.smsSenderRequired }, { status: 400 });
    // The same image was read when it was saved: no need to fetch and decode it again.
    if (before?.qrPayload && before.qrUrl === v.qrUrl) qrPayload = before.qrPayload;
    else {
      const read = await readQrImage(v.qrUrl);
      if (!read.ok) return data({ error: interpolate(m.qrNotRead, { reason: m.qrProblems[read.problem] }) }, { status: 400 });
      qrPayload = read.payload;
    }
  }
  const qrMode = v.kind === "QR" ? v.qrMode : "STATIC";
  const fields = readFieldRows(form);
  if (!fields) return data({ error: m.badFields }, { status: 400 });
  const values = {
    ...v,
    qrMode,
    qrPayload,
    smsSender: qrMode === "DYNAMIC" ? v.smsSender : "",
    minAmountMinor: v.minAmountMinor,
    fields,
    instructionsBn: sanitizeRichText(v.instructionsBn),
    instructionsEn: sanitizeRichText(v.instructionsEn),
    isActive: Boolean(isActive),
  };
  if (id) await db.payMethod.update({ where: { id }, data: values });
  else await db.payMethod.create({ data: values });
  return redirectToast(request, list, id ? t.admin.saved : t.admin.crud.created);
}

// "Test with an SMS" saves nothing: don't reload the page's data (and the half-filled form) after it.
export function shouldRevalidate({ formData, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return formData?.get("intent") === "testSms" ? false : defaultShouldRevalidate;
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) => pageMeta(matches, loaderData?.method?.label ?? metaT(matches).admin.methods.new);

const taka = (minor: number | null | undefined) => (minor == null ? "" : String(minor / 100));

/** "Test with an SMS": paste a money-received SMS and see what the reader gets, without saving. */
function SmsTest({ senderName }: { senderName: string }) {
  const t = useT();
  const m = t.admin.methods;
  const locale = useLocale();
  const fetcher = useFetcher<{ test: { amountMinor: number; trxId: string | null } | null }>();
  const [sample, setSample] = useState("");
  const result = fetcher.data;
  return (
    <div className="flex min-w-0 flex-col gap-xxs sm:col-span-2">
      <label htmlFor="sms-sample" className="text-caption text-body-strong">
        {m.smsSample}
      </label>
      <textarea
        id="sms-sample"
        value={sample}
        onChange={(e) => setSample(e.target.value)}
        rows={3}
        maxLength={1000}
        className="rounded-md border border-hairline bg-canvas px-3 py-2 text-body-sm text-ink outline-hidden transition-shadow hover:border-ink/25 focus:border-primary focus:ring-[3px] focus:ring-primary/20"
      />
      <span className="text-caption text-muted">{m.smsSampleHint}</span>
      <div className="mt-xxs flex flex-wrap items-center gap-sm">
        <button
          type="button"
          disabled={!sample.trim() || fetcher.state !== "idle"}
          onClick={() => {
            const sender = (document.querySelector('input[name="smsSender"]') as HTMLInputElement | null)?.value ?? senderName;
            void fetcher.submit({ intent: "testSms", smsSample: sample, smsSender: sender }, { method: "post" });
          }}
          className="inline-flex h-9 items-center rounded-md border border-hairline bg-canvas px-3 text-caption font-semibold text-ink transition-colors hover:border-ink/25 hover:bg-surface-soft disabled:opacity-50"
        >
          {m.smsTest}
        </button>
        {result ? (
          <span role="status" className={result.test ? "text-body-sm font-semibold text-success" : "text-body-sm text-error"}>
            {result.test
              ? result.test.trxId
                ? interpolate(m.smsReadTrx, { amount: formatPrice(result.test.amountMinor, locale), trx: result.test.trxId })
                : interpolate(m.smsRead, { amount: formatPrice(result.test.amountMinor, locale) })
              : m.smsNotRead}
          </span>
        ) : null}
      </div>
    </div>
  );
}

export default function MethodEdit({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const m = t.admin.methods;
  const w = t.admin.wallets;
  const x = loaderData.method;
  // A Bangla QR method must have a minimum: the field turns required when QR is picked.
  const [kind, setKind] = useState<string>(x?.kind ?? "BANK");
  return (
    <div>
      <PageHeader title={x ? x.label : m.new} description={m.editHint} back={{ to: "/admin/methods", label: t.admin.nav.methods }} />
      <FormError message={actionData && "error" in actionData ? actionData.error : undefined} />
      <Form method="post">
        <Panel>
          <FormSection title={t.admin.crud.sections.basic} description={m.basicHint}>
            <Select label={m.kind} name="kind" defaultValue={x?.kind ?? "BANK"} onChange={(e) => setKind(e.target.value)}>
              <option value="BANK">{m.kinds.BANK}</option>
              <option value="QR">{m.kinds.QR}</option>
            </Select>
            <Field label={m.label} name="label" defaultValue={x?.label} placeholder={m.labelPlaceholder} required maxLength={60} />
            <MediaUrlField label={w.logo} name="logoUrl" defaultValue={x?.logoUrl} hint={m.logoHint} className="sm:col-span-2" />
          </FormSection>
          <FormSection title={m.bankSection} description={m.bankHint}>
            <Field label={m.bankName} name="bankName" defaultValue={x?.bankName} maxLength={80} />
            <Field label={m.accountName} name="accountName" defaultValue={x?.accountName} maxLength={80} />
            <Field label={m.accountNumber} name="accountNumber" defaultValue={x?.accountNumber} maxLength={40} />
            <Field label={m.branch} name="branch" defaultValue={x?.branch} maxLength={80} />
            <Field label={m.routingNumber} name="routingNumber" defaultValue={x?.routingNumber} maxLength={20} />
            <Field label={m.swift} name="swift" defaultValue={x?.swift} maxLength={20} />
          </FormSection>
          <FormSection title={m.qrSection} description={m.qrHint}>
            <MediaUrlField label={m.qr} name="qrUrl" defaultValue={x?.qrUrl} className="sm:col-span-2" />
            <Select label={m.qrMode} name="qrMode" defaultValue={x?.qrMode ?? "STATIC"} hint={m.qrModeHint} className="sm:col-span-2">
              <option value="STATIC">{m.qrModes.STATIC}</option>
              <option value="DYNAMIC">{m.qrModes.DYNAMIC}</option>
            </Select>
            {loaderData.qr ? (
              <p className="rounded-md bg-surface-soft px-sm py-xs text-body-sm text-ink sm:col-span-2">
                {interpolate(m.qrReads, { name: loaderData.qr.name, account: loaderData.qr.account ? ` (${loaderData.qr.account})` : "" })}
              </p>
            ) : null}
            <Field label={m.smsSender} name="smsSender" defaultValue={x?.smsSender} maxLength={40} placeholder="bKash" hint={m.smsSenderHint} />
            <SmsTest senderName={x?.smsSender ?? ""} />
          </FormSection>
          <FormSection title={w.instructions} description={m.instructionsHint} className="sm:grid-cols-1">
            <RichTextField label={w.instructionsBn} name="instructionsBn" defaultValue={x?.instructionsBn} compact />
            <RichTextField label={w.instructionsEn} name="instructionsEn" defaultValue={x?.instructionsEn} compact />
          </FormSection>
          <FormSection title={m.fields} description={m.fieldsHint}>
            <MethodFields initial={loaderData.fields} />
          </FormSection>
          <FormSection title={w.limits} description={m.limitsHint}>
            <Field
              label={w.minAmount}
              name="minAmount"
              type="number"
              min={0}
              step="0.01"
              defaultValue={taka(x?.minAmountMinor)}
              required={kind === "QR"}
              hint={kind === "QR" ? m.minQrHint : undefined}
            />
            <Field label={w.maxAmount} name="maxAmount" type="number" min={0} step="0.01" defaultValue={taka(x?.maxAmountMinor)} />
            <Field label={w.feeFixed} name="feeFixed" type="number" min={0} step="0.01" defaultValue={taka(x?.feeFixedMinor || null)} hint={w.feeFixedHint} />
            <Field label={w.feePercent} name="feePercent" type="number" min={0} max={20} step="0.01" defaultValue={x?.feeBasisPoints ? String(x.feeBasisPoints / 100) : ""} hint={w.feePercentHint} />
            <Field label={w.sort} name="sortOrder" type="number" min={0} max={999} defaultValue={x?.sortOrder ?? 0} />
            <div className="self-end pb-xs">
              <Check label={w.active} name="isActive" defaultChecked={x?.isActive ?? true} />
            </div>
          </FormSection>
        </Panel>
        <FormFooter cancelTo="/admin/methods" />
      </Form>
      {x ? <DangerZone disabledReason={loaderData.paymentCount ? m.inUse : undefined} /> : null}
    </div>
  );
}
