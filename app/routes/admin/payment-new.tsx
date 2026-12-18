import { data, Form } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/payment-new";
import { Field, FormError, FormFooter, FormSection, PageHeader, Panel, Select } from "~/components/admin/ui";
import { PhoneField } from "~/components/ui/PhoneField";
import { redirectToast, requireStaff, takaToMinor } from "~/lib/admin.server";
import { getDictionary, localizePath } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { createPayment, MAX_PAYMENT_MINOR } from "~/lib/payments.server";
import { requireLocale } from "~/lib/route.server";
import { paymentExpiryMinutes } from "~/lib/settings.server";
import { useLocale, useT } from "~/lib/use-app";
import { bdPhone } from "~/lib/validation";

/** A payment request made by hand: the team sends its checkout link to someone. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  return { locale, expiryMinutes: await paymentExpiryMinutes() };
}

const schema = z.object({
  amountMinor: z.number().int().min(100).max(MAX_PAYMENT_MINOR),
  description: z.string().trim().min(2).max(200),
  customerName: z.string().trim().max(80),
  customerPhone: z.union([z.literal(""), bdPhone]),
  customerEmail: z.union([z.literal(""), z.email().max(120)]),
  // The language of the payer's checkout page and emails.
  locale: z.enum(["bn", "en"]),
  expiryMinutes: z.union([z.literal(""), z.coerce.number().int().min(5).max(10080)]),
});

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const user = await requireStaff(request);
  const form = await request.formData();
  const parsed = schema.safeParse({ ...Object.fromEntries(form), amountMinor: takaToMinor(form.get("amount")) });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    const p = t.admin.payments;
    const error =
      field === "amountMinor" ? p.badAmount : field === "customerPhone" ? t.errors.phone : field === "customerEmail" ? t.errors.email : field === "expiryMinutes" ? p.badExpiry : t.errors.invalid;
    return data({ error }, { status: 400 });
  }
  const v = parsed.data;
  const payment = await createPayment({
    amountMinor: v.amountMinor,
    description: v.description,
    customerName: v.customerName,
    customerPhone: v.customerPhone,
    customerEmail: v.customerEmail.toLowerCase(),
    expiryMinutes: v.expiryMinutes === "" ? null : v.expiryMinutes,
    locale: v.locale,
    createdById: user.id,
  });
  return redirectToast(request, localizePath(`/admin/payments/${payment.id}`, locale), t.admin.payments.createdToast);
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.payments.new);

export default function PaymentNew({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const p = t.admin.payments;
  const locale = useLocale();
  return (
    <div>
      <PageHeader title={p.new} description={p.newHint} back={{ to: "/admin/payments", label: t.admin.nav.payments }} />
      <FormError message={actionData?.error} />
      <Form method="post">
        <Panel>
          <FormSection title={p.request} description={p.requestHint}>
            <Field label={p.amountTaka} name="amount" type="number" min={1} step="0.01" required />
            <Field label={p.expiry} name="expiryMinutes" type="number" min={5} max={10080} placeholder={String(loaderData.expiryMinutes)} />
            <Field label={p.for} name="description" required maxLength={200} placeholder={p.forPlaceholder} className="sm:col-span-2" />
          </FormSection>
          <FormSection title={p.customer} description={p.customerHint}>
            <Field label={t.auth.name} name="customerName" maxLength={80} />
            <PhoneField label={t.auth.phone} name="customerPhone" size="sm" />
            <Field label={t.auth.email} name="customerEmail" type="email" maxLength={120} />
            <Select label={t.admin.invoices.language} name="locale" defaultValue={locale}>
              <option value="bn">বাংলা</option>
              <option value="en">English</option>
            </Select>
          </FormSection>
        </Panel>
        <FormFooter cancelTo="/admin/payments" label={p.create} />
      </Form>
    </div>
  );
}
