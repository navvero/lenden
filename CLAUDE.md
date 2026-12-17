# Lenden

Self-hosted payment automation (লেনদেন) for one owner: payers send money to the owner's personal/agent bKash, Nagad, Rocket, Upay, CellFin, Tap, OK Wallet, iPay or Pathao Pay wallets, the Lenden Android app reports incoming-money SMS, and Lenden matches TrxID + amount and notifies the owner's sites. Not a SaaS: there are no merchants, plans or subscriptions.

1. DESIGN SYSTEM GROUNDING:
   * Always read `./DESIGN.md` before creating or modifying any UI component.
   * Strictly enforce the exact hex colors, typography scale, spacing tokens, border radius, and shadow tokens defined in `./DESIGN.md`.

## Stack
- React Router v8 framework mode (SSR, loaders/actions), TypeScript strict, Vite.
- PostgreSQL + Prisma 7 (`prisma-client` generator, `@prisma/adapter-pg`). Local DB via `docker compose` (port 5437).
- Tailwind v4. Theme tokens live in `app/styles/tokens.css` and mirror `DESIGN.md` 1:1.
- Zod validates every action and form. Cookie sessions + argon2 password hashing.

## Conventions
- Bangla (`bn`) is the default locale at `/`; English lives under `/en`. Every user-facing string comes from `app/locales/{bn,en}.ts` (same keys and `{placeholders}` in both); never hard-code copy in components, and never show raw error text (map it to a dictionary message).
- Everything shown goes through the locale: `formatNumber` / `formatPrice` / `localizeDigits` (Bangla digits in bn), `formatPhone` / `formatLocalPhone` (copy buttons and `tel:` links keep ASCII), `formatDate` / `formatDateTime` (Bangla uses day-period words such as সকাল or সন্ধ্যা, never AM/PM). Machine values stay as they are: TrxIDs, invoice numbers, API fields, CSV columns.
- Payers get emails in their payment's `locale`, team members in their own, and the owner (emails, daily summary, chat alerts, the links in them) in Settings' notification language (`ownerLocale()`).
- Money is BDT only, stored as integer poisha (`...Minor`). Format with `formatPrice()`; parse form input with `takaToMinor()`.
- Server-only code lives in `*.server.ts` files. Never import Prisma into components.
- Only the team signs in (roles `STAFF`, `ADMIN`); payers never have accounts. Guard routes with `requireStaff` / `requireAdmin` (`app/lib/admin.server.ts`). Admins manage the team and settings; staff edit only themselves. Nobody changes their own role or active flag.
- Admin pages follow one pattern: a list page (`PageHeader` + `AddButton`, `SearchBox`, `Table` with `RowActions`) and a separate create/edit page at `<list>/:id` where `id` is `new` for create (`FormSection` blocks, sticky `FormFooter`, `DangerZone`). Saves redirect back with `redirectToast()`. Shared pieces live in `app/components/admin/ui.tsx`.
- Phone numbers are stored with the country code (`+8801XXXXXXXXX`): parse with `bdPhone` (`app/lib/validation.ts`), show with `formatPhone()`.
- Site-wide settings rows are read through `readSetting()` and written with `saveSettings()` (`app/lib/setting-store.server.ts`, cached for a minute). The `general` row (business name, logo, contact) is read with `getGeneralSettings()`.
- Media: every upload goes through `createMedia()` into S3 and the `Media` table. When something new starts using media, add it to `mediaUsageMap()` so deleting warns first. Put `PhoneUploadButton` next to upload controls.
- Long text uses `RichTextField`; sanitize on save with `sanitizeRichText()`, render with `RichContent`.
- Email: `app/lib/mail.server.ts`; send with `queueEmail(() => sendX(...))` so email never slows down or breaks a request. Owner notifications go to `ownerRecipient()`.
- Confirm important actions with `ConfirmButton` / `useConfirm()`, never `window.confirm`.
- Illustrations come from the Liniqo MCP, saved under `public/illustrations/`, accented with `#0F766E`.
- Every page is private: `robots.txt` disallows everything and every page is `noindex`.
- All repository content (code, comments, docs, commit messages) is English. Product copy is bilingual. Never mention other projects anywhere in the repo.

