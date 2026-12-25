import { useState } from "react";
import { data, Form } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/wallet-edit";
import { MediaUrlField } from "~/components/admin/MediaUrlField";
import { Check, DangerZone, Field, FormError, FormFooter, FormSection, PageHeader, Panel, Select } from "~/components/admin/ui";
import { RichTextField } from "~/components/form/RichTextEditor";
import { PhoneField } from "~/components/ui/PhoneField";
import { percentToBasisPoints, redirectToast, requireAdmin, takaToMinor } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { sanitizeRichText } from "~/lib/html.server";
import { balanceUpdated } from "~/lib/sms.server";
import { getDictionary, interpolate, localizePath } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { formatNumber } from "~/lib/format";
import { useLocale, useT } from "~/lib/use-app";
import { bdPhone, httpUrl } from "~/lib/validation";
import { PROVIDER_NAMES, PROVIDERS, WALLET_TYPES } from "~/lib/wallets";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  const devices = await db.device.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  if (params.id === "new") return { locale, wallet: null, devices, smsCount: 0, paymentCount: 0, heldCount: 0 };
  const wallet = await db.wallet.findUnique({ where: { id: params.id } });
  if (!wallet) throw data("Not Found", { status: 404 });
  const [smsCount, paymentCount, heldCount] = await Promise.all([
    db.walletSms.count({ where: { walletId: wallet.id } }),
    db.payment.count({ where: { walletId: wallet.id } }),
    db.walletSms.count({ where: { walletId: wallet.id, needsReview: true, status: "PARSED" } }),
  ]);
  return { locale, wallet, devices, smsCount, paymentCount, heldCount };
}

const optionalMinor = z.number().int().min(0).nullable();
/** A limit of ৳0 would hide the wallet for good: empty means no limit. */
const optionalLimit = z.number().int().min(1).nullable();
const schema = z.object({
  provider: z.enum(PROVIDERS),
  type: z.enum(["PERSONAL", "AGENT", "MERCHANT"]),
  number: bdPhone,
  label: z.string().trim().min(2).max(60),
  logoUrl: z.union([z.literal(""), httpUrl()]).transform((v) => v || null),
  qrUrl: z.union([z.literal(""), httpUrl()]).transform((v) => v || null),
  instructionsBn: z.string().max(20000),
  instructionsEn: z.string().max(20000),
  deviceId: z.string().transform((v) => v || null),
  isActive: z.literal("on").optional(),
  sortOrder: z.coerce.number().int().min(0).max(999),
  minAmountMinor: optionalMinor,
  maxAmountMinor: optionalLimit,
  feeFixedMinor: z.number().int().min(0).max(1_000_000),
  feeBasisPoints: z.number().int().min(0).max(2000),
  dailyLimitMinor: optionalLimit,
  balanceCheck: z.literal("on").optional(),
  balanceMinor: optionalMinor,
  smartVerify: z.literal("on").optional(),
  smartMaxOpen: z.coerce.number().int().min(1).max(20),
  smartMaxMinor: optionalMinor,
  exactAmount: z.literal("on").optional(),
  matchByPayer: z.literal("on").optional(),
});

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  await requireAdmin(request);
  const id = params.id === "new" ? null : params.id;
  const list = localizePath("/admin/wallets", locale);
  const form = await request.formData();

  if (form.get("intent") === "delete" && id) {
    // Payments keep pointing at the wallet that took the money: turn it off instead.
    if (await db.payment.count({ where: { walletId: id } })) return data({ error: t.admin.wallets.inUse }, { status: 400 });
    await db.wallet.delete({ where: { id } });
    return redirectToast(request, list, t.admin.deleted);
  }

  // Each check's own numbers are read only while it is on (smart limits are stored as the defaults
  // otherwise), so a leftover in a hidden field can't block saving.
  const smartOn = form.get("smartVerify") === "on";
  const parsed = schema.safeParse({
    ...Object.fromEntries(form),
    smartMaxOpen: smartOn ? form.get("smartMaxOpen") : 3,
    minAmountMinor: takaToMinor(form.get("minAmount")),
    maxAmountMinor: takaToMinor(form.get("maxAmount")),
    feeFixedMinor: takaToMinor(form.get("feeFixed")) ?? 0,
    feeBasisPoints: percentToBasisPoints(form.get("feePercent")),
    dailyLimitMinor: takaToMinor(form.get("dailyLimit")),
    balanceMinor: form.get("balanceCheck") === "on" ? takaToMinor(form.get("balance")) : null,
    smartMaxMinor: smartOn ? takaToMinor(form.get("smartMax")) : null,
  });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    const error = field === "number" ? t.errors.phone : field.endsWith("Minor") || field === "feeBasisPoints" ? t.admin.wallets.badAmount : t.errors.invalid;
    return data({ error }, { status: 400 });
  }
  const { isActive, balanceCheck, smartVerify, exactAmount, matchByPayer, ...v } = parsed.data;
  if (v.minAmountMinor != null && v.maxAmountMinor != null && v.minAmountMinor > v.maxAmountMinor) return data({ error: t.admin.wallets.minOverMax }, { status: 400 });
  // A day's limit below the smallest payment would never let one through.
  if (v.minAmountMinor != null && v.dailyLimitMinor != null && v.dailyLimitMinor < v.minAmountMinor) return data({ error: t.admin.wallets.dailyUnderMin }, { status: 400 });
  // The check needs a starting point: the balance the wallet app shows right now.
  if (balanceCheck && v.balanceMinor == null) return data({ error: t.admin.wallets.balanceRequired }, { status: 400 });
  if (v.deviceId && !(await db.device.findUnique({ where: { id: v.deviceId } }))) return data({ error: t.errors.invalid }, { status: 400 });
  if (await db.wallet.findFirst({ where: { provider: v.provider, number: v.number, ...(id ? { id: { not: id } } : {}) } })) {
    return data({ error: t.admin.wallets.numberTaken }, { status: 400 });
  }
  const values = {
    ...v,
    // The balance only moves while the check is on: a stale one would hold every SMS when it's turned on again.
    balanceMinor: balanceCheck ? v.balanceMinor : null,
    instructionsBn: sanitizeRichText(v.instructionsBn),
    instructionsEn: sanitizeRichText(v.instructionsEn),
    isActive: Boolean(isActive),
    balanceCheck: Boolean(balanceCheck),
    smartVerify: Boolean(smartVerify),
    exactAmount: Boolean(exactAmount),
    matchByPayer: Boolean(matchByPayer),
  };
  if (id) {
    // A balance left as the page showed it isn't saved: SMS may have moved the real one on since.
    const typedBalance = balanceCheck && form.get("balance") !== form.get("balanceShown");
    await db.wallet.update({ where: { id }, data: { ...values, balanceMinor: balanceCheck && !typedBalance ? undefined : values.balanceMinor } });
    // A new balance (e.g. after a cash-out) may let held SMS through.
    if (typedBalance) await balanceUpdated(id);
  } else await db.wallet.create({ data: values });
  return redirectToast(request, list, id ? t.admin.saved : t.admin.crud.created);
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) =>
  pageMeta(matches, loaderData?.wallet?.label ?? metaT(matches).admin.wallets.new);

