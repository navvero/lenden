# Lenden

[![CI](https://github.com/navvero/lenden/actions/workflows/ci.yml/badge.svg)](https://github.com/navvero/lenden/actions/workflows/ci.yml)
[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](LICENSE)

Self-hosted payment automation for one owner. Payers send money to your own bKash, Nagad, Rocket, Upay, CellFin, Tap, OK Wallet, iPay or Pathao Pay wallet (personal, agent or merchant number) and enter the TrxID; an Android phone with the wallet SIM forwards the money-received SMS, and Lenden matches TrxID + amount, marks the payment paid and tells your website. Bangla at `/`, English at `/en`.

## Walkthrough
https://github.com/user-attachments/assets/92971600-2dac-4b03-a778-ab04c8b3e2e0

A 3-minute tour in Bangla: set up the panel, add a wallet, pair the phone, take a payment through a payment link (the SMS arrives and the checkout turns paid on its own), then the API, the WooCommerce plugin, the Shopify app, invoices, reports and branding. Everything in it is demo data, and the Shopify store screens are a mock-up. The video is also in the repository: [docs/media/walkthrough.mp4](docs/media/walkthrough.mp4).

## How it works
1. You run this web app on your own server (Docker) or on Vercel, with your own PostgreSQL database.
2. You install the **Lenden Android app** ([source](https://github.com/navvero/lenden-app)) from [Google Play](https://play.google.com/store/apps/details?id=com.navvero.lenden) on the phone that holds your wallet SIM and pair it with a QR code from the panel (Devices → Add device).
3. The phone forwards only SMS from the listed senders (the wallets, plus your bank's for dynamic Bangla QR); Lenden keeps the money-received ones. Lenden reads the amount and TrxID, matches them to open payments, marks them paid, emails you and calls your website's webhook.

## What's inside
- **Checkout** (`/pay/<id>`): choose a wallet, send money, enter the TrxID; paid the moment the SMS matches (even if the SMS arrives later).
- **Verification** (per wallet): payers just give the number they send from and the SMS confirms it (no TrxID), plus an optional balance check that holds fake SMS, smart verification that pays before a late SMS within limits, and exact amounts (the price itself, or a few poisha more when another payer holds it) so payers needn't type a TrxID.
- **Bank transfer & Bangla QR**: payers pay to your bank account or QR code, fill in your own fields and upload proof; you approve or reject it. A Bangla QR can also be **dynamic**: each payer gets a QR with their exact amount filled in and locked (any bank or wallet app scans it), and the received-money SMS of your account marks the payment paid, with no proof or review.
- **Fees, refunds & customers**: optional fixed/percentage fees per wallet or method, full or partial refunds, and a customer list built from payments with CSV import/export.
- **Alerts & reminders**: owner alerts in Telegram, Discord or Slack, questions on payment links, your own branding (name, icon, logos, colour) across the whole site, and automatic invoice reminders.
- **Wallets & phones**: your wallet numbers with checkout instructions, limits and an optional QR; Android phones paired by QR code (the Lenden Android app on Google Play).
- **SMS inbox**: every money-received SMS (wallets and dynamic Bangla QR accounts), read into amount, TrxID and payer; match by hand when a payer typed the wrong TrxID.
- **Payments**: request a payment by hand, see every payment's history, cancel, or mark paid without SMS.
- **Payment links** (`/l/<name>`) and **invoices** (`/invoice/<id>`) with line items, email and print.
- **Apps & API**: REST API with API keys, HMAC-signed webhooks with retries, return URLs, in-app API docs.
- **WooCommerce and Shopify**: take payments in a WooCommerce or Shopify store without writing code (see below).
- **Dashboard & reports**: money in today / 7 / 30 days, per day, per wallet and source, unmatched SMS, CSV export, and a daily summary email.
- **Team**: admins and staff, media library, settings.

## WooCommerce
The [Lenden for WooCommerce](https://github.com/navvero/lenden-woocommerce) plugin adds Lenden as a payment method to a WooCommerce store: the buyer is sent to your checkout for the order total, and the order is marked paid when the webhook arrives (or when the buyer comes back, if the webhook is late). Expired, cancelled and refunded payments update the order too. It works with the block and the classic checkout.

1. Download the plugin from your panel (Apps → WooCommerce plugin) or from the plugin's [latest release](https://github.com/navvero/lenden-woocommerce/releases/latest), and upload it in WordPress: Plugins → Add New → Upload Plugin.
2. In Lenden, add an app for the store under Apps and create its API key.
3. In WooCommerce → Settings → Payments → Lenden, enter your Lenden address, the API key and the webhook secret.
4. Paste the webhook URL that page shows into the app in Lenden and send a test webhook. The store's currency must be Taka (BDT).

## Shopify
[Lenden for Shopify](https://github.com/navvero/lenden-shopify) is an app you host yourself, next to Lenden. Shopify lets only its approved partners add gateways to the checkout, so the buyer places the order with a manual payment method and then presses **Pay now** on the thank-you page, the order status page or the payment link. The order is marked paid when the webhook arrives. Its [README](https://github.com/navvero/lenden-shopify#readme) has the setup, step by step.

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

## Contributing
Bug reports, SMS samples for new wordings and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first; [CLAUDE.md](CLAUDE.md) maps the codebase and its conventions, and [DESIGN.md](DESIGN.md) holds the design tokens. Report security problems privately as described in [SECURITY.md](SECURITY.md). Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Good to know
- Lenden reads the SMS your own wallet sends you; it doesn't connect to any wallet provider's systems. Using a personal number to take payments may be limited by your provider's terms, so check them, or use a merchant or agent number.
- bKash, Nagad, Rocket, Upay, CellFin, Tap, OK Wallet, iPay and Pathao Pay are trademarks of their owners. Lenden is an independent project, not affiliated with or endorsed by any of them, and shows no provider logos.
- Lenden comes with no warranty (see the license). Check payments in your wallet app before handing over anything valuable until you trust your setup.

## License
Copyright (C) 2026 Navvero.

Lenden is free software: you can redistribute it and/or modify it under the terms of the [GNU Affero General Public License v3](LICENSE). If you run a modified version for other people over a network, you must offer them its source code too.
