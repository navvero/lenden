import type { Route } from "./+types/api-docs";
import { PageHeader, Panel } from "~/components/admin/ui";
import { CopyButton } from "~/components/ui/CopyButton";
import { requireAdmin } from "~/lib/admin.server";
import { getDictionary } from "~/lib/i18n";
import { pageMeta } from "~/lib/meta";
import { requireLocale } from "~/lib/route.server";
import { publicOrigin } from "~/lib/site.server";
import { useT } from "~/lib/use-app";

export async function loader({ request, params }: Route.LoaderArgs) {
  const locale = requireLocale(params);
  await requireAdmin(request);
  return { locale, base: publicOrigin(request) };
}

export const meta: Route.MetaFunction = ({ loaderData }) => pageMeta(loaderData?.locale, getDictionary(loaderData?.locale ?? "bn").admin.apps.docs);

function Code({ children }: { children: string }) {
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg bg-surface-dark p-md text-code leading-relaxed text-on-dark">{children}</pre>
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

# The order was cancelled
curl -X POST ${base}/api/v1/payments/<id>/cancel -H "Authorization: Bearer lak_…"`;
  const errors = `HTTP 401 { "error": { "code": "unauthorized", "message": "…" } }
HTTP 422 { "error": { "code": "invalid_request", "message": "amount: …" } }
HTTP 429 { "error": { "code": "rate_limited", "message": "…" } }`;
  const webhook = `POST <your webhook URL>
X-Lenden-Event: payment.paid          // payment.paid | payment.expired | payment.cancelled | payment.refunded | ping
                                      // payment.cancelled can follow payment.paid when the owner reverses
                                      // a smart-verified payment whose money never came (smsConfirmed was false)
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
