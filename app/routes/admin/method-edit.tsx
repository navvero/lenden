import { data, Form } from "react-router";
import { z } from "zod";
import { httpUrl } from "~/lib/validation";
import type { Route } from "./+types/method-edit";
import { MediaUrlField } from "~/components/admin/MediaUrlField";
import { Check, DangerZone, Field, FormError, FormFooter, FormSection, PageHeader, Panel, Select } from "~/components/admin/ui";
import { RichTextField } from "~/components/form/RichTextEditor";
import { MethodFields } from "~/components/methods/MethodFields";
import { percentToBasisPoints, redirectToast, requireAdmin, takaToMinor } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { sanitizeRichText } from "~/lib/html.server";
import { getDictionary, localizePath } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { defaultFields, methodFields, readFieldRows } from "~/lib/methods.server";
import { requireLocale } from "~/lib/route.server";
import { useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  if (params.id === "new") return { locale, method: null, fields: defaultFields("BANK"), paymentCount: 0 };
  const method = await db.payMethod.findUnique({ where: { id: params.id } });
  if (!method) throw data("Not Found", { status: 404 });
  return { locale, method, fields: methodFields(method), paymentCount: await db.payment.count({ where: { methodId: method.id } }) };
}

const text = (max: number) => z.string().trim().max(max);
const optionalMinor = z.number().int().min(0).nullable();
const schema = z.object({
  kind: z.enum(["BANK", "QR"]),
  label: z.string().trim().min(2).max(60),
  logoUrl: z.union([z.literal(""), httpUrl()]).transform((v) => v || null),
  qrUrl: z.union([z.literal(""), httpUrl()]).transform((v) => v || null),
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
  const fields = readFieldRows(form);
  if (!fields) return data({ error: m.badFields }, { status: 400 });
  const values = { ...v, fields, instructionsBn: sanitizeRichText(v.instructionsBn), instructionsEn: sanitizeRichText(v.instructionsEn), isActive: Boolean(isActive) };
  if (id) await db.payMethod.update({ where: { id }, data: values });
  else await db.payMethod.create({ data: values });
  return redirectToast(request, list, id ? t.admin.saved : t.admin.crud.created);
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) => pageMeta(matches, loaderData?.method?.label ?? metaT(matches).admin.methods.new);

const taka = (minor: number | null | undefined) => (minor == null ? "" : String(minor / 100));

export default function MethodEdit({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const m = t.admin.methods;
  const w = t.admin.wallets;
  const x = loaderData.method;
  return (
    <div>
      <PageHeader title={x ? x.label : m.new} description={m.editHint} back={{ to: "/admin/methods", label: t.admin.nav.methods }} />
      <FormError message={actionData?.error} />
      <Form method="post">
        <Panel>
          <FormSection title={t.admin.crud.sections.basic} description={m.basicHint}>
            <Select label={m.kind} name="kind" defaultValue={x?.kind ?? "BANK"}>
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
          </FormSection>
          <FormSection title={w.instructions} description={m.instructionsHint} className="sm:grid-cols-1">
            <RichTextField label={w.instructionsBn} name="instructionsBn" defaultValue={x?.instructionsBn} compact />
            <RichTextField label={w.instructionsEn} name="instructionsEn" defaultValue={x?.instructionsEn} compact />
          </FormSection>
          <FormSection title={m.fields} description={m.fieldsHint}>
            <MethodFields initial={loaderData.fields} />
          </FormSection>
          <FormSection title={w.limits} description={m.limitsHint}>
            <Field label={w.minAmount} name="minAmount" type="number" min={0} step="0.01" defaultValue={taka(x?.minAmountMinor)} />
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
