# Deploying Lenden

Lenden runs on **Vercel** as one Node function plus static files, using the `@vercel/react-router` preset. GitHub Actions deploys it on every push to `master` (`.github/workflows/vercel.yml`), or by hand from the Actions tab.

## 1. What runs where

| Piece | Where |
|---|---|
| Web app | Vercel project (Node 22 function, static assets on Vercel's CDN) |
| PostgreSQL | A managed Postgres with a connection pooler (Supabase, Neon, …), in Singapore or as close to Bangladesh as the provider allows |
| Media (logos and other uploads) | An S3-compatible bucket (AWS S3, Cloudflare R2, DigitalOcean Spaces, …) |
| Email | Any SMTP provider on port 587 (STARTTLS) or 465 (TLS). Port 25 is blocked on Vercel |

## 2. Database

Create a Postgres 16+ database and note two connection strings:

- **Pooled** (`DATABASE_URL`): used by the app at runtime.
- **Direct** (`DATABASE_DIRECT_URL`): used by the workflow for migrations and the seed.

## 3. Vercel project

1. Create a project in Vercel. It can stay unconnected to Git; the workflow deploys prebuilt output.
2. **Settings → Functions → Function Region**: Singapore (`sin1`), next to the database.
3. **Settings → Domains**: add your domain (for example `pay.example.com`).
4. Note the project id and team (org) id from **Settings → General**, and create a token in **Account Settings → Tokens**.

## 4. GitHub settings

**Settings → Environments → New environment `production`**, then add:

**Secrets**

| Name | Value |
|---|---|
| `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` | From step 3 |
| `VERCEL_USER_EMAIL` | Email of the Vercel account that owns the token |
| `DATABASE_URL` | Pooled connection string |
| `DATABASE_DIRECT_URL` | Direct connection string |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `SEED_ADMIN_PHONE`, `SEED_ADMIN_PASSWORD` | First admin (phone with country code, `+8801XXXXXXXXX`) |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Bucket key that can read, write and delete |
| `SMTP_USER`, `SMTP_PASS` | SMTP login |
| `CRON_SECRET` | `openssl rand -hex 24`; Vercel Cron sends it to `/api/cron/run` |

**Variables**

| Name | Value |
|---|---|
| `SITE_URL` | `https://pay.example.com` (emails and links) |
| `SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL` | First admin's name and email (email enables password reset) |
| `S3_PROVIDER` | `aws_s3`, `cloudflare_r2`, `digitalocean`, `supabase`, `backblaze`, `minio` or `custom` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | The bucket. `S3_ENDPOINT` is empty for AWS S3 |
| `S3_PUBLIC_URL` | Public base URL for files (required for R2) |
| `S3_FOLDER`, `S3_PUBLIC_ACL` | Key prefix; `S3_PUBLIC_ACL=true` only for buckets that use ACLs |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | SMTP server |
| `MAIL_FROM_NAME`, `MAIL_FROM_EMAIL` | Sender; email stays off until `MAIL_FROM_EMAIL` is set |
| `ADMIN_NOTIFY_EMAIL` | Where owner notifications go; falls back to the email in Admin → Settings |

## 5. Background jobs

`vercel.json` runs `GET /api/cron/run` every 5 minutes: it expires payments (and sends their webhooks), retries failed webhooks and emails you when a paired phone goes quiet. Vercel's Hobby plan only runs crons once a day; on Hobby, call the URL every 5 minutes from any outside scheduler (cron-job.org, a server's crontab, …) with the header `Authorization: Bearer <CRON_SECRET>`:

```bash
curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://pay.example.com/api/cron/run
```

## 6. First deploy

1. **Actions → CI-VERCEL-PRODUCTION → Run workflow** with **Run the seed** ticked. It creates the first admin.
2. After that, every push to `master` deploys (migrations first).

## 7. Health check

`GET /api/health` answers `{ "ok": true }` (200) when the app and database respond, `503` otherwise. Point an uptime monitor at it.

## 8. The wallet phone

1. Build the Android app from its own repository (`yarn android:build:release` with your release key; see its README) and install it on the phone that holds the wallet SIMs.
2. Admin → **Devices → Add device → Show QR code**, then scan it in the app.
3. Admin → **Wallets**: pick that phone as each wallet's device.
4. Keep the phone charged and online. If it stops checking in for 30 minutes you get an email, and the dashboard shows it as offline.

## 9. Launch checklist

- [ ] `SITE_URL` is the real `https://` address (checkout links, emails, QR codes and webhooks use it).
- [ ] `SESSION_SECRET` and `CRON_SECRET` are long random values, different from development.
- [ ] Cron calls `/api/cron/run` every 5 minutes (Vercel Pro, or an outside scheduler on Hobby).
- [ ] SMTP works: Admin → Team → add yourself with an email, or use "Forgot password" once.
- [ ] Admin → Settings: business name, logo, notification email, support phone.
- [ ] At least one wallet with checkout instructions, and its phone paired and online.
- [ ] A real test: request ৳10, pay it from another number, and watch it turn paid.
- [ ] For each website: Admin → Apps & API → add the app, copy the API key and webhook secret into the site, and send a test webhook.
- [ ] Change the first admin's password after the first login.
