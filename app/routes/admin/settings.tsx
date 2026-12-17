import { data, Form } from "react-router";
import type { Route } from "./+types/settings";
import { MediaUrlField } from "~/components/admin/MediaUrlField";
import { Check, Field, FormError, FormFooter, FormSection, PageHeader, Panel, Select, smallBtn, smallPrimary } from "~/components/admin/ui";
import { PhoneField } from "~/components/ui/PhoneField";
import { okToast, requireAdmin } from "~/lib/admin.server";
import { DEFAULT_BRAND_NAME, interpolate } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { saveSettings } from "~/lib/setting-store.server";
import { readableBrandColor } from "~/lib/color";
import { ALERT_EVENTS } from "~/lib/alerts";
import { timeZoneOptions } from "~/lib/timezone";
import { AlertError, getNotifySettings, notifySchema, sendToChannel } from "~/lib/notify.server";
import { brandDictionary, brandingSchema, getBrandingSettings } from "~/lib/branding.server";
import { DEFAULT_BRAND_COLOR } from "~/lib/branding";
import { generalSettingsSchema, getExtraSenders, getGeneralSettings, splitSenders } from "~/lib/settings.server";
import { PROVIDER_SENDERS } from "~/lib/sms-parser";
import { PROVIDER_NAMES, PROVIDERS } from "~/lib/wallets";
import { useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  const notify = await getNotifySettings();
  return {
    locale,
    // Built on the server so the list (and its offsets) matches between server and browser.
    timeZones: timeZoneOptions(),
    general: await getGeneralSettings(),
    branding: await getBrandingSettings(),
    senders: await getExtraSenders(),
    // The bot token is a secret: only say whether one is saved.
    notify: { hasTelegramToken: Boolean(notify.telegramToken), telegramChatId: notify.telegramChatId, discordUrl: notify.discordUrl, slackUrl: notify.slackUrl, events: notify.events },
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const t = await brandDictionary(requireLocale(params));
  await requireAdmin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "notify" || intent.startsWith("test-")) {
    const saved = await getNotifySettings();
    const parsed = notifySchema.safeParse({
      // An empty token field keeps the saved one.
      telegramToken: String(form.get("telegramToken") ?? "").trim() || saved.telegramToken,
      telegramChatId: String(form.get("telegramChatId") ?? ""),
      discordUrl: String(form.get("discordUrl") ?? ""),
      slackUrl: String(form.get("slackUrl") ?? ""),
      events: form.getAll("events").map(String),
    });
    if (!parsed.success) return data({ error: t.admin.settings.alertsInvalid }, { status: 400 });
    await saveSettings({ notify: parsed.data });
    if (intent === "notify") return okToast(request, t.admin.saved, { error: null as string | null });
    const channel = intent.slice(5) as "telegram" | "discord" | "slack";
    const ready = channel === "telegram" ? Boolean(parsed.data.telegramToken && parsed.data.telegramChatId) : Boolean(channel === "discord" ? parsed.data.discordUrl : parsed.data.slackUrl);
    if (!ready) return data({ error: t.admin.settings.alertsNotSet }, { status: 400 });
    try {
      await sendToChannel(parsed.data, channel, t.alerts.test);
      return okToast(request, t.admin.settings.alertsTestSent, { error: null as string | null });
    } catch (error) {
      if (!(error instanceof AlertError)) throw error;
      return data({ error: t.admin.settings.alertsTestFailed[error.reason] }, { status: 400 });
    }
  }
  const parsed = generalSettingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    const error =
      field === "phone" ? t.errors.phone : field === "email" ? t.errors.email : field === "website" ? t.errors.url : field === "paymentExpiryMinutes" ? t.admin.payments.badExpiry : field === "invoicePrefix" ? t.admin.settings.badPrefix : field === "timeZone" ? t.admin.settings.badTimeZone : t.errors.invalid;
    return data({ error }, { status: 400 });
  }
  const branding = brandingSchema.safeParse({
    name: form.get("brandName"),
    nameBn: form.get("brandNameBn"),
    iconUrl: form.get("brandIconUrl"),
    logoUrl: form.get("brandLogoUrl"),
    logoDarkUrl: form.get("brandLogoDarkUrl"),
    color: String(form.get("brandColorOn") ?? "") === "on" ? form.get("brandColor") : "",
  });
  if (!branding.success) return data({ error: t.errors.invalid }, { status: 400 });
  // White text on buttons and the colour as link text must both stay readable.
  if (branding.data.color && !readableBrandColor(branding.data.color)) return data({ error: t.admin.settings.brandColorLowContrast }, { status: 400 });
  // Once anything is branded, nothing of Lenden's may show, its name included.
  const b = branding.data;
  if ((b.iconUrl || b.logoUrl || b.logoDarkUrl || b.color) && !b.name && !b.nameBn) return data({ error: t.admin.settings.brandNameRequired }, { status: 400 });
  // Extra SMS sender ids per provider, tidied to a comma-separated list.
  const senders = Object.fromEntries(PROVIDERS.map((provider) => [provider, splitSenders(String(form.get(`sender_${provider}`) ?? "")).join(", ")]));
  await saveSettings({ general: parsed.data, branding: branding.data, senders });
  return okToast(request, t.admin.saved, { error: null as string | null });
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.nav.settings);

