---
version: beta
name: Lenden-design-system
description: Rickshaw Enamel. Lenden (লেনদেন) reads like Dhaka's most painted vehicle carrying money - a lacquer-black shell banded with the wallet providers' own enamel colours, signboard Bangla lettering (Anek Bangla, condensed) for the numbers that matter, chrome-yellow for today's money, and calm light work areas for scanning. Bangla is the default language.

colors:
  primary: "#0F766E"
  primary-active: "#0B5C56"
  primary-disabled: "#C5DDDA"
  primary-soft: "#E0F0EE"
  ink: "#0F1F1C"
  body: "#33403C"
  body-strong: "#1E2B28"
  muted: "#5D6A66"
  muted-soft: "#7C8783"
  hairline: "#E3E1D8"
  hairline-soft: "#EEECE5"
  canvas: "#FFFFFF"
  white: "#FFFFFF"
  surface-soft: "#F7F6F2"
  surface-card: "#EFEDE6"
  surface-dark: "#0F1F1C"
  surface-dark-elevated: "#1B302B"
  surface-dark-soft: "#152824"
  on-primary: "#FFFFFF"
  on-dark: "#F1EFE8"
  on-dark-soft: "#A3B0AB"
  accent: "#F4B400"
  accent-ink: "#7A5600"
  accent-soft: "#FDF3D6"
  warning: "#D97706"
  warning-ink: "#92400E"
  warning-soft: "#FEF3C7"
  success: "#12733A"
  success-soft: "#DCF2E3"
  error: "#D7263D"
  error-soft: "#FCE8EA"
  provider-bkash: "#E2136E"
  provider-nagad: "#EC1C24"
  provider-rocket: "#8C3494"
  provider-upay: "#FFC20E"
  provider-cellfin: "#0B7A3E"
  provider-tap: "#5B2D90"
  provider-okwallet: "#0077C8"
  provider-ipay: "#0E8C87"
  provider-pathaopay: "#C8102E"

typography:
  display-xl: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 72px, fontWeight: 800, fontStretch: 75%, lineHeight: 1, letterSpacing: -0.02em, fontVariantNumeric: tabular-nums }
  display-lg: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 44px, fontWeight: 800, fontStretch: 78%, lineHeight: 1.1, letterSpacing: -0.015em }
  display-md: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 34px, fontWeight: 800, fontStretch: 78%, lineHeight: 1.15, letterSpacing: -0.01em }
  display-sm: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 28px, fontWeight: 800, fontStretch: 80%, lineHeight: 1.2, letterSpacing: -0.005em }
  title-lg: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 21px, fontWeight: 700, fontStretch: 88%, lineHeight: 1.35 }
  title-md: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 18px, fontWeight: 700, fontStretch: 90%, lineHeight: 1.45 }
  title-sm: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 16px, fontWeight: 700, lineHeight: 1.45 }
  body-md: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 16px, fontWeight: 400, lineHeight: 1.6 }
  body-sm: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 14.5px, fontWeight: 400, lineHeight: 1.55 }
  caption: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 13px, fontWeight: 500, lineHeight: 1.45 }
  caption-uppercase: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 12px, fontWeight: 700, lineHeight: 1.45, letterSpacing: 0.08em, textTransform: uppercase }
  amount: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 30px, fontWeight: 800, fontStretch: 78%, lineHeight: 1.1, letterSpacing: -0.01em, fontVariantNumeric: tabular-nums }
  code: { fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontSize: 13px, fontWeight: 500, lineHeight: 1.5 }
  button: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 15px, fontWeight: 700, lineHeight: 1 }
  nav-link: { fontFamily: "'Anek Bangla', 'Hind Siliguri', sans-serif", fontSize: 15px, fontWeight: 500, lineHeight: 1.45 }

rounded: { xs: 4px, md: 10px, lg: 14px, xl: 18px, pill: 9999px, full: 9999px }

spacing: { xxs: 4px, xs: 8px, sm: 12px, md: 16px, lg: 24px, xl: 32px, xxl: 48px }

shadows:
  subtle: "0 1px 2px color-mix(in srgb, var(--color-ink) 6%, transparent), 0 1px 3px color-mix(in srgb, var(--color-ink) 4%, transparent)"
  raised: "0 12px 32px -8px color-mix(in srgb, var(--color-ink) 18%, transparent), 0 2px 6px color-mix(in srgb, var(--color-ink) 6%, transparent)"

layout:
  content-width: 1200px
---

# Lenden design system

