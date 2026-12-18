import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { data, Form } from "react-router";
import { z } from "zod";
import { httpUrl } from "~/lib/validation";
import type { Route } from "./+types/link-edit";
import { MethodFields } from "~/components/methods/MethodFields";
import { Check, DangerZone, Field, FormError, FormFooter, FormSection, PageHeader, Panel, Select, smallBtn, TextArea } from "~/components/admin/ui";
import { CopyButton } from "~/components/ui/CopyButton";
import { redirectToast, requireStaff, takaToMinor } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { methodFields, readFieldRows } from "~/lib/methods.server";
import { getDictionary, localizePath } from "~/lib/i18n";
import { linkUrl, newSlug, SLUG } from "~/lib/links.server";
import { metaT, pageMeta } from "~/lib/meta";
import { MAX_PAYMENT_MINOR } from "~/lib/payments.server";
import { requireLocale } from "~/lib/route.server";
import { toLocalInput, zonedTime } from "~/lib/timezone";
import { viewerTimeZone } from "~/lib/timezone.server";
import { useT } from "~/lib/use-app";


export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  if (params.id === "new") return { locale, link: null, url: null, payments: 0, fields: [] };
  const link = await db.paymentLink.findUnique({ where: { id: params.id } });
  if (!link) throw data("Not Found", { status: 404 });
  return {
    locale,
    // datetime-local values are in the viewer's timezone, like every time they see.
    link: { ...link, expiresAt: link.expiresAt ? toLocalInput(link.expiresAt, await viewerTimeZone(request)) : "" },
    url: linkUrl(link.slug, request),
    payments: await db.payment.count({ where: { linkId: link.id } }),
    fields: methodFields(link),
  };
}

const minor = z.number().int().min(100).max(MAX_PAYMENT_MINOR).nullable();
const schema = z.object({
  title: z.string().trim().min(2).max(100),
  description: z.string().trim().max(1000),
  slug: z.string().trim().toLowerCase(),
  mode: z.enum(["fixed", "open"]),
  amountMinor: minor,
  minAmountMinor: minor,
  maxAmountMinor: minor,
  askName: z.literal("on").optional(),
  askPhone: z.literal("on").optional(),
  askEmail: z.literal("on").optional(),
  singleUse: z.literal("on").optional(),
  isActive: z.literal("on").optional(),
  expiresAt: z.string().trim().max(20),
  successUrl: z.union([z.literal(""), httpUrl().max(500)]).transform((v) => v || null),
});

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const l = t.admin.links;
  const user = await requireStaff(request);
  const id = params.id === "new" ? null : params.id;
  const form = await request.formData();
  const list = localizePath("/admin/links", locale);

  if (id && form.get("intent") === "delete") {
    if (await db.payment.count({ where: { linkId: id } })) return data({ error: l.inUse }, { status: 400 });
    await db.paymentLink.delete({ where: { id } });
    return redirectToast(request, list, t.admin.deleted);
  }

  // Only the chosen mode's amounts are read: a leftover in the other mode's hidden fields doesn't count.
  const fixed = form.get("mode") === "fixed";
  const parsed = schema.safeParse({
    ...Object.fromEntries(form),
    amountMinor: fixed ? takaToMinor(form.get("amount")) : null,
    minAmountMinor: fixed ? null : takaToMinor(form.get("minAmount")),
    maxAmountMinor: fixed ? null : takaToMinor(form.get("maxAmount")),
  });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    return data({ error: field.endsWith("Minor") ? l.badAmount : field === "successUrl" ? t.errors.url : t.errors.invalid }, { status: 400 });
  }
  const v = parsed.data;
  // Links ask questions only; files belong to bank/QR proof.
  const fields = readFieldRows(form);
  if (!fields || fields.some((f) => f.type === "file")) return data({ error: t.admin.methods.badFields }, { status: 400 });
  if (v.mode === "fixed" && v.amountMinor == null) return data({ error: l.needAmount }, { status: 400 });
  if (v.mode === "open" && v.minAmountMinor != null && v.maxAmountMinor != null && v.minAmountMinor > v.maxAmountMinor) return data({ error: t.admin.wallets.minOverMax }, { status: 400 });
  const slug = v.slug || (id ? "" : newSlug());
  if (slug && !SLUG.test(slug)) return data({ error: l.badSlug }, { status: 400 });
  if (slug && (await db.paymentLink.findFirst({ where: { slug, ...(id ? { id: { not: id } } : {}) } }))) return data({ error: l.slugTaken }, { status: 400 });
  const expiresAt = v.expiresAt ? zonedTime(v.expiresAt, await viewerTimeZone(request)) : null;
  if (expiresAt && Number.isNaN(expiresAt.getTime())) return data({ error: t.errors.invalid }, { status: 400 });
  // An end already past would make the link dead the moment it's saved (an unchanged old end may stay).
  const before = id ? await db.paymentLink.findUnique({ where: { id }, select: { expiresAt: true } }) : null;
  if (expiresAt && expiresAt <= new Date() && expiresAt.getTime() !== before?.expiresAt?.getTime()) return data({ error: l.pastEnd }, { status: 400 });

  const values = {
    title: v.title,
    description: v.description,
    ...(slug ? { slug } : {}),
    amountMinor: v.mode === "fixed" ? v.amountMinor : null,
    minAmountMinor: v.mode === "open" ? v.minAmountMinor : null,
    maxAmountMinor: v.mode === "open" ? v.maxAmountMinor : null,
    askName: Boolean(v.askName),
    askPhone: Boolean(v.askPhone),
    askEmail: Boolean(v.askEmail),
    singleUse: Boolean(v.singleUse),
    isActive: Boolean(v.isActive),
    expiresAt,
    successUrl: v.successUrl,
    fields,
  };
  if (id) await db.paymentLink.update({ where: { id }, data: values });
  else await db.paymentLink.create({ data: { ...values, slug, createdById: user.id } });
  return redirectToast(request, list, id ? t.admin.saved : l.created);
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) => pageMeta(matches, loaderData?.link?.title ?? metaT(matches).admin.links.new);