export default function AdminSettings({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const st = t.admin.settings;
  const g = loaderData.general;
  const b = loaderData.branding;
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
          <FormSection title={st.branding} description={st.brandingHint}>
            <Field label={st.brandName} name="brandName" defaultValue={b.name} maxLength={40} placeholder={DEFAULT_BRAND_NAME.en} hint={st.brandNameHint} />
            <Field label={st.brandNameBn} name="brandNameBn" defaultValue={b.nameBn} maxLength={40} placeholder={DEFAULT_BRAND_NAME.bn} />
            <MediaUrlField label={st.brandIcon} name="brandIconUrl" defaultValue={b.iconUrl} hint={st.brandIconHint} className="sm:col-span-2" />
            <MediaUrlField label={st.brandLogo} name="brandLogoUrl" defaultValue={b.logoUrl} hint={st.brandLogoHint} className="sm:col-span-2" />
            <MediaUrlField label={st.brandLogoDark} name="brandLogoDarkUrl" defaultValue={b.logoDarkUrl} hint={st.brandLogoDarkHint} className="sm:col-span-2" />
            <div className="flex flex-col gap-xxs sm:col-span-2">
              <Check label={st.brandColorOn} name="brandColorOn" defaultChecked={Boolean(b.color)} hint={st.brandColorHint} />
              <input type="color" name="brandColor" defaultValue={b.color || DEFAULT_BRAND_COLOR} aria-label={st.brandColor} className="h-10 w-20 cursor-pointer rounded-md border border-hairline bg-canvas p-1" />
            </div>
          </FormSection>
          <FormSection title={st.contact} description={st.contactHint}>
            <Field label={st.email} name="email" type="email" defaultValue={g.email} />
            <PhoneField label={st.phone} name="phone" defaultValue={g.phone} size="sm" />
            <Field label={st.website} name="website" type="url" defaultValue={g.website} placeholder="https://" className="sm:col-span-2" />
            <Select label={st.ownerLocale} name="ownerLocale" defaultValue={g.ownerLocale} hint={st.ownerLocaleHint}>
              <option value="bn">বাংলা</option>
              <option value="en">English</option>
            </Select>
          </FormSection>
          <FormSection title={st.timeZone} description={st.timeZoneHint}>
            <Select label={st.timeZone} name="timeZone" defaultValue={g.timeZone}>
              {loaderData.timeZones.map((z) => (
                <option key={z.value} value={z.value}>
                  {z.label}
                </option>
              ))}
            </Select>
          </FormSection>
          <FormSection title={st.payments} description={st.paymentsHint}>
            <Field label={st.expiry} name="paymentExpiryMinutes" type="number" min={5} max={10080} defaultValue={g.paymentExpiryMinutes} />
            <div className="sm:col-span-2">
              {/* The hidden "off" is sent when the box is unticked; a ticked box comes later and wins. */}
              <input type="hidden" name="dailySummary" value="off" />
              <Check label={st.dailySummary} name="dailySummary" value="on" defaultChecked={g.dailySummary !== "off"} />
              <p className="mt-xxs text-caption text-muted">{st.dailySummaryHint}</p>
            </div>
            <div className="sm:col-span-2">
              <input type="hidden" name="invoiceReminders" value="off" />
              <Check label={st.invoiceReminders} name="invoiceReminders" value="on" defaultChecked={g.invoiceReminders !== "off"} hint={st.invoiceRemindersHint} />
            </div>
            <Field label={st.reminderDaysBefore} name="reminderDaysBefore" type="number" min={0} max={30} defaultValue={g.reminderDaysBefore} />
            <Field label={st.reminderEveryDays} name="reminderEveryDays" type="number" min={1} max={30} defaultValue={g.reminderEveryDays} />
            <Field label={st.reminderMax} name="reminderMax" type="number" min={0} max={10} defaultValue={g.reminderMax} />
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

      <Form method="post" className="mt-lg">
        <Panel>
          <FormSection title={st.alerts} description={st.alertsHint}>
            <Field
              label={st.telegramToken}
              name="telegramToken"
              type="password"
              autoComplete="off"
              placeholder={loaderData.notify.hasTelegramToken ? st.telegramTokenSaved : "123456789:AA…"}
              hint={st.telegramTokenHint}
            />
            <Field label={st.telegramChatId} name="telegramChatId" defaultValue={loaderData.notify.telegramChatId} placeholder="-1001234567890" hint={st.telegramChatIdHint} />
            <Field label={st.discordUrl} name="discordUrl" type="url" defaultValue={loaderData.notify.discordUrl} placeholder="https://discord.com/api/webhooks/…" />
            <Field label={st.slackUrl} name="slackUrl" type="url" defaultValue={loaderData.notify.slackUrl} placeholder="https://hooks.slack.com/services/…" />
            <fieldset className="flex flex-col gap-xs sm:col-span-2">
              <legend className="mb-xs text-caption text-body-strong">{st.alertEvents}</legend>
              {ALERT_EVENTS.map((event) => (
                <Check key={event} label={st.alertEventNames[event]} name="events" value={event} defaultChecked={loaderData.notify.events.includes(event)} />
              ))}
            </fieldset>
            <div className="flex flex-wrap gap-xs sm:col-span-2">
              <button type="submit" name="intent" value="notify" className={smallPrimary}>
                {t.admin.save}
              </button>
              {(["telegram", "discord", "slack"] as const).map((channel) => (
                <button key={channel} type="submit" name="intent" value={`test-${channel}`} className={smallBtn}>
                  {interpolate(st.alertsTest, { channel: st.channels[channel] })}
                </button>
              ))}
            </div>
          </FormSection>
        </Panel>
      </Form>
    </div>
  );
}