## Principles
- **Money first.** Today's money is the loudest thing on the panel: `text-display-xl` in `accent` (chrome yellow) on the lacquer hero. Other amounts use `text-amount` or condensed titles with tabular figures; transaction IDs, API keys and wallet numbers use `text-code`. Never show a TrxID in the body font.
- **Lacquer shell, light work.** The rail, the dashboard hero and the sign-in brand panel are `surface-dark` lacquer; everything people scan (tables, forms, panels) is white `canvas` on the `surface-soft` ground with `hairline` borders.
- **The stripe is the signature.** `bg-stripe` is seven equal hard bands of the providers' enamel colours, left to right `provider-bkash`, `provider-nagad`, `provider-rocket`, `provider-upay`, `provider-cellfin`, `provider-okwallet`, `provider-ipay`. It runs 10px along the top of the rail and 6px everywhere else: along the top of public, auth and invoice pages and email headers, and along the foot of lacquer cards (dashboard hero, order ticket, paid receipt header, payment-link header, pairing QR card). It is never used as decoration anywhere else.
- **One action colour.** `primary` (teal, white-label swappable) marks the main action. `accent` is reserved for today's money, the active nav mark and the active checkout step.
- **Status has a shape.** Pills carry a leading dot and a shape as well as a colour (`tone` in `app/components/admin/ui.tsx`): `ok` solid `success` with white text = done/healthy; `wait` dashed `accent-ink` border at 50% on `accent-soft` with `accent-ink` text = waiting on someone; `act` solid `accent` with `ink` text = needs your action (payment under review); `lapsed` dotted `muted-soft` border, `muted` text, dimmed dot = expired/draft; `struck` `hairline` border, `muted` struck-through text = cancelled/void; `bad` `error` on `error-soft` = failed; `quiet` `body` on `surface-card` = refunded; `off` `hairline` border with a hollow ring dot = inactive. Roles: Admin is `on-dark` on `ink` with an `accent` dot, Staff `ink` on `surface-card`. Colour is never the only signal.
- **Bangla first.** Anek Bangla covers Bangla and Latin in one family; condensed widths (`font-stretch` 75-90%) carry display and titles like signboard lettering, normal width carries body text. The three largest display steps shrink below 768px: `display-xl` 52px, `display-lg` 34px, `display-md` 28px.

## Colour roles
| Role | Token |
| --- | --- |
| Page background (admin, payer pages) | `surface-soft` |
| Cards, inputs, tables | `canvas` + `hairline`, `shadow-subtle` |
| Table header row | `surface-soft` at 70%, `muted` caption text |
| Primary button | `primary` / `on-primary`, hover `primary-active` |
| Rail, dashboard hero, sign-in brand panel | `surface-dark`; rail active item `surface-dark-elevated` with a 3px `accent` inset bar and `accent` icon |
| Today's money, active checkout step | `accent` (on lacquer only) |
| Waiting on someone (status pills, checkout waiting state) | `accent-ink` on `accent-soft` |
| Needs attention / nearly full / missing setup (dashboard alerts, a limit past 80%, "no wallet", "no key") | `warning-ink` on `warning-soft`, bars `warning`; like `success` and `error` it never follows the branding |
| Nav count badge | `error` / `white` |
| Paid / healthy | solid `success` with white text (pills); `success-soft` for notices |
| Failed / delete / limit reached | `error`, soft background `error-soft` |
| Links inside text | `primary` |
| Selection | `accent` with `ink` text |
| Focus outline (keyboard) | 2px `primary`, 2px offset |
| Wallet provider badge | `provider-bkash`, `provider-nagad`, `provider-rocket`, `provider-cellfin`, `provider-tap`, `provider-okwallet`, `provider-ipay`, `provider-pathaopay` (white text), `provider-upay` (ink text) |

