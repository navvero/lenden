import { Eye, EyeOff, KeyRound, RefreshCw, Send } from "lucide-react";
import { useState } from "react";
import { data, Form, Link, useActionData } from "react-router";
import { z } from "zod";
import { httpUrl } from "~/lib/validation";
import type { Route } from "./+types/app-edit";
import { MediaUrlField } from "~/components/admin/MediaUrlField";
import { Check, DangerZone, EmptyRow, Field, FormError, FormFooter, FormSection, PageHeader, Panel, Pill, smallBtn, smallPrimary, Table, TextArea, webhookTone } from "~/components/admin/ui";
import { ConfirmButton } from "~/components/ui/Confirm";
import { CopyButton } from "~/components/ui/CopyButton";
import { okToast, redirectToast, requireAdmin } from "~/lib/admin.server";
import { domainsValid, newWebhookSecret, parseDomains, returnUrlAllowed, revokeApiKey, rotateApiKey } from "~/lib/apps.server";
import { db } from "~/lib/db.server";
import { deliveryProblem } from "~/lib/delivery-error";
import { isPublicUrl } from "~/lib/net.server";
import { formatDateTime, formatNumber } from "~/lib/format";
import { getDictionary, interpolate, localizePath } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { useTimeZone } from "~/lib/timezone-context";
import { useLocale, useLocalePath, useT } from "~/lib/use-app";
import { MAX_ATTEMPTS, redeliver, sendPing } from "~/lib/webhooks.server";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  if (params.id === "new") return { locale, app: null, deliveries: [], maxAttempts: MAX_ATTEMPTS };
  const app = await db.app.findUnique({ where: { id: params.id } });
  if (!app) throw data("Not Found", { status: 404 });
  const deliveries = await db.webhookDelivery.findMany({ where: { appId: app.id }, orderBy: { createdAt: "desc" }, take: 25, include: { payment: { select: { id: true } } } });
  return {
    locale,
    maxAttempts: MAX_ATTEMPTS,
    app: {
      id: app.id,
      name: app.name,
      logoUrl: app.logoUrl,
      keyPrefix: app.keyPrefix,
      webhookUrl: app.webhookUrl,
      webhookSecret: app.webhookSecret,
      successUrl: app.successUrl,
      cancelUrl: app.cancelUrl,
      allowedDomains: app.allowedDomains,
      isActive: app.isActive,
      lastUsedAt: app.lastUsedAt?.toISOString() ?? null,
    },
    deliveries: deliveries.map((d) => ({
      id: d.id,
      event: d.event,
      paymentId: d.payment?.id ?? null,
      status: d.status,
      attempts: d.attempts,
      code: d.lastStatusCode,
      error: d.lastError,
      at: d.createdAt.toISOString(),
      next: d.status === "PENDING" && d.attempts ? d.nextAttemptAt.toISOString() : null,
    })),
  };
}

const optionalUrl = z.union([z.literal(""), httpUrl().max(500)]).transform((v) => v || null);
const schema = z.object({
  name: z.string().trim().min(2).max(60),
  logoUrl: optionalUrl,
  webhookUrl: optionalUrl,
  successUrl: optionalUrl,
  cancelUrl: optionalUrl,
  allowedDomains: z.string().max(1000),
  isActive: z.literal("on").optional(),
});

