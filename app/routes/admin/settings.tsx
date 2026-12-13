import { data, Form } from "react-router";
import type { Route } from "./+types/settings";
import { MediaUrlField } from "~/components/admin/MediaUrlField";
import { Check, Field, FormError, FormFooter, FormSection, PageHeader, Panel } from "~/components/admin/ui";
import { PhoneField } from "~/components/ui/PhoneField";
import { okToast, requireAdmin } from "~/lib/admin.server";
import { getDictionary, interpolate } from "~/lib/i18n";
import { pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { saveSettings } from "~/lib/setting-store.server";
import { generalSettingsSchema, getExtraSenders, getGeneralSettings, splitSenders } from "~/lib/settings.server";
import { PROVIDER_SENDERS } from "~/lib/sms-parser";
import { PROVIDER_NAMES, PROVIDERS } from "~/lib/wallets";
import { useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  return { locale, general: await getGeneralSettings(), senders: await getExtraSenders() };
}

export async function action({ request, params }: Route.ActionArgs) {
  const t = getDictionary(requireLocale(params));
  await requireAdmin(request);
  const form = await request.formData();
  const parsed = generalSettingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    const error =
      field === "phone" ? t.errors.phone : field === "email" ? t.errors.email : field === "website" ? t.errors.url : field === "paymentExpiryMinutes" ? t.admin.payments.badExpiry : field === "invoicePrefix" ? t.admin.settings.badPrefix : t.errors.invalid;
    return data({ error }, { status: 400 });
  }
  // Extra SMS sender ids per provider, tidied to a comma-separated list.
  const senders = Object.fromEntries(PROVIDERS.map((provider) => [provider, splitSenders(String(form.get(`sender_${provider}`) ?? "")).join(", ")]));
  await saveSettings({ general: parsed.data, senders });
  return okToast(request, t.admin.saved, { error: null as string | null });
}

export const meta: Route.MetaFunction = ({ loaderData }) => pageMeta(loaderData?.locale, getDictionary(loaderData?.locale ?? "bn").admin.nav.settings);

export default function AdminSettings({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const st = t.admin.settings;
  const g = loaderData.general;
  return (
    <div>
      <PageHeader title={t.admin.nav.settings} description={st.hint} />
      <FormError message={actionData?.error} />
      <Form method="post">
        <Panel>
          <FormSection title={st.business} description={st.businessHint}>
            <Field label={st.businessName} name="businessName" defaultValue={g.businessName} maxLength={80} className="sm:col-span-2" />
            <MediaUrlField label={st.logo} name="logoUrl" defaultValue={g.logoUrl} hint={st.logoHint} className="sm:col-span-2" />
          </FormSection>
          <FormSection title={st.contact} description={st.contactHint}>
            <Field label={st.email} name="email" type="email" defaultValue={g.email} />
            <PhoneField label={st.phone} name="phone" defaultValue={g.phone} size="sm" />
            <Field label={st.website} name="website" type="url" defaultValue={g.website} placeholder="https://" className="sm:col-span-2" />
          </FormSection>
          <FormSection title={st.payments} description={st.paymentsHint}>
            <Field label={st.expiry} name="paymentExpiryMinutes" type="number" min={5} max={10080} defaultValue={g.paymentExpiryMinutes} />
            <div className="sm:col-span-2">
              {/* The hidden "off" is sent when the box is unticked; a ticked box comes later and wins. */}
              <input type="hidden" name="dailySummary" value="off" />
              <Check label={st.dailySummary} name="dailySummary" value="on" defaultChecked={g.dailySummary !== "off"} />
              <p className="mt-xxs text-caption text-muted">{st.dailySummaryHint}</p>
            </div>
            <Field label={st.invoicePrefix} name="invoicePrefix" defaultValue={g.invoicePrefix} maxLength={12} pattern="[A-Za-z0-9\-/]{1,12}" hint={st.invoicePrefixHint} />
          </FormSection>
          <FormSection title={st.senders} description={st.sendersHint}>
            {PROVIDERS.map((provider) => (
              <Field
                key={provider}
                label={PROVIDER_NAMES[provider]}
                name={`sender_${provider}`}
                defaultValue={loaderData.senders[provider] ?? ""}
                maxLength={300}
                hint={interpolate(st.sendersBuiltIn, { senders: PROVIDER_SENDERS[provider].join(", ") })}
              />
            ))}
          </FormSection>
        </Panel>
        <FormFooter cancelTo="/admin" />
      </Form>
    </div>
  );
}
