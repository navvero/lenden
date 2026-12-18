import { data, Form } from "react-router";
import { z } from "zod";
import type { Route } from "./+types/sms-new";
import { Field, FormError, FormFooter, FormSection, PageHeader, Panel, Select, TextArea } from "~/components/admin/ui";
import { redirectToast, requireStaff } from "~/lib/admin.server";
import { db } from "~/lib/db.server";
import { getDictionary, interpolate, localizePath } from "~/lib/i18n";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { zonedTime } from "~/lib/timezone";
import { viewerTimeZone } from "~/lib/timezone.server";
import { PROVIDER_SENDERS, splitSenders } from "~/lib/sms-parser";
import { recordSms, sanitizeReceivedAt } from "~/lib/sms.server";
import { useT } from "~/lib/use-app";
import { PROVIDER_NAMES } from "~/lib/wallets";

/** Staff paste an SMS the phone missed (or that came before the phone was paired). */
export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireStaff(request);
  const [wallets, methods] = await Promise.all([
    db.wallet.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, provider: true, label: true } }),
    // Dynamic Bangla QR accounts: their SMS (often a bank's) pay QR payments.
    db.payMethod.findMany({ where: { kind: "QR", qrMode: "DYNAMIC" }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, label: true } }),
  ]);
  return { locale, wallets, methods };
}

const schema = z.object({
  walletId: z.string().min(1),
  body: z.string().trim().min(10).max(1000),
  /** datetime-local in the viewer's timezone: when the SMS really came (it decides which payments it can pay). */
  receivedAt: z.string().trim().min(1).max(20),
});

export async function action({ request, params }: Route.ActionArgs) {
  const locale = requireLocale(params);
  const t = getDictionary(locale);
  const user = await requireStaff(request);
  const parsed = schema.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) return data({ error: t.admin.sms.pasteError }, { status: 400 });
  const s = t.admin.sms;
  // Never swap in "now": a missed SMS made to look fresh could pay a newer payment of the same amount.
  const at = zonedTime(parsed.data.receivedAt, await viewerTimeZone(request));
  if (sanitizeReceivedAt(at) !== at) return data({ error: s.badTime }, { status: 400 });
  // "qr:<id>": an SMS of a dynamic Bangla QR method's account.
  if (parsed.data.walletId.startsWith("qr:")) {
    const method = await db.payMethod.findFirst({ where: { id: parsed.data.walletId.slice(3), kind: "QR", qrMode: "DYNAMIC" } });
    if (!method) return data({ error: t.errors.invalid }, { status: 400 });
    const saved = await recordSms({ sender: splitSenders(method.smsSender)[0] ?? method.label, methodId: method.id, body: parsed.data.body, receivedAt: at, addedById: user.id });
    if (saved.result === "duplicate") return data({ error: s.duplicate }, { status: 409 });
    return redirectToast(request, localizePath("/admin/sms", locale), saved.parsed ? s.addedParsed : interpolate(s.addedIgnored, { provider: method.label }));
  }
  const wallet = await db.wallet.findUnique({ where: { id: parsed.data.walletId } });
  if (!wallet) return data({ error: t.errors.invalid }, { status: 400 });
  const saved = await recordSms({
    sender: PROVIDER_SENDERS[wallet.provider][0],
    provider: wallet.provider,
    walletId: wallet.id,
    body: parsed.data.body,
    receivedAt: at,
    addedById: user.id,
  });
  if (saved.result === "duplicate") return data({ error: s.duplicate }, { status: 409 });
  return redirectToast(request, localizePath("/admin/sms", locale), saved.parsed ? s.addedParsed : interpolate(s.addedIgnored, { provider: PROVIDER_NAMES[wallet.provider] }));
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.sms.add);

export default function SmsNew({ loaderData, actionData }: Route.ComponentProps) {
  const t = useT();
  const s = t.admin.sms;
  return (
    <div>
      <PageHeader title={s.add} description={s.addHint} back={{ to: "/admin/sms", label: t.admin.nav.sms }} />
      <FormError message={actionData?.error} />
      {loaderData.wallets.length || loaderData.methods.length ? (
        <Form method="post">
          <Panel>
            <FormSection title={s.smsSection} description={s.smsSectionHint}>
              <Select label={s.wallet} name="walletId" required>
                {loaderData.wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {PROVIDER_NAMES[w.provider]} · {w.label}
                  </option>
                ))}
                {loaderData.methods.map((m) => (
                  <option key={m.id} value={`qr:${m.id}`}>
                    {t.admin.methods.kinds.QR} · {m.label}
                  </option>
                ))}
              </Select>
              <Field label={s.receivedAt} name="receivedAt" type="datetime-local" required />
              <TextArea label={s.body} name="body" rows={6} required minLength={10} maxLength={1000} placeholder={s.bodyPlaceholder} className="sm:col-span-2" />
            </FormSection>
          </Panel>
          <FormFooter cancelTo="/admin/sms" label={s.addSubmit} />
        </Form>
      ) : (
        <Panel>
          <p className="text-body-sm text-muted">{s.needWallet}</p>
        </Panel>
      )}
    </div>
  );
}
