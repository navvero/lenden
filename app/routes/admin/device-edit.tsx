import { CalendarClock, CircleCheck, QrCode, RefreshCw } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { data, Form, Link, useFetcher, useRevalidator } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/device-edit";
import { Check, DangerZone, Field, FormError, FormFooter, FormSection, PageHeader, Panel, smallBtn, smallPrimary } from "~/components/admin/ui";
import { OnlineDot, ProviderBadge } from "~/components/wallet/ProviderBadge";
import { ConfirmButton } from "~/components/ui/Confirm";
import { redirectToast, requireAdmin } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { createPairCode, pairingUri, revokeDevice } from "~/lib/devices.server";
import { formatDateTime, formatNumber } from "~/lib/format";
import { getDictionary, interpolate, localizePath } from "~/lib/i18n";
import { publicOrigin } from "~/lib/site.server";
import { metaT, pageMeta } from "~/lib/meta";
import { formatPhone } from "~/lib/phone";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { isOnline } from "~/lib/wallets";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  if (params.id === "new") return { locale, device: null, wallets: [] };
  const device = await db.device.findUnique({ where: { id: params.id }, include: { wallets: { orderBy: { sortOrder: "asc" } } } });
  if (!device) throw data("Not Found", { status: 404 });
  return {
    locale,
    device: {
      id: device.id,
      name: device.name,
      isActive: device.isActive,
      paired: Boolean(device.keyHash),
      keyPrefix: device.keyPrefix,
      pairedAt: device.pairedAt?.toISOString() ?? null,
      lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
      online: isOnline(device.lastSeenAt),
      battery: device.battery,
      appVersion: device.appVersion,
    },
    wallets: device.wallets.map((w) => ({ id: w.id, provider: w.provider, label: w.label, number: w.number, logoUrl: w.logoUrl })),
  };
}

const schema = z.object({ name: z.string().trim().min(2).max(60), isActive: z.literal("on").optional() });

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  await requireAdmin(request);
  const id = params.id === "new" ? null : params.id;
  const form = await request.formData();
  const intent = form.get("intent");

  if (id && (intent === "pair" || intent === "long-lived")) {
    // A turned-off device can't pair: the phone would only be told the code is invalid.
    const device = await db.device.findUnique({ where: { id }, select: { isActive: true } });
    if (!device?.isActive) return data({ error: t.admin.devices.pairInactive, pair: null }, { status: 400 });
    const longLived = intent === "long-lived";
    const { code, expiresAt } = await createPairCode(id, { longLived });
    const server = publicOrigin(request);
    return { error: null, pair: { uri: pairingUri(server, code), code, server, expiresAt: expiresAt.toISOString(), longLived } };
  }
  if (id && intent === "revoke") {
    await revokeDevice(id);
    return redirectToast(request, localizePath(`/admin/devices/${id}`, locale), t.admin.devices.revoked);
  }
  if (id && intent === "delete") {
    await db.device.delete({ where: { id } });
    return redirectToast(request, localizePath("/admin/devices", locale), t.admin.deleted);
  }

  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return data({ error: t.errors.invalid, pair: null }, { status: 400 });
  if (id) {
    await db.device.update({ where: { id }, data: { name: parsed.data.name, isActive: Boolean(parsed.data.isActive) } });
    return redirectToast(request, localizePath("/admin/devices", locale), t.admin.saved);
  }
  // New devices open their own page next, where the QR code for pairing is.
  const device = await db.device.create({ data: { name: parsed.data.name, isActive: Boolean(parsed.data.isActive) } });
  return redirectToast(request, localizePath(`/admin/devices/${device.id}`, locale), t.admin.devices.createdPairNow);
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) =>
  pageMeta(matches, loaderData?.device?.name ?? metaT(matches).admin.devices.new);

type Pairing = { uri: string; code: string; server: string; expiresAt: string; longLived: boolean };

/**
 * QR code for the app to scan. While it is open, the page checks every few seconds whether the phone has paired.
 * "Long-lived QR code" makes one that lasts 30 days and pairs more than once.
 */