## Components
- **Buttons:** 48px (auth, payer pages) or 40px/36px (admin), `rounded-md`, `text-button` (36px admin buttons use `text-caption` semibold); primary has `shadow-subtle`. Variants: primary (`primary`, hover `primary-active`, disabled `primary-disabled` with `muted` text and no shadow), secondary (`canvas` + `hairline`, hover border `ink` at 25%), dark (`surface-dark` / `on-dark`, hover `surface-dark-elevated`), text (underline on hover), danger (`error` outline that fills `error` on hover, for delete).
- **Inputs:** 48px auth and payer pages / 40px admin, `rounded-md`, `canvas`, `hairline` border (hover `ink` at 25%, `error` when invalid), focus border `primary` plus a 3px ring `primary` at 20% alpha; labels `text-caption` in `body-strong` (semibold on auth and payment-link forms); hints `muted`, errors `error`. The TrxID field is 56px, `text-code` at 18px, uppercase.
- **Pills:** `rounded-pill`, `text-caption` semibold, 10px x 2px padding, with a leading 6px dot in the text colour; tone from `tone` (shape + colour, see Principles).
- **Tables:** inside a `canvas` card with `hairline` border, `rounded-xl` and `shadow-subtle`; scroll sideways inside the card (640px minimum unless `compact`); header cells `text-caption` semibold `muted` on `surface-soft` at 70%; rows split by `hairline-soft` and highlight `surface-soft` at 60% on hover.
- **Panels:** `canvas`, `hairline` border, `rounded-xl`, `shadow-subtle`, `lg` padding, `text-title-md` title.
- **Daily chart:** light (primary bars) in panels; `dark` on the lacquer hero, past days `on-dark-soft` at 45%, today `accent`. Bars are at most 24px wide with a 4px (`rounded-xs`) top and 2px gaps; gridlines `hairline-soft` (`surface-dark-elevated` on lacquer). Hovering or focusing a day dims the others to 40% and shows a tooltip (`surface-dark` on light, `canvas` on lacquer, `shadow-raised`). Axis labels use compact Indian grouping: 2,500 · 10K · 1.5L in English, ২,৫০০ · ১০ হা · ১.৫ লা in Bangla.
- **Limit bar:** today vs the wallet's daily limit, 6px pill on a `surface-card` track, fills and never overflows: `primary`, `accent` from 80%, `error` when full.
- **Provider badge:** a `rounded-md` square in the provider colour with the provider initial in extra-bold, used wherever a wallet is named. Never use provider logos we have no rights to; a wallet may carry its own uploaded logo instead.
- **Online dot:** 8px `success` dot for an online device, `muted-soft` when offline.
- **Toast:** `surface-dark` card, `rounded-lg`, at the bottom centre, `shadow-raised`; success icon `primary-disabled`, other icons `accent`.

## Brand
- **Mark:** a chrome-yellow "L" whose foot is an arrow (money moving) and a porcelain coin, on a lacquer tile with 16/64 corner radius and a four-band provider stripe (bKash pink, chrome yellow, iPay teal, Rocket purple) along its foot (`LendenMark` in `app/components/brand/Brand.tsx`, `public/favicon.svg`, PNG icons `public/icons/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` rendered from the SVG, kept off the paths browsers request on their own). Keep all of them in step when the mark changes.
- **Logo:** the mark + product name in Anek Bangla 800 at 80% width, 23px (`BrandLogo`); `ink` on light backgrounds, `on-dark` on lacquer.
- **White-label (Settings → Branding):** product name (and a Bangla one), square icon, wide logos for light and dark backgrounds and a primary colour replace Lenden's own everywhere: panel, payer pages, emails, alerts, page titles, favicon and the web manifest. Once anything is set nothing of Lenden's shows: without an icon the mark is a monogram of the name (`MonogramMark`, favicon `/brand-icon.svg`), and every Lenden colour token comes from the brand colour, or a neutral graphite (`brandPalette()`): primary and its shades, ink, the lacquer surfaces in the brand's hue, an accent in its hue that stays readable on them, and greys tinted to it. The colour must reach 4.5:1 under white text and as link text on `surface-soft`, and branding needs a name. The provider stripe, `success`, `warning` and `error` stay. Payer pages still show the owner's business name and logo at the top.

## Layout
- Admin: 248px lacquer rail (10px stripe on top) + content with `md` (mobile) / `xl` (desktop) padding. Rail items are 40px `text-nav-link`, groups split by a `surface-dark-elevated` rule, the signed-in user sits at the foot on `surface-dark-soft` with an `accent` initial. Below `lg` the rail becomes a 264px drawer over a `surface-dark` 70% scrim. The top bar is 56px, sticky, `surface-soft` at 90% with blur and a `hairline` foot; language switch and sign-out are 36px `canvas` pill buttons.
- `container-content`: 1200px max, `md` side padding, `lg` from 768px.
- Every section and card on a page shares one width; no narrower wrappers.
- Public pages (checkout, links, invoices) center a single column (32rem; 48rem for wide pages) on `surface-soft` under the `bg-stripe` top band; the 64px header shows the owner's logo (or their initial in `accent` on a lacquer tile) and name in `text-title-lg`.

