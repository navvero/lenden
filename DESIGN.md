---
version: alpha
name: Lenden-design-system
description: A calm, trustworthy money console for Lenden (লেনদেন), a self-hosted payment automation app. White canvas, ink text and one taka-green action colour; the dark sidebar frames the admin, and amounts and transaction IDs get their own type. Bangla is the default language, so every font choice falls back to Hind Siliguri for Bangla script.

colors:
  primary: "#12805C"
  primary-active: "#0B6347"
  primary-disabled: "#CFE3DA"
  primary-soft: "#E3F2EC"
  ink: "#0E1A16"
  body: "#33413C"
  body-strong: "#1D2A25"
  muted: "#5E6B66"
  muted-soft: "#85918C"
  hairline: "#DDE4E0"
  hairline-soft: "#E9EEEB"
  canvas: "#FFFFFF"
  surface-soft: "#F4F7F5"
  surface-card: "#EAF0ED"
  surface-dark: "#0E1A16"
  surface-dark-elevated: "#1C2C26"
  surface-dark-soft: "#15231E"
  on-primary: "#FFFFFF"
  on-dark: "#F2F6F4"
  on-dark-soft: "#9FB0A9"
  accent: "#E0A526"
  accent-soft: "#FBF1DA"
  success: "#1F8A4C"
  error: "#C2362B"
  error-soft: "#FBE9E7"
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
  display-lg: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 40px, fontWeight: 700, lineHeight: 1.2, letterSpacing: -0.02em }
  display-md: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 30px, fontWeight: 700, lineHeight: 1.25, letterSpacing: -0.015em }
  display-sm: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 24px, fontWeight: 700, lineHeight: 1.3, letterSpacing: -0.01em }
  title-lg: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 20px, fontWeight: 700, lineHeight: 1.4 }
  title-md: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 17px, fontWeight: 700, lineHeight: 1.5 }
  title-sm: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 15px, fontWeight: 700, lineHeight: 1.5 }
  body-md: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 16px, fontWeight: 400, lineHeight: 1.65 }
  body-sm: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 14px, fontWeight: 400, lineHeight: 1.6 }
  caption: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 13px, fontWeight: 500, lineHeight: 1.5 }
  caption-uppercase: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 12px, fontWeight: 700, lineHeight: 1.5, letterSpacing: 0.08em }
  amount: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 28px, fontWeight: 800, lineHeight: 1.2, letterSpacing: -0.02em, fontVariantNumeric: tabular-nums }
  code: { fontFamily: "'JetBrains Mono', ui-monospace, monospace", fontSize: 13px, fontWeight: 500, lineHeight: 1.5 }
  button: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 14px, fontWeight: 700, lineHeight: 1 }
  nav-link: { fontFamily: "Manrope, 'Hind Siliguri', sans-serif", fontSize: 14px, fontWeight: 600, lineHeight: 1.5 }

rounded: { xs: 4px, md: 8px, lg: 12px, xl: 16px, pill: 9999px, full: 9999px }

spacing: { xxs: 4px, xs: 8px, sm: 12px, md: 16px, lg: 24px, xl: 32px, xxl: 48px }

shadows:
  subtle: "0 1px 2px rgba(14, 26, 22, 0.06), 0 1px 3px rgba(14, 26, 22, 0.04)"
  raised: "0 8px 24px rgba(14, 26, 22, 0.08)"

layout:
  content-width: 1200px
---

# Lenden design system

## Principles
- **Money first.** Amounts use `text-amount` (tabular figures); transaction IDs, API keys and wallet numbers use `text-code`. Never show a TrxID in the body font.
- **One action colour.** `primary` (taka green) marks the main action on a screen and paid/success states that need emphasis. Everything else is ink on white.
- **Quiet chrome.** White `canvas` cards with `hairline` borders on a `surface-soft` page; the admin sidebar is `surface-dark`.
- **Bangla first.** Manrope covers Latin; Bangla falls back to Hind Siliguri at the same sizes.

## Colour roles
| Role | Token |
| --- | --- |
| Page background (admin) | `surface-soft` |
| Cards, inputs, tables | `canvas` + `hairline` |
| Primary button, active nav badge | `primary` / `on-primary` |
| Selected tab, admin role pill | `ink` / `on-dark` |
| Sidebar | `surface-dark`, active item `surface-dark-elevated` |
| Pending / needs attention | `accent` on `accent-soft` |
| Paid / healthy | `success` |
| Failed / delete | `error`, soft background `error-soft` |
| Links inside text | `primary` |
| Wallet provider badge | `provider-bkash`, `provider-nagad`, `provider-rocket`, `provider-cellfin`, `provider-tap`, `provider-okwallet`, `provider-ipay`, `provider-pathaopay` (white text), `provider-upay` (ink text) |

## Components
- **Buttons:** 44px (forms) or 40px/36px (admin), `rounded-md`, `text-button`.
- **Inputs:** 44px auth / 40px admin, `hairline` border, focus ring `primary` at 25% alpha.
- **Pills:** `rounded-pill`, `text-caption`, tone from the status table above.
- **Tables:** inside a `canvas` card with `rounded-xl`, header row in `muted` caption text.
- **Provider badge:** a `rounded-md` square in the provider colour with the provider initial, used wherever a wallet is named. Never use provider logos we have no rights to; a wallet may carry its own uploaded logo instead.
- **Online dot:** 8px `success` dot for an online device, `muted-soft` when offline.
- **Toast:** `surface-dark` card at the bottom centre.

## Brand
- **Mark:** a white "L" whose foot is an arrow (money moving) with an `accent` coin, on a `primary` tile with 16/64 corner radius (`LendenMark` in `app/components/brand/Brand.tsx`, `public/favicon.svg`, PNG icons `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`). Keep all of them in step when the mark changes.
- **Logo:** the mark + product name in Manrope 800, 19px, -0.02em (`BrandLogo`); `ink` on light backgrounds, `on-dark` in the sidebar.
- **White-label (Settings → Branding):** product name (and a Bangla one), square icon, wide logos for light and dark backgrounds and a primary colour replace Lenden's own everywhere: panel, payer pages, emails, alerts, page titles, favicon and the web manifest. The colour swaps `primary`, `primary-active` (78% shade) and `primary-soft` (12% tint) on `<html>`; white text on it must reach 4.5:1 contrast, or it isn't saved. Payer pages still show the owner's business name and logo at the top.

## Layout
- Admin: 240px dark sidebar + content with `md` (mobile) / `xl` (desktop) padding.
- Every section and card on a page shares one width; no narrower wrappers.
- Public pages (checkout, links, invoices) center a single card on `surface-soft`.
