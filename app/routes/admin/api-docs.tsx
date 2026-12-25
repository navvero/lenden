import type { Route } from "./+types/api-docs";
import { Download, ExternalLink } from "lucide-react";
import { PageHeader, Panel, smallPrimary } from "~/components/admin/ui";
import { CopyButton } from "~/components/ui/CopyButton";
import { requireAdmin } from "~/lib/admin.server";
import { metaT, pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { publicOrigin } from "~/lib/site.server";
import { useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  return { locale, base: publicOrigin(request) };
}

export const meta: Route.MetaFunction = ({ matches }) => pageMeta(matches, metaT(matches).admin.apps.docs);

function Code({ children }: { children: string }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg bg-surface-dark p-md pt-12 text-code leading-relaxed text-on-dark sm:pt-md sm:pr-24">{children}</pre>
      <CopyButton value={children} className="absolute right-2 top-2 h-8 border-surface-dark-elevated bg-surface-dark-elevated text-on-dark hover:bg-surface-dark-soft" />
    </div>
  );
}

export default function ApiDocs({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const d = t.admin.apiDocs;
  const base = loaderData.base;
  const create = `curl -X POST ${base}/api/v1/payments \\
  -H "Authorization: Bearer lak_…" \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 1250,
    "description": "Order #1023",
    "externalId": "1023",
    "customer": { "name": "Rahim", "phone": "01712345678", "email": "rahim@example.com" },
    "metadata": { "orderId": 1023 },
    "successUrl": "https://example.com/thank-you",
    "cancelUrl": "https://example.com/cart"
  }'`;
  const fields = `amount             required, Taka: 1250 or "1250.50", from 1 to 1,000,000
description        up to 200 characters; the payer sees it
externalId         your order id, up to 100 characters
customer           name (up to 80 characters), phone (a Bangladeshi mobile number), email; each optional
metadata           any JSON object up to 4 KB; comes back in every answer and webhook
successUrl         where the payer goes once paid, up to 500 characters; the app's own when left out
cancelUrl          where the payer goes when they give up; the app's own when left out
expiresInMinutes   5 to 10080 (7 days); the time from Settings when left out`;
  const response = `{
  "payment": {
    "id": "Septtdqniapd2N52",
    "status": "pending",            // pending | review (bank/QR proof being checked) | paid | expired | cancelled | refunded
    "amount": "1250.00",
    "fee": "0.00",                 // the chosen wallet's or method's fee; the payer pays amount + fee
    "currency": "BDT",
    "description": "Order #1023",
    "externalId": "1023",
    "metadata": { "orderId": 1023 },
    "customer": { "name": "Rahim", "phone": "+8801712345678", "email": "rahim@example.com" },
    "checkoutUrl": "${base}/pay/Septtdqniapd2N52",
    "expiresAt": "2026-12-13T07:00:00.000Z",
    "createdAt": "2026-12-13T06:30:00.000Z",
    "paidAt": null,
    "paidAmount": null,
    "refundedAmount": "0.00",
    "provider": null,              // once paid: bkash | nagad | rocket | upay | cellfin | tap | okwallet | ipay | pathaopay
    "trxId": null,
    "payerNumber": null,
    "smsConfirmed": null           // once paid: false while a smart-verified payment waits for its SMS
  },
  "existing": false
}`;
  const others = `# One payment
curl ${base}/api/v1/payments/<id> -H "Authorization: Bearer lak_…"

# Latest payment for your own order id
curl "${base}/api/v1/payments?externalId=1023" -H "Authorization: Bearer lak_…"

# Your page collected the TrxID itself
curl -X POST ${base}/api/v1/payments/<id>/verify -H "Authorization: Bearer lak_…" \\
  -H "Content-Type: application/json" -d '{ "trxId": "BWA1XYZ789", "provider": "bkash" }'
# → { "result": "paid" | "waiting", "payment": { … } }

# Or the number the payer sends from (wallets with "payer number" on): no TrxID needed
curl -X POST ${base}/api/v1/payments/<id>/verify -H "Authorization: Bearer lak_…" \\
  -H "Content-Type: application/json" -d '{ "payerNumber": "01712345678", "provider": "bkash" }'

# The order was cancelled: closes a pending payment; an expired one stays expired,
# but an SMS that comes late can't pay it any more
curl -X POST ${base}/api/v1/payments/<id>/cancel -H "Authorization: Bearer lak_…"`;
  const errors = `Every error: HTTP <status> { "error": { "code": "…", "message": "…" } }

Any endpoint
  401 unauthorized           missing, wrong or turned-off API key
  404 not_found              no such payment for this app (or no payment with that externalId)
  405 method_not_allowed     wrong HTTP method
  429 rate_limited           more than 120 requests a minute

POST /api/v1/payments
  413 body_too_large         the body is larger than 256 KB
  422 invalid_request        a field is missing or wrong; the message names it ("amount: …")
  422 url_not_allowed        successUrl or cancelUrl isn't on the app's allowed domains
  409 external_id_conflict   an open or paid payment with this externalId has another amount

GET /api/v1/payments?externalId=…
  400 missing_external_id    no externalId given

POST /api/v1/payments/<id>/verify
  422 invalid_request        send { trxId or payerNumber, provider }
  422 invalid_trx_id         trxId isn't 6-20 letters and digits
  422 invalid_payer_number   payerNumber isn't a Bangladeshi mobile number
  422 no_wallet              no active wallet of that provider takes this amount
  409 closed                 the payment is no longer pending
  422 used                   this TrxID already paid a payment
  422 amount_low             the money sent is less than the payment and its fee
  422 too_old                the TrxID's SMS is from before the payment was made
  422 ignored                the TrxID's SMS was set aside

POST /api/v1/payments/<id>/cancel
  409 not_pending            the payment is in review, paid, cancelled or refunded`;
  const webhook = `POST <your webhook URL>
X-Lenden-Event: payment.paid          // payment.paid | payment.expired | payment.cancelled | payment.refunded | ping
                                      // payment.cancelled can follow payment.paid when the owner reverses
                                      // a smart-verified payment whose money never came (smsConfirmed was false);
                                      // payment.paid comes again when its SMS shows less money arrived
                                      // (smsConfirmed true, paidAmount what came): treat payment.paid as "check again";
                                      // payment.refunded also comes for a part: status stays "paid" and
                                      // refundedAmount says how much so far
X-Lenden-Delivery: cmx…               // same on every retry: ignore ones you've handled
X-Lenden-Signature: t=1797140000,v1=5d41…

{ "id": "cmx…", "event": "payment.paid", "createdAt": "…", "data": { "payment": { … } } }`;
  const node = `import crypto from "node:crypto";

// Use the raw request body, exactly as received.
export function verifyLenden(rawBody, header, secret) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const expected = crypto.createHmac("sha256", secret).update(\`\${parts.t}.\${rawBody}\`).digest("hex");
  const fresh = Math.abs(Date.now() / 1000 - Number(parts.t)) < 300;
  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1 ?? "");
  return fresh && a.length === b.length && crypto.timingSafeEqual(a, b);
}`;
  const php = `<?php
$raw = file_get_contents('php://input');
parse_str(str_replace(',', '&', $_SERVER['HTTP_X_LENDEN_SIGNATURE'] ?? ''), $sig);
$expected = hash_hmac('sha256', ($sig['t'] ?? '') . '.' . $raw, getenv('LENDEN_WEBHOOK_SECRET'));
if (!hash_equals($expected, $sig['v1'] ?? '') || abs(time() - (int) ($sig['t'] ?? 0)) > 300) {
  http_response_code(400);
  exit;
}
$event = json_decode($raw, true);
if ($event['event'] === 'payment.paid') {
  // Mark order $event['data']['payment']['externalId'] as paid.
}
http_response_code(200);`;
  return (
    <div>
      <PageHeader title={d.title} description={d.intro} back={{ to: "/admin/apps", label: t.admin.nav.apps }} />
      <div className="grid gap-lg">
        <section id="woocommerce" className="scroll-mt-lg">
          <Panel
            title={d.wooTitle}
            actions={
              <a href="/downloads/lenden-woocommerce.zip" download className={`${smallPrimary} h-10`}>
                <Download className="size-4" /> {d.wooDownload}
              </a>
            }
          >
            <p className="mb-sm text-body-sm text-body">{d.woo}</p>
            <ol className="list-decimal space-y-xs pl-lg text-body-sm text-body">
              {d.wooSteps.map((step) => (
                <li key={step}>{step.replace("{base}", base)}</li>
              ))}
            </ol>
          </Panel>
        </section>
        <section id="shopify" className="scroll-mt-lg">
          <Panel
            title={d.shopifyTitle}
            actions={
              <a href="https://github.com/navvero/lenden-shopify" target="_blank" rel="noreferrer" className={`${smallPrimary} h-10`}>
                <ExternalLink className="size-4" /> {d.shopifyOpen}
              </a>
            }
          >
            <p className="mb-sm text-body-sm text-body">{d.shopify}</p>
            <ol className="list-decimal space-y-xs pl-lg text-body-sm text-body">
              {d.shopifySteps.map((step) => (
                <li key={step}>{step.replace("{base}", base)}</li>
              ))}
            </ol>
          </Panel>
        </section>
        <Panel title={d.flowTitle}>
          <ol className="list-decimal space-y-xs pl-lg text-body-sm text-body">
            {d.flow.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Panel>
        <Panel title={d.authTitle}>
          <p className="mb-sm text-body-sm text-body">{d.auth}</p>
          <Code>{`Base URL: ${base}/api/v1\nAuthorization: Bearer lak_…`}</Code>
        </Panel>
        <Panel title={d.createTitle}>
          <p className="mb-sm text-body-sm text-body">{d.create}</p>
          <Code>{create}</Code>
          <p className="my-sm text-body-sm text-body">{d.fields}</p>
          <Code>{fields}</Code>
          <p className="my-sm text-body-sm text-body">{d.createResponse}</p>
          <Code>{response}</Code>
        </Panel>
        <Panel title={d.otherTitle}>
          <Code>{others}</Code>
          <p className="my-sm text-body-sm text-body">{d.errors}</p>
          <Code>{errors}</Code>
        </Panel>
        <Panel title={d.webhookTitle}>
          <p className="mb-sm text-body-sm text-body">{d.webhook}</p>
          <Code>{webhook}</Code>
          <p className="my-sm text-body-sm text-body">{d.verify}</p>
          <Code>{node}</Code>
          <div className="mt-sm">
            <Code>{php}</Code>
          </div>
        </Panel>
      </div>
    </div>
  );
}
