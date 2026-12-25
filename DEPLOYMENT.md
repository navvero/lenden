# Deploying Lenden

Lenden is one app that can run in two places. Pick one and point it at your database; never run both against the same database at once. Both workflows start on every push to `main`, but each runs only when its own settings exist (Docker: the `APP_NAME` and `PORT` variables; Vercel: `VC_SITE_URL`), so the one you don't set up skips itself.

| | Docker on your server | Vercel |
|---|---|---|
| Workflow | `.github/workflows/production.yml` ("Lenden Production Deployment") | `.github/workflows/vercel.yml` ("Lenden Vercel Production Deployment") |
| When it runs | Every push to `main`, or by hand | Every push to `main`, or by hand |
| Where the app runs | Blue/green containers on your Linux server, behind nginx | Vercel functions |
| Database | Reached from your server (same machine, or NetBird); never needs to be open to the internet | Open to the internet with TLS |
| Migrations | Each new container runs them when it starts | The workflow runs them from GitHub's runner |
| Background jobs | The container calls `/api/cron/run` every `CRON_INTERVAL_SECONDS` | cron-job.org calls it every 5 minutes |
| GitHub settings | Plain names (`DATABASE_URL`, …) | `VC_` prefix (`VC_DATABASE_URL`, …) |
| Cost | Your server | Hobby (free, non-commercial) or Pro ($20/month) |