const taka = (minor: number | null | undefined) => (minor == null ? "" : String(minor / 100));

export default function WalletEdit({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const w = t.admin.wallets;
  const x = loaderData.wallet;
  // Each option's own settings show (and count) only while it is on.
  const [balanceCheck, setBalanceCheck] = useState(x?.balanceCheck ?? false);
  const [smartVerify, setSmartVerify] = useState(x?.smartVerify ?? false);
  return (
    <div>
      <PageHeader title={x ? x.label : w.new} description={w.editHint} back={{ to: "/admin/wallets", label: t.admin.nav.wallets }} />
      <FormError message={actionData?.error} />
      <Form method="post">
        <Panel>
          <FormSection title={t.admin.crud.sections.basic} description={w.basicHint}>
            <Select label={w.provider} name="provider" defaultValue={x?.provider ?? "BKASH"}>
              {PROVIDERS.map((p) => (
                <option key={p} value={p}>
                  {PROVIDER_NAMES[p]}
                </option>
              ))}
            </Select>
            <Select label={w.type} name="type" defaultValue={x?.type ?? "PERSONAL"} hint={w.typeHint}>
              {WALLET_TYPES.map((type) => (
                <option key={type} value={type}>
                  {w.types[type]}
                </option>
              ))}
            </Select>
            <PhoneField label={w.number} name="number" defaultValue={x?.number} required size="sm" />
            <Field label={w.label} name="label" defaultValue={x?.label} placeholder={w.labelPlaceholder} required maxLength={60} />
            <MediaUrlField label={w.logo} name="logoUrl" defaultValue={x?.logoUrl} hint={w.logoHint} className="sm:col-span-2" />
            <MediaUrlField label={w.qr} name="qrUrl" defaultValue={x?.qrUrl} hint={w.qrHint} className="sm:col-span-2" />
          </FormSection>
          <FormSection title={w.instructions} description={w.instructionsHint} className="sm:grid-cols-1">
            <RichTextField label={w.instructionsBn} name="instructionsBn" defaultValue={x?.instructionsBn} compact />
            <RichTextField label={w.instructionsEn} name="instructionsEn" defaultValue={x?.instructionsEn} compact />
          </FormSection>
          <FormSection title={w.limits} description={w.limitsHint}>
            <Field label={w.minAmount} name="minAmount" type="number" min={0} step="0.01" defaultValue={taka(x?.minAmountMinor)} />
            <Field label={w.maxAmount} name="maxAmount" type="number" min={0.01} step="0.01" defaultValue={taka(x?.maxAmountMinor)} />
            <Field label={w.feeFixed} name="feeFixed" type="number" min={0} step="0.01" defaultValue={taka(x?.feeFixedMinor || null)} hint={w.feeFixedHint} />
            <Field label={w.feePercent} name="feePercent" type="number" min={0} max={20} step="0.01" defaultValue={x?.feeBasisPoints ? String(x.feeBasisPoints / 100) : ""} hint={w.feePercentHint} />
            <Field label={w.dailyLimit} name="dailyLimit" type="number" min={0.01} step="0.01" defaultValue={taka(x?.dailyLimitMinor)} />
          </FormSection>
          <FormSection title={w.verification} description={w.verificationHint}>
            <div className="sm:col-span-2">
              <Check label={w.matchByPayer} name="matchByPayer" defaultChecked={x?.matchByPayer ?? true} hint={w.matchByPayerHint} />
            </div>
            <div className="sm:col-span-2">
              <Check label={w.balanceCheck} name="balanceCheck" defaultChecked={x?.balanceCheck ?? false} onChange={(e) => setBalanceCheck(e.target.checked)} hint={w.balanceCheckHint} />
            </div>
            <div hidden={!balanceCheck} className="grid gap-md *:min-w-0 sm:col-span-2 sm:grid-cols-2">
              <input type="hidden" name="balanceShown" value={taka(x?.balanceMinor)} />
              <Field
                label={w.balance}
                name="balance"
                type="number"
                min={balanceCheck ? 0 : undefined}
                step="0.01"
                required={balanceCheck}
                defaultValue={taka(x?.balanceMinor)}
                hint={loaderData.heldCount ? interpolate(w.balanceHeld, { n: formatNumber(loaderData.heldCount, locale) }) : w.balanceHint}
              />
            </div>
            <div className="sm:col-span-2">
              <Check label={w.smartVerify} name="smartVerify" defaultChecked={x?.smartVerify ?? false} onChange={(e) => setSmartVerify(e.target.checked)} hint={w.smartVerifyHint} />
            </div>
            <div hidden={!smartVerify} className="grid gap-md *:min-w-0 sm:col-span-2 sm:grid-cols-2">
              <Field
                label={w.smartMaxOpen}
                name="smartMaxOpen"
                type="number"
                min={smartVerify ? 1 : undefined}
                max={smartVerify ? 20 : undefined}
                required={smartVerify}
                defaultValue={x?.smartMaxOpen ?? 3}
                hint={w.smartMaxOpenHint}
              />
              <Field label={w.smartMax} name="smartMax" type="number" min={smartVerify ? 0.01 : undefined} step="0.01" defaultValue={taka(x?.smartMaxMinor)} hint={w.smartMaxHint} />
            </div>
            <div className="sm:col-span-2">
              <Check label={w.exactAmount} name="exactAmount" defaultChecked={x?.exactAmount ?? false} hint={w.exactAmountHint} />
            </div>
          </FormSection>
          <FormSection title={w.deviceSection} description={w.deviceHint}>
            <Select label={w.device} name="deviceId" defaultValue={x?.deviceId ?? ""}>
              <option value="">{w.noDevice}</option>
              {loaderData.devices.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
            <Field label={w.sort} name="sortOrder" type="number" min={0} max={999} defaultValue={x?.sortOrder ?? 0} />
            <div className="sm:col-span-2">
              <Check label={w.active} name="isActive" defaultChecked={x?.isActive ?? true} />
            </div>
          </FormSection>
        </Panel>
        <FormFooter cancelTo="/admin/wallets" />
      </Form>
      {x ? <DangerZone body={loaderData.smsCount ? w.deleteKeepsSms : undefined} disabledReason={loaderData.paymentCount ? w.inUse : undefined} /> : null}
    </div>
  );
}