## Admin lists and detail
- **List tabs:** status/type tabs sit on a hairline under the header, underlined in `ink` when active (`tabsNav` / `tabClass`), scrolling sideways on small screens.
- **Status pills** always come from the shared `tone` map, never per-page colours.
- **Page titles:** `text-display-sm` (`PageHeader`).
- **Payment record:** the amount is the page title, painted in `text-display-lg` (`PageHeader amount`).
- **Recent payments on phones:** stacked rows (badge, description and time, amount) instead of the table.
- **Pager:** 36px square `hairline` chevron icon buttons with accessible labels around the page count ("2 / 5" in the locale's digits), never arrow glyphs.
- **SMS proof:** the SMS that paid a payment shows as a lacquer message bubble (`rounded-lg`, `rounded-xs` top-left corner) with its received time.
- **Pairing QR:** framed on a lacquer card with the stripe along its foot.

## Payer pages
- **Order ticket (checkout):** a lacquer card with the amount due in `text-display-lg` `accent`, the description, fee lines and payment id in `on-dark-soft`, the countdown in a `surface-dark-elevated` pill, and the stripe along its foot. The white flow card (`shadow-raised`) sits under it.
- **Steps:** 28px circles; done = `primary` with a check, current = `accent` with a 4px `accent-soft` ring (the only step marker in yellow), upcoming = outlined `hairline`; connectors are 2px, `primary` once passed.
- **Method tiles:** white, `rounded-lg`, `shadow-subtle`, provider badge on top, lift 2px with `shadow-raised` on hover. Wallet and bank/QR methods switch with a segmented control (`surface-card` track, the chosen tab `canvas` with `shadow-subtle`).
- **Copy rows:** `hairline` on `surface-soft`, the number and amount to send in `text-display-sm`; an exact amount gets a 2px `accent` border on `accent-soft`.
- **Numbered steps:** 24px lacquer circles with the numeral in `accent`.
- **Waiting status:** dashed `accent-ink` border at 40% on `accent-soft` at 60%, a pulsing 12px `accent` dot (static under reduced motion). A payment under manual review shows a dashed `accent-ink` circle on `accent-soft`; expired or cancelled shows a `surface-card` circle.
- **Paid receipt:** lacquer header with a 64px `success` check (8px `success` ring at 25%) that lands once (`animate-stamp`, 520ms expo-out), the paid amount in `accent`, the stripe, then a perforated edge (two `surface-soft` notches and a dashed rule) above the receipt rows.
- **Payment link:** lacquer header (title, description, fixed amount in `accent`, stripe) above the white form.
- **Invoice:** a white printable document with the stripe on top and a 2px `ink` rule above the total (`text-display-sm`); a paid or void invoice carries a stamp (2px `success` or `error` border, uppercase, turned 3 degrees). An open invoice ends in a lacquer band with the total in `text-display-md` `accent` and the pay button (hidden in print).

## Android app
The companion app (React Native, `src/theme.ts` and `src/components/ui.tsx`) uses the same tokens; keep both in step.
- **Colours:** the same hex values as `colors` above, in camelCase (`surface-dark` is `dark`, `surface-dark-elevated` `darkElevated`, `surface-dark-soft` `darkSoft`). Provider colours appear only in the stripe.
- **Fonts:** bundled files, the same faces as the web: Anek Bangla Regular, SemiBold, Bold and Condensed ExtraBold, and JetBrains Mono Medium. Android ignores `fontWeight` on custom families, so every style picks a family instead and never sets a weight. Condensed ExtraBold carries titles, the brand name and painted figures (the web `text-display-*`).
- **Type:** h1 30/38 and h2 19/26 condensed extra-bold `ink`; body 15/23 regular `body`; caption 13/20 regular `muted`; label 13 bold `body-strong`; code 13 mono; button 15 bold.
- **Spacing and radius:** `xxs` 4 to `xl` 32 as on the web; radius `xs` 4, `md` 10, `lg` 14, `xl` 18, pill.
- **Shadows:** `subtle` (elevation 1) and `raised` (elevation 4) approximate the web `shadow-subtle` and `shadow-raised`.
- **Stripe:** `Stripe`, the seven bands in the web order, 6px by default, at the foot of the dark hero card and the setup card.
- **Cards:** `canvas`, `hairline` border, radius `xl`, `md` padding, `subtle` shadow. The dark hero card is `surface-dark` with `raised` and the stripe along its foot; its counters sit on `surface-dark-elevated` tiles (radius `lg`) in 52px condensed figures, today's count in `accent`.
- **Buttons:** at least 48px, radius `md`; primary `primary` (pressed `primary-active`), secondary `canvas` + `hairline`, danger `error` outline, on-dark `surface-dark-elevated` (pressed `surface-dark-soft`); 50% opacity when disabled or busy.
- **Pills:** radius pill, 1px border, a 6px dot, 12px bold text; green solid `success` with white text, amber dashed `accent-ink` on `accent-soft`, red plain `error` on `error-soft` (as the web `bad` tone), grey `muted` on `surface-card`.
- **Setup steps:** done `primary`, current `accent` with a 4px `accent-soft` ring, upcoming `canvas`, as on checkout.
- **Icons:** the check mark is drawn from two strokes; no text glyphs as icons.