type ActionResult = { error: string | null; key?: string; ping?: { ok: boolean; code: number | null; error: string | null } };

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const a = t.admin.apps;
  await requireAdmin(request);
  const id = params.id === "new" ? null : params.id;
  const form = await request.formData();
  const intent = form.get("intent");

  if (id) {
    if (intent === "rotate-key") return okToast<ActionResult>(request, a.keyCreated, { error: null, key: await rotateApiKey(id) });
    if (intent === "revoke-key") {
      await revokeApiKey(id);
      return okToast<ActionResult>(request, a.keyRevoked, { error: null });
    }
    if (intent === "rotate-secret") {
      await db.app.update({ where: { id }, data: { webhookSecret: newWebhookSecret() } });
      return okToast<ActionResult>(request, a.secretRotated, { error: null });
    }
    if (intent === "ping") {
      const d = await sendPing(id);
      return data<ActionResult>({ error: null, ping: { ok: d.status === "DELIVERED", code: d.lastStatusCode, error: d.lastError } });
    }
    if (intent === "redeliver") {
      const deliveryId = String(form.get("deliveryId") ?? "");
      if (!(await db.webhookDelivery.findFirst({ where: { id: deliveryId, appId: id } }))) return data<ActionResult>({ error: t.errors.invalid }, { status: 400 });
      const ok = await redeliver(deliveryId);
      return ok ? okToast<ActionResult>(request, a.redelivered, { error: null }) : data<ActionResult>({ error: a.redeliverFailed }, { status: 502 });
    }
    if (intent === "delete") {
      await db.app.delete({ where: { id } });
      return redirectToast(request, localizePath("/admin/apps", locale), t.admin.deleted);
    }
  }

  const parsed = schema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return data<ActionResult>({ error: String(parsed.error.issues[0]?.path[0]).endsWith("Url") ? t.errors.url : t.errors.invalid }, { status: 400 });
  const { isActive, ...v } = parsed.data;
  if (!domainsValid(v.allowedDomains)) return data<ActionResult>({ error: a.badDomains }, { status: 400 });
  const values = { ...v, allowedDomains: parseDomains(v.allowedDomains).join(", "), isActive: Boolean(isActive) };
  if (values.webhookUrl && process.env.NODE_ENV === "production" && !values.webhookUrl.startsWith("https://")) return data<ActionResult>({ error: a.httpsOnly }, { status: 400 });
  if (values.webhookUrl && !(await isPublicUrl(values.webhookUrl))) return data<ActionResult>({ error: a.privateUrl }, { status: 400 });
  for (const url of [values.successUrl, values.cancelUrl]) {
    if (url && !returnUrlAllowed(values, url)) return data<ActionResult>({ error: interpolate(a.notAllowed, { url }) }, { status: 400 });
  }
  if (id) {
    await db.app.update({ where: { id }, data: values });
    return redirectToast(request, localizePath("/admin/apps", locale), t.admin.saved);
  }
  const app = await db.app.create({ data: { ...values, webhookSecret: newWebhookSecret() } });
  return redirectToast(request, localizePath(`/admin/apps/${app.id}`, locale), a.createdMakeKey);
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) => pageMeta(matches, loaderData?.app?.name ?? metaT(matches).admin.apps.new);

function SecretField({ secret }: { secret: string }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  return (
    <div className="flex flex-col gap-xs sm:flex-row sm:items-center">
      <code className="min-w-0 flex-1 break-all rounded-md bg-surface-soft px-sm py-xs text-code text-ink">{shown ? secret : `${secret.slice(0, 10)}${"•".repeat(24)}`}</code>
      <div className="flex gap-xs">
        <button type="button" onClick={() => setShown((v) => !v)} className={smallBtn}>
          {shown ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} {shown ? t.admin.apps.hide : t.admin.apps.show}
        </button>
        <CopyButton value={secret} />
      </div>
    </div>
  );
}

