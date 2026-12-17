# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

The Lenden app (separate repository, React Native, Android only) is the companion SMS forwarder. It shares this product's visual system and must stay in step with it.

## Users
- **Owner and team (STAFF, ADMIN):** one business owner and a few helpers who run their own payment collection. They watch money arrive, match missed SMS, review bank/QR proofs, issue links and invoices, and manage wallets, phones and the sites that use the API. Daily, often on a phone, often in Bangla.
- **Payers:** customers of the owner's sites in Bangladesh, sent to a hosted checkout, a payment link or an invoice. They pay from bKash, Nagad, Rocket and other mobile wallets (or bank/Bangla QR) and type a TrxID or their number. Usually on a mid-range Android phone, once, under some anxiety about whether the money landed.

## Product Purpose
Lenden turns the owner's personal or agent mobile-wallet numbers into a payment gateway: the Lenden app forwards incoming-money SMS, Lenden matches TrxID, amount or payer number, and notifies the owner's sites through a REST API and signed webhooks (WooCommerce stores through the Lenden plugin). Success: a payer pays and sees a clear "paid" within seconds, and the owner trusts every taka is accounted for without opening the wallet app.

## Positioning
A self-hosted, single-owner payment aggregator for Bangladeshi mobile wallets: no merchant account, no SaaS fees, the owner's own SIMs and server. It must look and feel as credible as a commercial gateway to the payer, while the console is the owner's private money desk.

## Operating Context
- Payer flow: site → `/pay/<id>` (pick wallet or bank/QR → send money → TrxID / number / proof → live status → redirect), `/l/<slug>` links, `/invoice/<id>`.
- Team flow: admin panel (dashboard, payments, SMS inbox, wallets, phones, methods, apps/API keys/webhooks, links, invoices, customers, reports, media, team, settings) on desktop and phone.
- Android phone with the Lenden app paired by QR, running in the background.

## Capabilities and Constraints
- Bangla default (`/`), English at `/en`; every string from locale files; Bangla digits and day-period words.
- BDT only. Nine wallet providers shown with neutral provider badges (provider colour + initial), never third-party logos.
- White-label: owner sets product name, icon, logos and primary colour in Settings; the design must accept any primary colour that reaches 4.5:1 with white.
- Every page is private (noindex). Stack: React Router v8, Tailwind v4 tokens in `app/styles/tokens.css`.

## Brand Commitments
- Name: Lenden / লেনদেন. The owner confirmed (2026-12-15) that the visual identity, colour and mark may be replaced entirely in the redesign.
- "Lenden app" stays the Android app's name; API headers `X-Lenden-*` stay.

## Evidence on Hand
No testimonials, customer counts, uptime figures or processing volumes exist; never invent them. Real data is whatever the owner's own payments and SMS hold.

## Product Principles
1. The payer must always know where their money is: amount, where to send, and status are never ambiguous.
2. Look as trustworthy as a commercial gateway without claiming to be one.
3. The console is for scanning money fast: amounts, TrxIDs and states first.
4. Bangla first; English is equal, never an afterthought.
5. One system across checkout, console and the Lenden app.

## Accessibility & Inclusion
WCAG AA contrast, including with the owner's white-label colour. Large tap targets on checkout (mid-range phones, one hand).