Contents: [1. What you need](#1-what-you-need) · [2. Settings](#2-settings) · [3. Docker deployment](#3-docker-deployment) · [4. Vercel deployment](#4-vercel-deployment) · [5. PostgreSQL with SSL](#5-postgresql-with-ssl) · [6. The wallet phone](#6-the-wallet-phone) · [7. Launch checklist](#7-launch-checklist)

## 1. What you need

- **A domain on Cloudflare**, e.g. `pay.example.com`. It becomes `SITE_URL`: checkout links, emails, QR codes and webhooks all use it.
- **PostgreSQL 16+.** Create the database and its owner once:

  ```sql
  CREATE USER lenden WITH PASSWORD '<long random password>';
  CREATE DATABASE lenden OWNER lenden;
  ```

- **An S3-compatible bucket** (AWS S3, Cloudflare R2, DigitalOcean Spaces, Supabase, Backblaze B2, MinIO) for logos, media and payment proofs. Without one, uploads are off.
- **An SMTP account** on port 587 (STARTTLS) or 465 (TLS) for emails. Without one, email is off.
- Random secrets: `openssl rand -hex 32` for the session secret, `openssl rand -hex 24` for the cron secret.

## 2. Settings

Set them in GitHub: **Settings → Secrets and variables → Actions**. "Secret" values are hidden after saving; "variable" values stay readable. A value may not contain a single quote (`'`).

### 2.1 App settings (both deployments)

The same settings with two names: the Docker workflow reads the plain name, the Vercel workflow the `VC_` one, so the two never share values.

| Docker name | Vercel name | Type | Required? | What it is |
|---|---|---|---|---|
| `DATABASE_URL` | `VC_DATABASE_URL` | secret | **Required** | `postgresql://lenden:<password>@<host>:5432/lenden`. Docker: the address as seen from your server ([3.3](#33-database-connection)). Vercel: a public address with TLS ([4, step 1](#step-1-database)) |
| `SESSION_SECRET` | `VC_SESSION_SECRET` | secret | **Required** | Signs sign-in cookies. `openssl rand -hex 32`. Changing it signs everyone out |
| `SITE_URL` | `VC_SITE_URL` | variable | **Required** | `https://pay.example.com`, no trailing slash |
| `CRON_SECRET` | `VC_CRON_SECRET` | secret | **Required** | Protects `/api/cron/run`. `openssl rand -hex 24` |
| `SEED_ADMIN_PHONE` | `VC_SEED_ADMIN_PHONE` | variable | Only for the first deploy (`RUN_DB_SEED=true`) | First admin's phone, `+8801XXXXXXXXX` |
| `SEED_ADMIN_PASSWORD` | `VC_SEED_ADMIN_PASSWORD` | secret | Only for the first deploy | First admin's password; change it after signing in |
| `SEED_ADMIN_NAME` | `VC_SEED_ADMIN_NAME` | variable | Optional | First admin's name (default `Admin`) |
| `SEED_ADMIN_EMAIL` | `VC_SEED_ADMIN_EMAIL` | variable | Optional | First admin's email; enables password reset |
| `S3_BUCKET` | `VC_S3_BUCKET` | variable | Needed for uploads | Bucket name |
| `S3_ACCESS_KEY_ID` | `VC_S3_ACCESS_KEY_ID` | secret | Needed for uploads | Key that can read, write and delete in the bucket |
| `S3_SECRET_ACCESS_KEY` | `VC_S3_SECRET_ACCESS_KEY` | secret | Needed for uploads | Its secret |
| `S3_PROVIDER` | `VC_S3_PROVIDER` | variable | Optional | `aws_s3` (default), `cloudflare_r2`, `digitalocean`, `supabase`, `backblaze`, `minio` or `custom` |
| `S3_ENDPOINT` | `VC_S3_ENDPOINT` | variable | Needed for every provider except AWS | API endpoint, e.g. `https://<account>.r2.cloudflarestorage.com` |
| `S3_REGION` | `VC_S3_REGION` | variable | Optional | Default `us-east-1`; R2 uses `auto` |
| `S3_PUBLIC_URL` | `VC_S3_PUBLIC_URL` | variable | Needed for R2; optional otherwise | Public base URL of the files (CDN or custom domain) |
| `S3_FOLDER` | `VC_S3_FOLDER` | variable | Optional | Key prefix, e.g. `media` |
| `S3_PUBLIC_ACL` | `VC_S3_PUBLIC_ACL` | variable | Optional | `true` only for buckets that use ACLs (default `false`) |
| `SMTP_HOST` | `VC_SMTP_HOST` | variable | Needed for email | SMTP server |
| `MAIL_FROM_EMAIL` | `VC_MAIL_FROM_EMAIL` | variable | Needed for email | Sender address; email stays off until it is set |
| `SMTP_PORT` | `VC_SMTP_PORT` | variable | Optional | Default `587` |
| `SMTP_SECURE` | `VC_SMTP_SECURE` | variable | Optional | `true` for TLS from the start (port 465); default: `true` only on 465 |
| `SMTP_USER` | `VC_SMTP_USER` | secret | If the server needs a login | SMTP login |
| `SMTP_PASS` | `VC_SMTP_PASS` | secret | If the server needs a login | SMTP password |
| `MAIL_FROM_NAME` | `VC_MAIL_FROM_NAME` | variable | Optional | Sender name (default: the product name from Settings → Branding) |
| `ADMIN_NOTIFY_EMAIL` | `VC_ADMIN_NOTIFY_EMAIL` | variable | Optional | Where owner notifications go (default: the email in Admin → Settings) |
| `RUN_DB_MIGRATIONS` | `VC_RUN_DB_MIGRATIONS` | variable | Optional | `true` (default): apply migrations on deploy |
| `RUN_DB_SEED` | `VC_RUN_DB_SEED` | variable | Optional | `true` for the first deploy only (creates the first admin), then `false` (default) |

### 2.2 Docker only

| Name | Type | Required? | What it is |
|---|---|---|---|
| `HOST` | secret | **Required** | Server address for SSH |
| `HOST_USERNAME` | secret | **Required** | SSH user; must run `docker` without `sudo` |
| `HOST_PASSWORD` | secret | **Required** unless `HOST_SSH_KEY` is set | Its password |
| `HOST_SSH_KEY` | secret | Recommended | A private key the SSH user accepts (then the password can go) |
| `HOST_FINGERPRINT` | secret | Recommended | The server's SSH host key fingerprint (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub -E sha256` on the server, the `SHA256:…` part), so the workflow refuses a server that isn't yours |
| `APP_NAME` | variable | **Required** | Container and folder name, e.g. `lenden` |
| `PORT` | variable | **Required** | Port on `127.0.0.1` that the host nginx forwards to, e.g. `3000` (must be free) |
| `CRON_INTERVAL_SECONDS` | variable | Optional | How often the container runs background jobs (default `300`, `0` turns them off) |

### 2.3 Vercel only

| Name | Type | Required? | What it is |
|---|---|---|---|
| `VERCEL_TOKEN` | secret | **Required** | Vercel access token ([4, step 2](#step-2-vercel-project)) |
| `VERCEL_ORG_ID` | secret | **Required** | Team ID (`team_…`), or your user ID for a personal account |
| `VERCEL_PROJECT_ID` | secret | **Required** | The project's ID (`prj_…`) |
| `VERCEL_USER_EMAIL` | secret | **Required** | The email of your Vercel account. The workflow makes it the commit author, because Vercel refuses deployments whose commit author is not on the account |

A new app setting needs a line in `.env.example`, an entry in the **Generate .env** step of `production.yml` and in the **Inject env from GitHub Secrets** step of `vercel.yml` (read from the `VC_`-prefixed secret or variable).

## 3. Docker deployment

On every push to `main` (or **Actions → Lenden Production Deployment → Run workflow**):

1. **Build**: builds `Dockerfile.prod` and pushes it to the GitHub Container Registry (`ghcr.io/<owner>/<repo>:<commit>`).
2. **Prepare**: writes `.env` from the settings above (`scripts/write-deploy-env.py`, keys taken from `.env.example`) and copies it, `scripts/deploy-zero-downtime.sh` and `deploy/` to `~/deployed-services/<APP_NAME>/` on the server.
3. **Deploy**: over SSH, runs `scripts/deploy-zero-downtime.sh`, a blue/green switch with no downtime.

### 3.1 What runs where

```
Payer / your sites ──https──▶ Cloudflare ──https──▶ host nginx :443 (Cloudflare origin certificate)
                                                        │
                                                        ▼ 127.0.0.1:<PORT>
                                              <APP_NAME>-proxy (nginx container)
                                                        │
                                       <APP_NAME>-blue  or  <APP_NAME>-green (app container)
                                                        │
                                   PostgreSQL (this server, or another one over NetBird)
```

Each app container applies pending migrations, then serves on `PORT` and calls `/api/cron/run` every `CRON_INTERVAL_SECONDS`. The proxy container is published on `127.0.0.1` only, so the app is reachable only through the host's nginx.

### 3.2 Server

Ubuntu 22.04+ (or similar) with:

```bash
sudo apt install -y nginx curl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"     # log out and in again
mkdir -p ~/deployed-services
```

### 3.3 Database connection

`DATABASE_URL` is read inside the container, so `localhost` there means the container itself. The database never has to be open to the internet, and no `sslmode` is needed in the URL: the connection stays on this server or inside NetBird.

**PostgreSQL on the same server.** Use `host.docker.internal` (the deploy maps it to the server):

```
postgresql://lenden:<password>@host.docker.internal:5432/lenden
```

PostgreSQL must listen on the Docker bridge as well as localhost, and allow the Docker networks:

```bash
# postgresql.conf
listen_addresses = 'localhost,172.17.0.1'
# pg_hba.conf
host  lenden  lenden  172.16.0.0/12  scram-sha-256
```

If PostgreSQL itself runs in Docker, publish it on `127.0.0.1:5432` and `172.17.0.1:5432` instead, and keep its port closed to the internet.

**PostgreSQL on another server behind NetBird.** Join this server to the same NetBird network, then use the database server's NetBird IP:

```
postgresql://lenden:<password>@100.x.y.z:5432/lenden
```

- In the NetBird dashboard, add an access policy from this server's peer (or group) to the database server's peer on **TCP 5432**.
- On the database server, `pg_hba.conf` allows this server's NetBird IP: `host lenden lenden 100.x.y.z/32 scram-sha-256`.
- Check from the app server: `nc -zv 100.x.y.z 5432`. Containers reach it through the server's NetBird interface.

### 3.4 nginx and Cloudflare

1. Add the domain (for example `pay.example.com`) to Cloudflare, proxied (orange cloud). **SSL/TLS → Full (strict)**.
2. **SSL/TLS → Origin Server → Create certificate**, save it on the server as `/etc/ssl/cloudflare/lenden.pem` and `/etc/ssl/cloudflare/lenden.key` (`chmod 600` the key).
3. `/etc/nginx/sites-available/lenden` (replace the domain and `3000` with your `PORT`):

   ```nginx
   server {
     listen 80;
     server_name pay.example.com;
     return 301 https://$host$request_uri;
   }

   server {
     # On nginx 1.25.1 or later "listen 443 ssl;" and "http2 on;" is the newer way to write this.
     listen 443 ssl http2;
     server_name pay.example.com;

     ssl_certificate     /etc/ssl/cloudflare/lenden.pem;
     ssl_certificate_key /etc/ssl/cloudflare/lenden.key;

     # The app caps a file at 10 MB and sends many files in several requests.
     client_max_body_size 12m;

     location / {
       proxy_pass http://127.0.0.1:3000;
       proxy_http_version 1.1;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-Proto $scheme;
       # The visitor's real IP, as checked by the real_ip lines below: never the raw header a client sent.
       proxy_set_header CF-Connecting-IP $remote_addr;
       proxy_set_header X-Forwarded-For $remote_addr;
     }

     # Trust CF-Connecting-IP only when the request comes from Cloudflare.
     include /etc/nginx/cloudflare-real-ip.conf;
   }
   ```

   Sign-in and reset limits count per visitor IP. If the server were also reachable without Cloudflare, a client could send any `CF-Connecting-IP` and dodge them, so nginx takes that header only from Cloudflare's addresses. Make the list once (and again whenever Cloudflare changes it):

   ```bash
   { for ip in $(curl -fsS https://www.cloudflare.com/ips-v4) $(curl -fsS https://www.cloudflare.com/ips-v6); do echo "set_real_ip_from $ip;"; done; echo "real_ip_header CF-Connecting-IP;"; } | sudo tee /etc/nginx/cloudflare-real-ip.conf
   ```

   Keep the `Host` and `X-Forwarded-Proto` lines. Before running a form action, React Router checks that the browser's `Origin` (`https://pay.example.com`) matches the URL the app sees. Without these two headers every sign-in and save fails with `400 Bad Request`.

   ```bash
   sudo ln -s /etc/nginx/sites-available/lenden /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   ```

4. Let only Cloudflare reach ports 80/443, so nobody can bypass it (rate limits read the visitor's IP from `CF-Connecting-IP`):

   ```bash
   sudo ufw allow OpenSSH
   for ip in $(curl -fsS https://www.cloudflare.com/ips-v4) $(curl -fsS https://www.cloudflare.com/ips-v6); do
     sudo ufw allow proto tcp from "$ip" to any port 80,443
   done
   sudo ufw enable
   ```

   With PostgreSQL on this server ([3.3](#33-database-connection)), also let the containers reach it; ufw blocks them otherwise:

   ```bash
   sudo ufw allow proto tcp from 172.16.0.0/12 to any port 5432
   ```

   Cloudflare's ranges change rarely; re-run the loop if they do.

### 3.5 First deploy

1. Fill in [2.1](#21-app-settings-both-deployments) (plain names) and [2.2](#22-docker-only). Set `RUN_DB_SEED` to `true`.
2. **Actions → Lenden Production Deployment.** If GitHub shows the workflow as disabled, select **Enable workflow**. Then **Run workflow** (or push to `main`). The new container applies the migrations and creates the first admin.
3. Set `RUN_DB_SEED` back to `false`. The next deploy writes the `SEED_ADMIN_*` values empty, so the password doesn't stay in the server's `.env` (the seed never touches an existing account anyway).
4. Open `SITE_URL`, sign in at `/login` and change the password.

After that, every push to `main` deploys.

### 3.6 Day to day

On the server, in `~/deployed-services/<APP_NAME>/`:

```bash
docker ps --filter name=lenden                 # live colour, proxy, health
docker logs -f --tail 100 lenden-blue          # or lenden-green
docker exec lenden-blue sh -c 'curl -fsS http://127.0.0.1:$PORT/api/health'
```

- **How a deploy switches:** the idle colour starts with the new image and must answer `/api/health`. Only then does the proxy reload to it; the old colour drains for 5 seconds, then stops normally (up to 30 seconds to finish its requests and emails) and is removed. If the new one never gets healthy, it is removed and the live one keeps serving.
- **Migrations** run when the new colour starts, while the old one still serves, and a rollback doesn't undo them: keep each migration compatible with the previous release (add columns first, drop them in a later release).
- **Roll back:** re-run the workflow run of the last good commit (**Actions → that run → Re-run all jobs**). The image the deploy replaced is also tagged `<APP_NAME>:previous` on the server.
- **Background jobs:** each app container calls `/api/cron/run` every `CRON_INTERVAL_SECONDS` with `CRON_SECRET` (see `entrypoint.sh`). It expires payments (and sends their webhooks), retries failed webhooks, emails you when a paired phone goes quiet or a smart payment's SMS is late, sends invoice reminders and the daily summary, and prunes old records.
- **Health:** `GET /api/health` answers `{ "ok": true }` (200) when the app and database respond, `503` otherwise. Point an uptime monitor at `https://pay.example.com/api/health`.
- It is one long-running Node process: background work runs after the response, and the in-memory rate limits (sign-in, checkout) hold per container.

## 4. Vercel deployment

The workflow **Lenden Vercel Production Deployment** (`.github/workflows/vercel.yml`) deploys on every push to `main`, or when you run it by hand. Background jobs run from [cron-job.org](https://cron-job.org), which calls Lenden every 5 minutes. Do the steps below once, in order.

### Step 1: Database

Vercel and GitHub's runner (migrations, the first admin) both connect to the database from addresses that change, so it must accept connections from the internet, over TLS.

- **Managed database** (Neon, Supabase, RDS, …): copy its connection string and make sure it ends with `?sslmode=require`.
- **Your own server:**
  1. Turn SSL on ([section 5](#5-postgresql-with-ssl)).
  2. In `pg_hba.conf` allow the app's user from outside, over TLS only: `hostssl lenden lenden 0.0.0.0/0 scram-sha-256` (keep the `host` lines you already have for local and Docker connections).
  3. Open PostgreSQL's port in the firewall.
  4. Use a long password, and `?sslmode=require` at the end of the URL.

`max_connections` must cover every function instance that may run at once (3 connections each) plus anything else that uses the database.

You now have: `postgresql://lenden:<password>@<host>:5432/lenden?sslmode=require`.

### Step 2: Vercel project

1. Sign in at [vercel.com](https://vercel.com) → **Add New → Project** → import this GitHub repository. Don't change any build setting: they come from `vercel.json`, which also stops Vercel from deploying on its own, so only the workflow deploys.
2. If Vercel starts a first build, let it fail or cancel it; the workflow does the real deploys.
3. **Settings → General**: copy the **Project ID** (`prj_…`).
4. Your **team ID** (`team_…`, **Team Settings → General**) or, on a personal account, your **user ID** (**Account Settings → General**).
5. **Account Settings → Tokens → Create**: name it `lenden-github`, scope it to that team, no expiry (or note when it expires). Copy the token; it is shown once.

### Step 3: GitHub secrets and variables

GitHub → the repository → **Settings → Secrets and variables → Actions**. Add these (a "secret" is hidden after saving, a "variable" stays readable). A value may not contain a single quote (`'`).

| Name | Type | Value |
|---|---|---|
| `VERCEL_TOKEN` | secret | The token from step 2.5 |
| `VERCEL_ORG_ID` | secret | The team or user ID from step 2.4 |
| `VERCEL_PROJECT_ID` | secret | The project ID from step 2.3 |
| `VERCEL_USER_EMAIL` | secret | Your Vercel account's email. The workflow makes it the commit author, because Vercel refuses deployments whose author isn't on the account |
| `VC_DATABASE_URL` | secret | The URL from step 1 |
| `VC_SESSION_SECRET` | secret | `openssl rand -hex 32` |
| `VC_SITE_URL` | variable | The address payers will use, e.g. `https://pay.example.com` (with `https://`, no trailing slash) |
| `VC_CRON_SECRET` | secret | `openssl rand -hex 24`; you'll also paste it into cron-job.org in step 6 |
| `VC_SEED_ADMIN_PHONE` | variable | Your phone, `+8801XXXXXXXXX` (first admin) |
| `VC_SEED_ADMIN_PASSWORD` | secret | The first admin's password, at least 8 characters |
| `VC_RUN_DB_SEED` | variable | `true` for the first deploy only |

Storage (`VC_S3_*`) and email (`VC_SMTP_*`, `VC_MAIL_FROM_EMAIL`) are optional; without them uploads and email are off. Every setting and what it does is in [2.1](#21-app-settings-both-deployments).

The workflow job uses the GitHub environment `production`: put these at repository level (simplest), or under **Settings → Environments → production**.

### Step 4: First deploy

1. **Actions → Lenden Vercel Production Deployment → Run workflow** (on `main`). The Docker workflow skips itself while its `APP_NAME`/`PORT` variables aren't set.
2. Wait for the green tick (about 2 minutes). The run:
   1. makes your email the commit author (**Bypass Vercel Git Blocking**);
   2. installs the Vercel CLI and links the project (**Pull Vercel Environment Information**);
   3. writes the `VC_*` settings into `.env.production` (**Inject env from GitHub Secrets**, `scripts/write-deploy-env.py --vercel`; values are single-quoted, so `$`, backticks and `#` are kept);
   4. builds (**Build Project Artifacts**);
   5. applies migrations and, with `VC_RUN_DB_SEED=true`, creates the first admin, from the runner;
   6. uploads the build (**Deploy Project Artifacts to Vercel**).
3. Set `VC_RUN_DB_SEED` to `false`.

The site now answers on the project's `*.vercel.app` address.

### Step 5: Your domain

1. Vercel project → **Settings → Domains → Add** → the host of `VC_SITE_URL` (e.g. `pay.example.com`).
2. Cloudflare → your domain → **DNS → Add record**: the record Vercel shows (usually `CNAME pay → cname.vercel-dns.com`), **Proxy status: DNS only** (grey cloud). Delete any older record for the same host first.
3. Wait until Vercel shows the domain as **Valid Configuration**, then open `https://pay.example.com/api/health`: it should say `{"ok":true}`.

### Step 6: Background jobs on cron-job.org

Lenden needs `/api/cron/run` called every 5 minutes: it expires payments, retries webhooks, warns you about quiet phones and late SMS, sends invoice reminders and the morning summary. [cron-job.org](https://cron-job.org) does that for free.

1. Sign up at [console.cron-job.org/signup](https://console.cron-job.org/signup) and confirm your email.
2. **Dashboard → Cronjobs → Create cronjob**.
3. **Common** tab:
   - **Title:** `Lenden cron`
   - **URL:** `https://pay.example.com/api/cron/run` (your `VC_SITE_URL` + `/api/cron/run`)
   - **Enable job:** on
   - **Execution schedule:** **Every 5 minutes**
   - **Notify me when:** execution fails (and, if you like, when the job is disabled after too many failures)
4. **Advanced** tab:
   - **Request method:** `GET`
   - **Headers → Add:** key `Authorization`, value `Bearer <VC_CRON_SECRET>` (the word `Bearer`, a space, then the secret from step 3)
   - **Timeout:** 30 seconds
   - **Treat redirects with HTTP 3xx status code as success:** off
5. **Create** (or **Save**).
6. Open the job → **Test run** (or wait 5 minutes) → **History**. A good run is status **200** with a body like `{"ok":true,"webhooks":{…},…}`.
   - **401** `unauthorized`: the header is missing or the secret differs from `VC_CRON_SECRET`.
   - **404**: the URL is wrong.
   - `{"ok":true,"skipped":…}` now and then is fine: a run started while the previous one was still going and stepped aside.

If you change `VC_CRON_SECRET`, update the header on cron-job.org too.

### Step 7: Finish

1. Open `VC_SITE_URL/login`, sign in with the seed phone and password, and change the password (**Team → you**).
2. Go through the [launch checklist](#7-launch-checklist).

From now on every push to `main` deploys again; settings change in GitHub (then push, or **Run workflow**).

### How it differs from Docker

It is the same build. `api/index.js` is the Vercel function: it hands every request that is not a file in `build/client` to React Router, as `server.js` does in Docker; it loads its settings from `.env.production`. `vercel.json` holds the routing and asset caching.

| | Docker | Vercel |
|---|---|---|
| Server | One long-running Node process per container | Node functions that start and stop with traffic |
| Database | Pool of up to 10 connections per container | Up to 3 per function instance, idle ones closed after 5 seconds |
| Background work (emails, webhooks, alerts) | Runs after the response | Kept alive with `waitUntil` (`app/lib/background.server.ts`) |
| Cron | Container loop every `CRON_INTERVAL_SECONDS` | cron-job.org every 5 minutes (step 6) |
| Rate limits (sign-in, checkout) | Per container | Per function instance, so looser |
| Request size | Up to 12 MB (nginx, 3.4), 10 MB a file | About 4.5 MB a request, so keep each file under 4 MB |
| Client IP | `CF-Connecting-IP` from Cloudflare | `X-Real-IP` from Vercel |

Cron runs never overlap: a run that starts while another is still going answers `{ "skipped": … }` and does nothing. Webhook retries go last and stop starting new tries after 25 seconds, so a hanging endpoint can't use up the function's time.

**Plan:** Hobby is free but for non-commercial use only; Pro ($20/month) allows commercial use.

### Day to day

- **Logs:** Vercel project → **Logs** (function errors); cron-job.org → the job → **History** (every cron run and its answer).
- **Roll back:** Vercel → **Deployments** → an earlier deployment → **Promote to Production**, or re-run the workflow of an older commit. Migrations are not rolled back.
- **Settings:** change them in GitHub, then push or **Run workflow**. A variable set in the Vercel dashboard wins over the workflow's file.
- **Health:** `GET /api/health` (point an uptime monitor at it).
- **Locally:** `npx vercel build` (after `npx vercel link`) produces `.vercel/output`, the same build the workflow deploys.

## 5. PostgreSQL with SSL

Needed when the database is reached over the internet ([4, step 1](#step-1-database)). Managed databases already have it. For your own server, make a small certificate authority (CA), sign the server certificate with it, and connect with `sslmode=require` (encrypted) or `sslmode=verify-ca&sslrootcert=…` (also checks the certificate). Docker and NetBird keep connecting as before: turning SSL on doesn't force it on anyone while `pg_hba.conf` uses `host` lines (not `hostssl`).

Check first whether SSL is already on:

```bash
sudo -u postgres psql -c "SHOW ssl;"          # PostgreSQL on the server
docker exec <db container> psql -U postgres -c "SHOW ssl;"   # PostgreSQL in Docker
```

If it says `on`, you are done. Otherwise:

**1. Make the CA and the server certificate** (on the database server; valid 10 years / 825 days):

```bash
mkdir -p ~/pg-ssl && cd ~/pg-ssl
openssl req -x509 -new -nodes -days 3650 -newkey rsa:4096 -keyout ca.key -out ca.crt -subj "/CN=Lenden DB CA"
openssl req -new -nodes -newkey rsa:2048 -keyout server.key -out server.csr -subj "/CN=db.example.com"
printf "subjectAltName=DNS:db.example.com,DNS:localhost\n" > san.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 825 -sha256 -extfile san.ext -out server.crt
chmod 600 ca.key server.key
```

Keep `ca.key` private and offline; `ca.crt` is what clients use to check the server. Use your database hostname instead of `db.example.com`.

**2a. PostgreSQL installed on the server** (Debian/Ubuntu paths; `16` is your version):

```bash
sudo install -o postgres -g postgres -m 600 server.key /etc/postgresql/16/main/server.key
sudo install -o postgres -g postgres -m 644 server.crt /etc/postgresql/16/main/server.crt
```

In `/etc/postgresql/16/main/postgresql.conf`:

```
ssl = on
ssl_cert_file = '/etc/postgresql/16/main/server.crt'
ssl_key_file = '/etc/postgresql/16/main/server.key'
```

`sudo systemctl restart postgresql`.

**2b. PostgreSQL in Docker** (official `postgres` image; the key must belong to the container's `postgres` user: uid 999 on the Debian image, 70 on `-alpine`):

```bash
sudo chown 999:999 server.key server.crt    # 70:70 for postgres:*-alpine
```

```yaml
services:
  db:
    image: postgres:16
    command: ["postgres", "-c", "ssl=on", "-c", "ssl_cert_file=/certs/server.crt", "-c", "ssl_key_file=/certs/server.key"]
    volumes:
      - /home/<user>/pg-ssl/server.crt:/certs/server.crt:ro
      - /home/<user>/pg-ssl/server.key:/certs/server.key:ro
```

`docker compose up -d db`.

**3. Check:**

```bash
psql "host=localhost user=lenden dbname=lenden sslmode=verify-ca sslrootcert=$HOME/pg-ssl/ca.crt" -c "SELECT ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid();"
```

It should print `t` and a TLS version.

**Renewing:** before the server certificate expires (825 days), repeat the two `server` commands of step 1 with the same CA and restart PostgreSQL. Clients that check with `ca.crt` keep working because they trust the CA, not the certificate.

## 6. The wallet phone

1. Build the Android app from its own repository (`yarn android:build:release` with your release key; see its README) and install it on the phone that holds the wallet SIMs.
2. Admin → **Devices → Add device → Show QR code**, then scan it in the app.
3. Admin → **Wallets**: pick that phone as each wallet's device.
4. Keep the phone charged and online. If it stops checking in for 30 minutes you get an email, and the dashboard shows it as offline.

## 7. Launch checklist

- [ ] `SITE_URL` / `VC_SITE_URL` is the real `https://` address.
- [ ] Session and cron secrets are long random values, different from development.
- [ ] Docker: ports 80/443 accept only Cloudflare; PostgreSQL is not open to the internet; `docker logs` shows `GET /api/cron/run 200` every few minutes.
- [ ] Vercel: the domain shows **Valid Configuration**; cron-job.org's **History** shows status 200 every 5 minutes; the database accepts only TLS from outside.
- [ ] Email works: Admin → Team → add yourself with an email, or use "Forgot password" once.
- [ ] Admin → Settings: business name, logo, notification email, support phone.
- [ ] At least one wallet with checkout instructions, and its phone paired and online.
- [ ] A real test: request ৳10, pay it from another number, and watch it turn paid.
- [ ] For each website: Admin → Apps & API → add the app, copy the API key and webhook secret into the site, and send a test webhook.
- [ ] `RUN_DB_SEED` / `VC_RUN_DB_SEED` is back to `false`, and the first admin's password is changed.