function PairingPanel({ pairedAt }: { pairedAt: string | null }) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const d = t.admin.devices;
  const fetcher = useFetcher<{ pair: Pairing | null }>();
  const revalidator = useRevalidator();
  const pair = fetcher.data?.pair ?? null;
  const [qr, setQr] = useState<string | null>(null);
  // pairedAt when the code was shown: a new value afterwards means this phone just paired.
  const [before, setBefore] = useState<string | null | undefined>(undefined);
  const pairedNow = Boolean(pair && before !== undefined && pairedAt && pairedAt !== before);

  useEffect(() => {
    if (!pair) return;
    setBefore(pairedAt);
    void QRCode.toDataURL(pair.uri, { margin: 1, width: 240, color: { dark: "#111111", light: "#FFFFFF" } }).then(setQr);
    // Only when a new code arrives, not on every revalidation.
  }, [pair]);

  useEffect(() => {
    if (!pair || pairedNow) return;
    const timer = setInterval(() => {
      if (revalidator.state === "idle") void revalidator.revalidate();
    }, 4000);
    return () => clearInterval(timer);
  }, [pair, pairedNow, revalidator]);

  const expired = pair ? new Date(pair.expiresAt).getTime() < Date.now() : false;

  return (
    <div className="flex flex-col gap-md">
      <fetcher.Form method="post" className="flex flex-wrap gap-sm">
        <button type="submit" name="intent" value="pair" className={smallPrimary} disabled={fetcher.state !== "idle"}>
          {pair ? <RefreshCw className="size-4" /> : <QrCode className="size-4" />} {pair ? d.newCode : d.showCode}
        </button>
        <button type="submit" name="intent" value="long-lived" className={smallBtn} disabled={fetcher.state !== "idle"}>
          <CalendarClock className="size-4" /> {d.longLivedCode}
        </button>
      </fetcher.Form>
      {pairedNow ? (
        <p role="status" className="flex items-center gap-xs rounded-md bg-success-soft p-md text-body-sm text-ink">
          <CircleCheck className="size-5 text-success" /> {d.pairedNow}
        </p>
      ) : pair ? (
        <div className="flex flex-col gap-md sm:flex-row sm:items-start">
          <div className="relative shrink-0 overflow-hidden rounded-xl bg-surface-dark p-sm pb-md shadow-raised">
            {qr ? <img src={qr} alt={d.qrAlt} className="size-60 rounded-lg bg-canvas" /> : <div className="size-60 animate-pulse rounded-lg bg-surface-dark-elevated" />}
            <div className="absolute inset-x-0 bottom-0 h-1.5 bg-stripe" aria-hidden />
          </div>
          <div className="flex min-w-0 flex-col gap-xs text-body-sm">
            <p>{d.scanSteps}</p>
            <p className="text-caption text-muted">{d.manualEntry}</p>
            <p className="text-caption text-muted">{d.server}</p>
            <code className="break-all rounded-md bg-surface-soft px-sm py-xs text-code text-ink">{pair.server}</code>
            <p className="text-caption text-muted">{d.code}</p>
            <code className="break-all rounded-md bg-surface-soft px-sm py-xs text-code text-ink">{pair.code}</code>
            <p className={expired ? "text-caption text-error" : "text-caption text-muted"}>
              {expired ? d.codeExpired : pair.longLived ? interpolate(d.longLivedValid, { date: formatDateTime(pair.expiresAt, locale, timeZone) }) : d.codeValid}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default function DeviceEdit({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const d = t.admin.devices;
  const x = loaderData.device;
  const info: [string, string][] = x
    ? [
        [d.status, x.paired ? (x.online ? d.online : d.offline) : d.notPaired],
        [d.lastSeen, x.lastSeenAt ? formatDateTime(x.lastSeenAt, locale, timeZone) : "—"],
        [d.battery, x.battery != null ? `${formatNumber(x.battery, locale)}%` : "—"],
        [d.appVersion, x.appVersion ?? "—"],
        [d.pairedAt, x.pairedAt ? formatDateTime(x.pairedAt, locale, timeZone) : "—"],
        [d.key, x.keyPrefix ? `${x.keyPrefix}…` : "—"],
      ]
    : [];
  return (
    <div>
      <PageHeader title={x ? x.name : d.new} description={x ? undefined : d.newHint} back={{ to: "/admin/devices", label: t.admin.nav.devices }}>
        {x?.paired ? (
          <div className="mt-xs">
            <OnlineDot online={x.online} label={x.online ? d.online : d.offline} />
          </div>
        ) : null}
      </PageHeader>
      <FormError message={actionData?.error} />
      <Form method="post">
        <Panel>
          <FormSection title={t.admin.crud.sections.basic} description={d.nameHint}>
            <Field label={d.name} name="name" defaultValue={x?.name} placeholder={d.namePlaceholder} required maxLength={60} />
            <div className="flex items-end pb-xs">
              <Check label={d.active} name="isActive" defaultChecked={x?.isActive ?? true} />
            </div>
          </FormSection>
        </Panel>
        <FormFooter cancelTo="/admin/devices" label={x ? undefined : d.createAndPair} />
      </Form>

      {x ? (
        <div className="mt-lg grid gap-lg">
          <Panel title={d.pairing}>
            {x.isActive ? (
              <>
                <p className="mb-md text-body-sm text-muted">{x.paired ? d.pairAgainHint : d.pairHint}</p>
                <PairingPanel pairedAt={x.pairedAt} />
              </>
            ) : (
              <p className="text-body-sm text-muted">{d.pairInactive}</p>
            )}
            {x.paired ? (
              <Form method="post" className="mt-md border-t border-hairline-soft pt-md">
                <input type="hidden" name="intent" value="revoke" />
                <ConfirmButton className={smallBtn} confirm={{ tone: "danger", body: d.revokeConfirm, confirmLabel: d.revoke }}>
                  {d.revoke}
                </ConfirmButton>
              </Form>
            ) : null}
          </Panel>
          <Panel title={d.details}>
            <dl className="grid gap-sm sm:grid-cols-2 lg:grid-cols-3">
              {info.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-caption text-muted">{k}</dt>
                  <dd className="text-body-sm text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          </Panel>
          <Panel title={d.wallets}>
            {loaderData.wallets.length ? (
              <ul className="flex flex-col gap-sm">
                {loaderData.wallets.map((w) => (
                  <li key={w.id}>
                    <Link to={lp(`/admin/wallets/${w.id}`)} className="flex items-center gap-sm hover:underline">
                      <ProviderBadge provider={w.provider} logoUrl={w.logoUrl} size="sm" />
                      <span className="text-body-sm text-ink">{w.label}</span>
                      <span className="text-code text-muted">{formatPhone(w.number, locale)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body-sm text-muted">{d.noWalletsHint}</p>
            )}
          </Panel>
          <DangerZone body={d.deleteBody} />
        </div>
      ) : null}
    </div>
  );
}
