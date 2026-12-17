# Lenden

Self-hosted payment automation for one owner. Payers send money to your own bKash, Nagad, Rocket, Upay, CellFin, Tap, OK Wallet, iPay or Pathao Pay wallet (personal, agent or merchant number) and enter the TrxID; an Android phone with the wallet SIM forwards the money-received SMS, and Lenden matches TrxID + amount, marks the payment paid and tells your website. Bangla at `/`, English at `/en`.

## What's inside
- **Checkout** (`/pay/<id>`): choose a wallet, send money, enter the TrxID; paid the moment the SMS matches (even if the SMS arrives later).
- **Verification** (per wallet): payers just give the number they send from and the SMS confirms it (no TrxID), plus an optional balance check that holds fake SMS, smart verification that pays before a late SMS within limits, and exact amounts (e.g. ৳500.37) so payers needn't type a TrxID.
- **Bank transfer & Bangla QR**: payers pay to your bank account or QR code, fill in your own fields and upload proof; you approve or reject it.
- **Fees, refunds & customers**: optional fixed/percentage fees per wallet or method, full or partial refunds, and a customer list built from payments with CSV import/export.
- **Alerts & reminders**: owner alerts in Telegram, Discord or Slack, questions on payment links, your own branding (name, icon, logos, colour) across the whole site, and automatic invoice reminders.
- **Wallets & phones**: your wallet numbers with checkout instructions and limits; Android phones paired by QR code (the Lenden Android app, in its own repository).
- **SMS inbox**: every wallet SMS, read into amount, TrxID and payer; match by hand when a payer typed the wrong TrxID.
- **Payments**: request a payment by hand, see every payment's history, cancel, or mark paid without SMS.
- **Payment links** (`/l/<name>`) and **invoices** (`/invoice/<id>`) with line items, email and print.
- **Apps & API**: REST API with API keys, HMAC-signed webhooks with retries, return URLs, in-app API docs.
- **Dashboard & reports**: money in today / 7 / 30 days, per day, per wallet and source, unmatched SMS, CSV export, and a daily summary email.
- **Team**: admins and staff, media library, settings.

## Requirements
- Node 22 (`nvm use`), Yarn 4 (`corepack enable`)
- Docker (Postgres, a local S3 and a mail inbox for development)

## Start
```bash
cp .env.example .env          # then set SESSION_SECRET, CRON_SECRET and SEED_ADMIN_*
docker compose up -d          # Postgres :5437, S3 :9437, Mailpit :1037 (inbox http://localhost:8037)
yarn install
yarn db:deploy && yarn db:seed
yarn dev                      # http://localhost:5173
```

Log in at `/login` with `SEED_ADMIN_PHONE` and `SEED_ADMIN_PASSWORD`. Background jobs run when something calls `/api/cron/run`; locally:

```bash
curl -H "Authorization: Bearer $(grep '^CRON_SECRET=' .env | cut -d'"' -f2)" http://localhost:5173/api/cron/run
```

## Scripts
| Command | What it does |
| --- | --- |
| `yarn dev` | Dev server |
| `yarn typecheck` | Route types + TypeScript |
| `yarn build` | Production build |
| `yarn start` | Serve the production build (`PORT`, default 3000) |
| `yarn db:migrate` / `yarn db:deploy` | Create / apply migrations |
| `yarn db:seed` | First admin (never overwrites) |
| `yarn db:studio` | Browse the database |

Production runs either in Docker on your own server (GitHub Actions, blue/green switch on every push) or on Vercel (a second workflow). Both start on every push to `main`; each runs only when its own settings exist, so the one you don't set up skips itself. Settings, both setups and the launch checklist: [DEPLOYMENT.md](DEPLOYMENT.md).