const taka = (m: number | null | undefined) => (m == null ? "" : String(m / 100));

export default function LinkEdit({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const l = t.admin.links;
  const x = loaderData.link;
  const [mode, setMode] = useState<"fixed" | "open">(x && x.amountMinor == null ? "open" : "fixed");
  return (
    <div>
      <PageHeader title={x ? x.title : l.new} description={l.editHint} back={{ to: "/admin/links", label: t.admin.nav.links }} />
      {loaderData.url ? (
        <Panel className="mb-lg">
          <div className="flex flex-col gap-xs sm:flex-row sm:items-center">
            <code className="min-w-0 flex-1 break-all rounded-md bg-surface-soft px-sm py-xs text-code text-ink">{loaderData.url}</code>
            <div className="flex gap-xs">
              <CopyButton value={loaderData.url} />
              <a href={loaderData.url} target="_blank" rel="noreferrer" className={smallBtn}>
                <ExternalLink className="size-3.5" /> {t.admin.payments.open}
              </a>
            </div>
          </div>
        </Panel>
      ) : null}
      <FormError message={actionData?.error} />
      <Form method="post">
        <Panel>
          <FormSection title={t.admin.crud.sections.basic} description={l.basicHint}>
            <Field label={l.title} name="title" defaultValue={x?.title} required maxLength={100} placeholder={l.titlePlaceholder} className="sm:col-span-2" />
            <TextArea label={l.description} name="description" defaultValue={x?.description} rows={3} maxLength={1000} className="sm:col-span-2" />
            <Field label={l.slug} name="slug" defaultValue={x?.slug} placeholder={x ? undefined : l.slugAuto} pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]" className="sm:col-span-2" />
          </FormSection>
          <FormSection title={l.amount} description={l.amountHint}>
            <Select label={l.amountMode} name="mode" value={mode} onChange={(e) => setMode(e.currentTarget.value as "fixed" | "open")}>
              <option value="fixed">{l.fixed}</option>
              <option value="open">{l.payerChooses}</option>
            </Select>
            {/* Both modes stay in the form, so switching back keeps what was typed; the action keeps only the chosen one.
                A hidden field's rules are off, so a leftover value there can't block saving. */}
            <div hidden={mode !== "fixed"}>
              <Field label={l.amountTaka} name="amount" type="number" min={mode === "fixed" ? 1 : undefined} step="0.01" defaultValue={taka(x?.amountMinor)} required={mode === "fixed"} />
            </div>
            <div hidden={mode !== "open"} className="grid gap-md *:min-w-0 sm:col-span-2 sm:grid-cols-2">
              <Field label={t.admin.wallets.minAmount} name="minAmount" type="number" min={mode === "open" ? 1 : undefined} step="0.01" defaultValue={taka(x?.minAmountMinor)} />
              <Field label={t.admin.wallets.maxAmount} name="maxAmount" type="number" min={mode === "open" ? 1 : undefined} step="0.01" defaultValue={taka(x?.maxAmountMinor)} />
            </div>
          </FormSection>
          <FormSection title={l.ask} description={l.askHint} className="sm:grid-cols-3">
            <Check label={t.auth.name} name="askName" defaultChecked={x?.askName ?? true} />
            <Check label={t.auth.phone} name="askPhone" defaultChecked={x?.askPhone ?? true} />
            <Check label={t.auth.email} name="askEmail" defaultChecked={x?.askEmail ?? false} />
          </FormSection>
          <FormSection title={l.questions} description={l.questionsHint}>
            <MethodFields initial={loaderData.fields} types={["text", "textarea", "select"]} />
          </FormSection>
          <FormSection title={l.rules} description={l.rulesHint}>
            <Field label={l.expiresAt} name="expiresAt" type="datetime-local" defaultValue={x?.expiresAt} />
            <Field label={l.successUrl} name="successUrl" type="url" defaultValue={x?.successUrl ?? ""} placeholder="https://" />
            <Check label={l.singleUse} name="singleUse" defaultChecked={x?.singleUse ?? false} />
            <Check label={l.active} name="isActive" defaultChecked={x?.isActive ?? true} />
          </FormSection>
        </Panel>
        <FormFooter cancelTo="/admin/links" />
      </Form>
      {x ? <DangerZone disabledReason={loaderData.payments ? l.inUse : undefined} /> : null}
    </div>
  );
}
