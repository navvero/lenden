# Security policy

Lenden confirms payments, so a bug that lets someone mark a payment paid, see another owner's data or reach the server's network matters a lot. Thank you for reporting it privately.

## Reporting a vulnerability
Use GitHub's private reporting: **Security → Report a vulnerability** on this repository. Please include:
- what an attacker can do and what they need (an API key, a staff account, nothing),
- steps or a small proof of concept against a local installation,
- the commit you tested.

Don't open a public issue, and don't test against installations you don't own.

## What to expect
We aim to reply within a few days, agree on a fix and a date with you, and credit you in the release notes if you wish.

## Supported versions
Only the latest commit on `main` receives fixes. Self-hosted installations should update regularly.

## Scope
In scope: this repository (the web app, its API, webhooks, the device API and the deployment scripts). The Android app is released through Google Play; report its issues the same way here.