export default function AppEdit({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const locale = useLocale();
  const timeZone = useTimeZone();
  const lp = useLocalePath();
  const a = t.admin.apps;
  const x = loaderData.app;
  const result = useActionData<ActionResult>();
  return (
    <div>
      <PageHeader title={x ? x.name : a.new} description={x ? undefined : a.newHint} back={{ to: "/admin/apps", label: t.admin.nav.apps }} />
      <FormError message={result?.error} />
      <Form method="post">
        <Panel>
          <FormSection title={t.admin.crud.sections.basic} description={a.basicHint}>
            <Field label={a.name} name="name" defaultValue={x?.name} placeholder={a.namePlaceholder} required maxLength={60} />
            <div className="flex items-end pb-xs">
              <Check label={a.active} name="isActive" defaultChecked={x?.isActive ?? true} />
            </div>
            <MediaUrlField label={a.logo} name="logoUrl" defaultValue={x?.logoUrl} className="sm:col-span-2" />
          </FormSection>
          <FormSection title={a.webhook} description={a.webhookHint}>
            <Field label={a.webhookUrl} name="webhookUrl" type="url" defaultValue={x?.webhookUrl ?? ""} placeholder="https://example.com/payments/webhook" className="sm:col-span-2" />
          </FormSection>
          <FormSection title={a.returns} description={a.returnsHint}>
            <Field label={a.successUrl} name="successUrl" type="url" defaultValue={x?.successUrl ?? ""} placeholder="https://example.com/thank-you" />
            <Field label={a.cancelUrl} name="cancelUrl" type="url" defaultValue={x?.cancelUrl ?? ""} placeholder="https://example.com/cart" />
            <TextArea label={a.domains} name="allowedDomains" rows={2} defaultValue={x?.allowedDomains} placeholder="example.com, shop.example.com" className="sm:col-span-2" />
          </FormSection>
        </Panel>
        <FormFooter cancelTo="/admin/apps" />
      </Form>

      {x ? (
        <div className="mt-lg grid gap-lg">
          <Panel title={a.key}>
            <p className="mb-sm text-body-sm text-muted">{a.keyHint}</p>
            {result?.key ? (
              <div className="mb-md rounded-lg border border-warning bg-warning-soft p-md">
                <p className="mb-xs text-title-sm text-ink">{a.keyOnce}</p>
                <div className="flex flex-col gap-xs sm:flex-row sm:items-center">
                  <code className="min-w-0 flex-1 break-all rounded-md bg-canvas px-sm py-xs text-code text-ink">{result.key}</code>
                  <CopyButton value={result.key} />
                </div>
              </div>
            ) : x.keyPrefix ? (
              <p className="mb-md text-body-sm text-ink">
                <span className="text-code">{x.keyPrefix}…</span>
                <span className="text-muted"> · {a.lastUsed}: {x.lastUsedAt ? formatDateTime(x.lastUsedAt, locale, timeZone) : "—"}</span>
              </p>
            ) : null}
            <div className="flex flex-wrap gap-xs">
              <Form method="post">
                <input type="hidden" name="intent" value="rotate-key" />
                {x.keyPrefix ? (
                  <ConfirmButton className={smallBtn} confirm={{ tone: "danger", body: a.rotateConfirm, confirmLabel: a.newKey }}>
                    <RefreshCw className="size-3.5" /> {a.newKey}
                  </ConfirmButton>
                ) : (
                  <button type="submit" className={smallPrimary}>
                    <KeyRound className="size-3.5" /> {a.makeKey}
                  </button>
                )}
              </Form>
              {x.keyPrefix ? (
                <Form method="post">
                  <input type="hidden" name="intent" value="revoke-key" />
                  <ConfirmButton className={smallBtn} confirm={{ tone: "danger", body: a.revokeConfirm, confirmLabel: a.revoke }}>
                    {a.revoke}
                  </ConfirmButton>
                </Form>
              ) : null}
            </div>
          </Panel>

          <Panel title={a.secret}>
            <p className="mb-sm text-body-sm text-muted">{a.secretHint}</p>
            <SecretField secret={x.webhookSecret} />
            <div className="mt-md flex flex-wrap gap-xs">
              <Form method="post">
                <input type="hidden" name="intent" value="ping" />
                <button type="submit" className={smallPrimary} disabled={!x.webhookUrl} title={x.webhookUrl ? undefined : a.needUrl}>
                  <Send className="size-3.5" /> {a.ping}
                </button>
              </Form>
              <Form method="post">
                <input type="hidden" name="intent" value="rotate-secret" />
                <ConfirmButton className={smallBtn} confirm={{ tone: "danger", body: a.secretConfirm, confirmLabel: a.newSecret }}>
                  <RefreshCw className="size-3.5" /> {a.newSecret}
                </ConfirmButton>
              </Form>
            </div>
            {result?.ping ? (
              <p role="status" className={`mt-sm rounded-md p-sm text-body-sm ${result.ping.ok ? "bg-success-soft text-ink" : "bg-error-soft text-error"}`}>
                {result.ping.ok ? interpolate(a.pingOk, { code: String(result.ping.code) }) : interpolate(a.pingFailed, { error: deliveryProblem(t, result.ping.code, result.ping.error) })}
              </p>
            ) : null}
          </Panel>

          <Panel title={a.deliveries}>
            <Table>
              <thead>
                <tr>
                  <th>{a.time}</th>
                  <th>{a.event}</th>
                  <th>{t.admin.crud.status}</th>
                  <th>{a.tries}</th>
                  <th>{a.response}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {loaderData.deliveries.map((d) => (
                  <tr key={d.id}>
                    <td className="whitespace-nowrap">{formatDateTime(d.at, locale, timeZone)}</td>
                    <td>
                      <span className="text-code">{d.event}</span>
                      {d.paymentId ? (
                        <Link to={lp(`/admin/payments/${d.paymentId}`)} className="ml-xs text-caption text-primary underline underline-offset-4">
                          {a.payment}
                        </Link>
                      ) : null}
                    </td>
                    <td>
                      <Pill className={webhookTone[d.status]}>{a.statuses[d.status]}</Pill>
                      {d.next ? <span className="block text-caption text-muted">{interpolate(a.nextTry, { time: formatDateTime(d.next, locale, timeZone) })}</span> : null}
                    </td>
                    <td>
                      {formatNumber(d.attempts, locale)}/{formatNumber(loaderData.maxAttempts, locale)}
                    </td>
                    <td className="max-w-[16rem] break-words text-caption">{deliveryProblem(t, d.code, d.error)}</td>
                    <td>
                      <Form method="post" className="flex justify-end">
                        <input type="hidden" name="intent" value="redeliver" />
                        <input type="hidden" name="deliveryId" value={d.id} />
                        <button type="submit" className={smallBtn}>
                          <RefreshCw className="size-3.5" /> <span className="sr-only sm:not-sr-only">{a.resend}</span>
                        </button>
                      </Form>
                    </td>
                  </tr>
                ))}
                {!loaderData.deliveries.length ? <EmptyRow colSpan={6}>{a.noDeliveries}</EmptyRow> : null}
              </tbody>
            </Table>
          </Panel>
          <DangerZone body={a.deleteBody} />
        </div>
      ) : null}
    </div>
  );
}