## Wallets, devices & SMS
- `Wallet`: a wallet number of one of the `WalletProvider`s (`PROVIDERS` in `app/lib/wallets.ts`; the API names them by `providerSlug`) (personal, agent or merchant) payers send money to, with checkout instructions (rich text, bn/en), optional min/max/daily limits and the `Device` whose phone holds its SIM. Provider names come from `PROVIDER_NAMES` (`app/lib/wallets.ts`); show providers with `ProviderBadge` (provider colour + initial, or the wallet's own logo), never third-party logos.
- `Device`: an Android phone running the Lenden app. Admin creates it, then shows a one-time QR (`createPairCode`, 10 minutes) holding `lenden://pair?server=…&code=…`; the app trades the code for a long-lived key (`ldk_…`). Only SHA-256 hashes of codes and keys are stored (`app/lib/devices.server.ts`). "Code for app review" (`createPairCode(id, { review: true })`, `Device.pairReusable`) lasts 30 days and pairs any number of times, for app store reviewers; a normal code or revoking ends it. Online = seen within `DEVICE_ONLINE_MS`.
- Device API (JSON, outside `:lang`, errors as `{ error: { code, message } }` via `app/lib/api.server.ts`):
  - `POST /api/device/pair` `{ code, appVersion? }` → `{ key, device }` (rate-limited per IP).
  - `POST /api/device/sms` (Bearer key) `{ messages: [{ sender, body, receivedAt }] }` (1–50) → `{ results: [{ result: "created" | "duplicate", parsed }] }`.
  - `POST /api/device/heartbeat` (Bearer key) `{ battery?, appVersion? }` → `{ ok, serverTime, senders }` (the sender ids to forward).
- Every SMS goes through `recordSms()` (`app/lib/sms.server.ts`): `parseSms()` (`app/lib/sms-parser.ts`, pure, shared) reads incoming money (received, payment received, cash in, cash out to an agent) into amount, upper-case TrxID, payer number and balance; anything else is stored as `IGNORED`. Provider + TrxID is unique, so repeats are reported as duplicates. The wallet is the device's wallet of that provider, else the only active wallet of that provider. When a provider changes its SMS wording, extend the patterns in `sms-parser.ts` and re-check them against real samples. Sender ids: built-in `PROVIDER_SENDERS` plus the owner's extras from Settings (`getSenderMap()`); heartbeats send that list to the phones, so a new sender needs no app update. Adding a provider: enum + migration, `PROVIDERS`/`PROVIDER_NAMES`, `PROVIDER_SENDERS`, a `provider-*` colour in DESIGN.md/tokens.css and `ProviderBadge`.
- Staff can paste a missed SMS (`/admin/sms/new`, recorded with `addedById`) and ignore/restore SMS in the inbox. Wallets and devices are admin-only.
- After adding a new SMS wording to `sms-parser.ts`, ignored SMS can be re-read from the inbox ("Read again", `rereadSms()`); if they now parse they join the inbox and can pay a waiting payment.

## Payments
- `Payment`: an amount the payer settles at `/pay/<publicId>` (public, payer's language, business name/logo from settings). States: `PENDING` → `PAID` / `EXPIRED` / `CANCELLED`; every step is a `PaymentEvent` (`userId` null = payer or automatic). Lifetime comes from Settings (`paymentExpiryMinutes()`); `expireStalePayments()` runs from the pages that show payments.
- All money logic lives in `app/lib/payments.server.ts`:
  - `walletsFor(amount)`: active wallets whose min/max fit and whose daily limit (money-received SMS today, system timezone) has room.
  - `submitTrxId()`: the payer picks a wallet and enters a TrxID. If that provider's SMS is in and passes the checks, the payment is paid; otherwise the TrxID is kept (`submittedTrxId`), the payment stays open at least 30 more minutes and `matchIncomingSms()` (called from `recordSms()`) pays it the moment the SMS arrives — even just after expiry.
  - Checks before an SMS pays: parsed and not ignored, not used by another payment (`Payment.smsId` is unique), amount ≥ the payment, received no earlier than 15 minutes before the payment was made. Overpayment is recorded in `paidAmountMinor`.
  - `settle()` is the only way to pay with an SMS; it is race-safe (conditional update + unique `smsId`). Staff can `matchManually()` with any unused SMS big enough; admins can `markPaidWithoutSms()` with a note; `cancelPayment()` for pending ones.
- Verification options per wallet (`Wallet` fields; "Verification" section of the wallet form):
  - Payer number (`matchByPayer`, on by default): checkout asks the number the payer sends from (`submitPayer`, stored as `submittedPayer`; the API's verify takes `payerNumber`). An SMS whose `payerNumber` matches pays it, now or when it arrives; `payerPaymentFor()` picks among that number's open payments on the wallet: the oldest whose amount due equals the SMS, else the only one it covers, else none (ambiguous: TrxID or staff). Smart verification doesn't apply without a TrxID. "Waiting" means a TrxID or a payer number (`waitingWhere` / `isWaiting` in `app/lib/payment-state.ts`).
  - Balance check (`balanceCheck`, `balanceMinor`, in `sms.server.ts`): a device SMS must show `balanceMinor + amount`, else it is held (`WalletSms.needsReview`, `expectedBalanceMinor`) and pays nothing. Held SMS are released when the chain catches up (out-of-order SMS), when staff approve them (`approveHeldSms`, its balance becomes the wallet's) or when the owner types a new balance (`balanceUpdated`). Staff-typed SMS are trusted. A held SMS makes `submitTrxId` wait, like a missing one.
  - Smart verification (`smartVerify`, `smartMaxOpen`, `smartMaxMinor`): a TrxID with no SMS pays at once (`Payment.awaitingSms`) under a per-wallet advisory lock. The SMS confirms it (`SMS_CONFIRMED` event; less money emails the owner); late ones are emailed by the cron; staff confirm (`confirmSmartManually`) or admins reverse it (`reverseSmartPayment` → `CANCELLED`, invoice reopened, `payment.cancelled`). The API shows `smsConfirmed`.
  - Exact amount (`exactAmount`): choosing the wallet reserves `payableMinor` = price + 1–99 poisha unique among its open (and recently expired) payments (`reserveExactAmount`, advisory lock); an SMS for exactly that amount on that wallet pays it without a TrxID. The checkout polls and the TrxID is optional.
- Paid payments email the owner and, with an email, the payer (`sendPaymentPaidEmails`, payer's `locale`). A wallet that received payments can't be deleted, only turned off; an SMS that paid a payment can't be ignored.

## Bank transfer & Bangla QR
- `PayMethod` (`/admin/methods`, admin-only): a bank account or a Bangla QR image, with instructions, limits and payer fields (`fields` JSON: text / textarea / select / file, bn+en labels; edited with `MethodFields`, read by `readFieldRows()`; new methods start from `defaultFields()`). All logic is in `app/lib/methods.server.ts`.
- Checkout lists active methods (`methodsFor`) under the wallets (`?method=`). `submitProof()` checks the fields, uploads proof files (images or PDF, 5 MB, sniffed by magic bytes, stored in S3 as unguessable public URLs) and moves the payment to `REVIEW` with `submission` (`submissionFields()` reads it back). `REVIEW` never expires.
- Staff approve with the amount received (`approveProof` → `PAID` + `afterPaid`) or reject with a reason (`rejectProof` → `PENDING` again, at least an hour, `reviewNote` shown to the payer and emailed when they gave an email). The owner is emailed on every submission; the dashboard, nav badge and the payments "To review" tab show the queue. The API shows status `review`.

## Fees, refunds & customers
- Fees: wallets and bank/QR methods have `feeFixedMinor` + `feeBasisPoints` (185 = 1.85%, rounded up); `feeFor()` (`app/lib/wallets.ts`) works it out. The fee of the chosen wallet/method is stored on the payment (`feeMinor`, via `withFee()` / `reserveExactAmount()`); the payer owes `dueMinor()` = amount + fee, which SMS matching, exact amounts, smart verification and proof approval use. Checkout shows the fee in the list and "amount + fee" above the total.
- Refunds (admin-only, payment page): `refundPayment()` records a `Refund` (the money itself is sent outside Lenden), adds to `refundedMinor`, makes the payment `REFUNDED` when all of it is back, emails the payer and sends `payment.refunded`. Smart payments still waiting for their SMS can't be refunded. Money totals everywhere use `received()` (`app/lib/stats.server.ts`): what arrived (or was due) minus refunds.
- Customers (`/admin/customers`): `createPayment()` links every payment to a `Customer` through `customerFor()` (phone first, then email; fills in missing details, never overwrites). Staff edit them; admins delete and import CSV (`importCustomers`, header row name/phone/email/note); `/admin/customers/export` writes the same columns plus paid totals (`paidTotals()`).

## Alerts, link questions & reminders
- Chat alerts (`app/lib/notify.server.ts`): Telegram (bot token + chat id), Discord and Slack webhooks, saved in the "notify" setting from Settings, each event (`ALERT_EVENTS`: paid, held, review, offline, smart) on or off. `alertOwner(event, id)` sits next to every owner email and builds a short Bangla message after the response. Webhook URLs must be discord.com / hooks.slack.com; the bot token is never sent back to the browser.
- Payment link questions: `PaymentLink.fields` (same editor and format as bank/QR fields, without files); answers are stored on the payment (`Payment.answers`) and shown on its page.
- Invoice reminders (`invoiceReminders()` in `jobs.server.ts`, run by the cron, 9 am – 9 pm in the system timezone): open invoices with a due date and customer email get one `reminderDaysBefore` days ahead, then one every `reminderEveryDays` days when overdue, `reminderMax` in all (`remindersSent`, `lastRemindedAt`).

## Branding
- Lenden is white-label. Settings → Branding (the "branding" setting row, `brandingSchema` / `siteBranding()` in `app/lib/branding.server.ts`) holds the product name (+ Bangla name), square icon, logos for light and dark backgrounds and the primary colour; anything empty falls back to Lenden's own (mark in `app/components/brand/Brand.tsx`, icons in `public/`, teal from DESIGN.md).
- The root loader puts `branding` in root data. Components show the brand only through `BrandMark` / `BrandLogo` and `useBranding()`, never a hard-coded name or logo. The colour is set on `<html>` (`brandStyle()`), so it reaches every page; white text on it needs 4.5:1 contrast (`whiteContrast`).
- Copy says `{brand}` wherever it names the product; `getDictionary(locale, brandName)` fills it in. `useT()` does that from root data, meta functions use `pageMeta(matches, …)` / `metaT(matches)`, and server code that writes branded copy (emails, alerts) uses `brandDictionary(locale)`. "Lenden app" (the Android app's name) and the API's `X-Lenden-*` headers stay as they are.
- Favicon, apple-touch icon and `/manifest.webmanifest` follow the branding. Emails show the business logo, else the brand icon, and colour their buttons with the brand colour (`button()` leaves a slot that `layout()` fills).

## Apps, REST API & webhooks
- `App`: one of the owner's sites. API key `lak_…` (SHA-256 stored, shown once, `rotateApiKey`), webhook secret `whsec_…` (stored, used to sign), default success/cancel URLs and an allowed-domains list that return URLs must match (`returnUrlAllowed`). Admin-only, at `/admin/apps`; the in-app reference is `/admin/api-docs` — keep it in step with the API.
- REST (`app/routes/api/v1/*`, JSON, Bearer app key via `requireApp()`, 120 req/min): `POST /api/v1/payments` (amount in Taka; `externalId` returns the open or paid payment instead of a new one), `GET /api/v1/payments/:id`, `GET /api/v1/payments?externalId=`, `POST …/:id/verify { trxId, provider }`, `POST …/:id/cancel`. Payments are exposed only through `serializePayment()` (public id, Taka strings, lower-case status); an app only sees its own payments.
- Webhooks (`app/lib/webhooks.server.ts`): every paid/expired/cancelled change calls `notifyApp()`, which stores a `WebhookDelivery` and tries it at once. Signature header `X-Lenden-Signature: t=<unix>,v1=<HMAC-SHA256("<t>.<body>", secret)>`, plus `X-Lenden-Event` and `X-Lenden-Delivery`. Retries back off over 1 min → 24 h (9 tries), then `FAILED`; staff can resend from the app or payment page.
- Cron: `GET /api/cron/run` with `Authorization: Bearer $CRON_SECRET` (called by each app container every `CRON_INTERVAL_SECONDS`, see `entrypoint.sh`) expires payments, retries due webhooks, emails the owner once per spell when a paired phone has been silent for 30 minutes and once per smart-paid payment whose SMS is 30 minutes late.
- Checkout UI (`routes/pay.tsx` + `app/components/checkout/CheckoutParts.tsx`): order summary on top (amount, fee once chosen, countdown, payment id), then Method → Details → Pay. Payer-number wallets ask only the payer's number right after the wallet is picked; the send-money details, numbered steps (`checkout.steps`, or the wallet's own instructions) and the live status come after. `?pick=1` reopens the picker.
- Checkout: paid → button (and 5-second auto-redirect) to the success URL with `?payment_id=&status=`; expired/cancelled → back to the cancel URL; pending → "go back without paying".

## Payment links & invoices
- `PaymentLink` (`/admin/links`, public `/l/<slug>`): fixed amount or payer-typed amount within min/max, optional name/phone/email (ticked = required), single use, end date, success URL. Each submit makes a normal `Payment` with `linkId` (`startLinkPayment`) and sends the payer to `/pay`. `linkState()` says whether it still takes payments. Links with payments can't be deleted, only turned off.
- `Invoice` (`/admin/invoices`, public `/invoice/<publicId>`): `DRAFT` → `OPEN` (issued) → `PAID` / `VOID`. Numbers come from the `seq` column with the Settings prefix (`invoicePrefix`, INV-0001). Lines are edited with `LineItems` (repeated `itemDescription` / `itemQuantity` / `itemPrice` inputs read by `readLines()`); totals are stored. Drafts aren't public. "Pay now" reuses the invoice's open payment for the same total or makes one (`paymentForInvoice`); editing the total cancels open tries.
- `afterPaid()` in `payments.server.ts` runs after any payment is paid: marks its invoice `PAID` (cancelling the invoice's other open tries), sends emails and notifies the app. Add new "on paid" behaviour there.
- Public payer pages share `CheckoutShell` / `CheckoutContact` and `checkoutBusiness()`.

## Dashboard, reports & jobs
- Dashboard (`/admin`): totals today / 7 / 30 days, a 14-day chart (`DailyChart`, one series, no legend), alerts (offline phones, payments waiting for SMS, money-received SMS that paid nothing in 7 days), wallets with today vs daily limit, phones, recent payments; the setup checklist shows only until everything is done. Numbers come from `dashboardStats()` (`app/lib/stats.server.ts`); money for a paid payment is `paidAmountMinor ?? amountMinor`, by `paidAt`, in system-timezone days.
- Reports (`/admin/reports`): from/to (days in the system timezone, at most a year), wallet and source filters (`readFilters`, `paidWhere`, `sourceOf` in `app/lib/reports.server.ts`); CSV exports at `/admin/reports/export?type=payments|sms` (`toCsv`: BOM for Excel, formula-looking cells escaped).
- Jobs (`app/lib/jobs.server.ts`, run by `/api/cron/run`): `dailySummary()` emails yesterday's summary after 9 am once (tracked in the `jobs` setting, can be turned off in Settings); `housekeeping()` drops delivered webhooks after 30 days, ignored SMS after 180 days and expired tokens. Payments, money-received SMS and invoices are never deleted.
- `GET /api/health` for uptime monitors.

## Operations
- Production: Docker on the owner's server (`Dockerfile.prod`, `entrypoint.sh`), deployed by `.github/workflows/production.yml` on every push to `main`: image to GHCR, `.env` written from GitHub secrets/variables by `scripts/write-deploy-env.py` (keys come from `.env.example`), then `scripts/deploy-zero-downtime.sh` switches blue/green containers behind an nginx proxy container on `127.0.0.1:<PORT>`. Containers apply migrations on start and run the cron loop. It is one long-running Node process: background work (`queueEmail`, `notifyApp`) simply runs after the response, and the in-memory rate limiter holds per container. Uploads go to S3, never the local disk. See `DEPLOYMENT.md`.
- A new environment setting needs a line in `.env.example` and an entry in the workflow's "Generate .env" step.

## Time
- The database stores UTC. `app/lib/timezone.ts` has the zone math (`dayStart`, `dateKey`, `hourIn`, `zonedTime`, `addDays`, `toLocalInput`), DST-safe through `Intl`; never add fixed offsets.
- System timezone (Settings, `general.timeZone`, Asia/Dhaka by default, read with `systemTimeZone()`): every day boundary and hour the server decides on its own — today's totals and daily limits, reports, the daily summary, reminder hours, dates in emails and alerts — and calendar dates (invoice issue/due dates are stored as midnight in it and shown in it).
- Viewer timezone: pages show moments in the viewer's device zone. `TimeZoneProvider` (root) renders with the zone from the `tz` cookie (`viewerTimeZone(request)`, else the system one), switches to the device's after hydration and saves the cookie. Components use `useTimeZone()` for moments and `useSystemTimeZone()` for calendar dates; `formatDate` / `formatDateTime` always take the zone, `formatDay` formats day keys. Date-times typed into admin forms (link expiry, a pasted SMS's time) are read in the viewer's zone.

## Commands
- `docker compose up -d` — Postgres (5437), S3 (9437), Mailpit (SMTP 1037, inbox http://localhost:8037).
- `yarn db:migrate` / `yarn db:deploy` / `yarn db:seed` / `yarn db:studio`. The seed only creates the first admin from `SEED_ADMIN_*`.
- In a non-interactive shell `prisma migrate dev` refuses to run; generate the SQL with `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script > prisma/migrations/<timestamp>_<name>/migration.sql`, then `prisma migrate deploy`.
- `yarn dev`, `yarn typecheck`, `yarn build`, `yarn start` (serves the build).
