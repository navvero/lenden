---
version: 1
slug: "app-routes-admin-layout-tsx"
primary_target: "app/routes/admin/layout.tsx"
related_targets: ["app/routes/pay.tsx","app/routes/auth/login.tsx"]
---

# Lenden panel, checkout and payer pages

Scope: the whole web app (admin console, `/pay` checkout, `/l` links, `/invoice`, auth) and, by shared tokens, the Lenden Android app. Visitor mode: Operate (owner/team scanning money; payer completing one payment).

Audience and job: owner and staff watch money arrive and fix exceptions; payers send money from a wallet and need certainty it landed. Constraints: Bangla first, white-label primary colour (any colour with 4.5:1 on white), provider badges never use third-party logos.

Delivery: phase by phase with the owner's yes. Phase 1 tokens, mark, shell, auth and shared admin UI; Phase 2 checkout, links, invoices; Phase 3 every admin page; Phase 4 the Android app.

## Direction contract

THESIS: Money moving through Dhaka's most painted vehicle. The console refuses the white-card-plus-one-accent gateway default: a lacquer-black shell banded with the wallet providers' own enamel colours, signboard Bangla lettering for numbers that matter, and calm light work areas for scanning.

OWN-WORLD: Lacquer #0F1F1C rail and hero panels; work ground #F7F6F2, white cards on 1px #E3E1D8 hairlines; action teal #0F766E (white-label swappable); chrome yellow #F4B400 for the headline money figure and the reserved active-step mark; enamel red #D7263D for errors; provider colours form the hood-trim stripe band. Type: Anek Bangla (one family, Latin + Bangla), condensed widths (wdth 75-85) at weight 800 for amounts and titles, normal width for body; JetBrains Mono for TrxIDs and keys. Status pills carry shape: solid paid, dashed waiting, struck cancelled.

STORY: The owner opens the panel and reads today's total in big painted numerals first, then what needs attention, then wallets filling toward their limits, then recent payments. A payer sees one amount, one wallet, clear steps, and a paid moment that feels final.

FIRST VIEWPORT: 248px lacquer rail with a 10px provider stripe band on top, brand mark and nav (active item lacquer-elevated with a chrome-yellow inset bar, badges enamel red). Work area: greeting header with primary action top right; a lacquer hero card spanning two columns holding today's total (chrome yellow, condensed 800, ~76px), 7/30-day figures and the 14-day bars, with the stripe band along its bottom edge; an attention card; wallet plates with fixed-capacity limit bars; recent payments table.

FORM: Rickshaw Enamel, position 7 on the ordered list; seed:c0712bc2a36cc0ca. Raises: status by shape (emission-line rail), fixed-capacity limit bars (cassette j-card), one colour reserved for the active checkout step (orienteering map), one 1px hairline grid (design annual). Signature move: the provider stripe band (rail top, hero edge, checkout header) and painted-numeral amounts.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
