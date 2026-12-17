# Deploying Lenden

Lenden runs on your own Linux server as a Docker container. GitHub Actions (`.github/workflows/production.yml`) deploys it on every push to `main`, or by hand from the Actions tab:

1. **Build**: builds `Dockerfile.prod` and pushes it to the GitHub Container Registry (`ghcr.io/<owner>/<repo>:<commit>`).
2. **Prepare**: writes `.env` from the repository's secrets and variables (`scripts/write-deploy-env.py`, keys taken from `.env.example`) and copies it, `scripts/deploy-zero-downtime.sh` and `deploy/` to `~/deployed-services/<APP_NAME>/` on the server.
3. **Deploy**: over SSH, runs `scripts/deploy-zero-downtime.sh`, a blue/green switch with no downtime.

The same code can run on Cloudflare Workers instead, deployed by hand with `.github/workflows/cloudflare.yml`; see [10. Cloudflare Workers](#10-cloudflare-workers). Use one or the other against the same database, not both at once.

## 1. What runs where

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

| Piece | Where |
|---|---|
| App | Docker on your server. Each container applies pending migrations, then serves on `PORT` and calls `/api/cron/run` every `CRON_INTERVAL_SECONDS` |
| PostgreSQL | Your database server (16+) |
| Media (logos and other uploads) | An S3-compatible bucket (AWS S3, Cloudflare R2, DigitalOcean Spaces, …) |
| Email | Any SMTP provider on port 587 (STARTTLS) or 465 (TLS) |

The proxy container is published on `127.0.0.1` only, so the app is reachable only through the host's nginx.

## 2. Server

Ubuntu 22.04+ (or similar) with:

```bash
sudo apt install -y nginx curl
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"     # log out and in again
mkdir -p ~/deployed-services
```

The workflow signs in with a username and password (`HOST`, `HOST_USERNAME`, `HOST_PASSWORD`), and that user must be able to run `docker` without `sudo`.

## 3. Database

`DATABASE_URL` is read inside the container, so `localhost` there means the container itself.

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

Create the database and its owner once:

```sql
CREATE USER lenden WITH PASSWORD '<long random password>';
CREATE DATABASE lenden OWNER lenden;
```

## 4. nginx and Cloudflare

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
     listen 443 ssl;
     http2 on;
     server_name pay.example.com;

     ssl_certificate     /etc/ssl/cloudflare/lenden.pem;
     ssl_certificate_key /etc/ssl/cloudflare/lenden.key;

     # Uploads are capped at 10 MB by the app.
     client_max_body_size 12m;

     location / {
       proxy_pass http://127.0.0.1:3000;
       proxy_http_version 1.1;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_set_header CF-Connecting-IP $http_cf_connecting_ip;
     }
   }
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

   Cloudflare's ranges change rarely; re-run the loop if they do.

## 5. GitHub settings

**Settings → Secrets and variables → Actions.**

**Secrets**

| Name | Value |
|---|---|
| `HOST`, `HOST_USERNAME`, `HOST_PASSWORD` | SSH login of the server user from step 2 |
| `DATABASE_URL` | From step 3 |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `CRON_SECRET` | `openssl rand -hex 24` |
| `SEED_ADMIN_PASSWORD` | First admin's password |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Bucket key that can read, write and delete |
| `SMTP_USER`, `SMTP_PASS` | SMTP login |

**Variables**

| Name | Value |
|---|---|
| `APP_NAME` | Container and folder name, e.g. `lenden` |
| `PORT` | Port on `127.0.0.1` the host nginx forwards to, e.g. `3000` (free on the server) |
| `SITE_URL` | `https://pay.example.com` (checkout links, emails, QR codes, webhooks) |
| `SEED_ADMIN_NAME`, `SEED_ADMIN_PHONE`, `SEED_ADMIN_EMAIL` | First admin (phone `+8801XXXXXXXXX`; the email enables password reset) |
| `RUN_DB_MIGRATIONS` | `true` (default): apply migrations when a container starts |
| `RUN_DB_SEED` | `true` for the first deploy only, then `false` |
| `CRON_INTERVAL_SECONDS` | `300` (default) |
| `S3_PROVIDER` | `aws_s3`, `cloudflare_r2`, `digitalocean`, `supabase`, `backblaze`, `minio` or `custom` |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET` | The bucket. `S3_ENDPOINT` is empty for AWS S3 |
| `S3_PUBLIC_URL` | Public base URL for files (required for R2) |
| `S3_FOLDER`, `S3_PUBLIC_ACL` | Key prefix; `S3_PUBLIC_ACL=true` only for buckets that use ACLs |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | SMTP server |
| `MAIL_FROM_NAME`, `MAIL_FROM_EMAIL` | Sender (the name defaults to the product name from Settings → Branding); email stays off until `MAIL_FROM_EMAIL` is set |
| `ADMIN_NOTIFY_EMAIL` | Where owner notifications go; falls back to the email in Admin → Settings |

A new setting needs a line in `.env.example` and an entry in the workflow's **Generate .env** step. Values may not contain a single quote (`'`).

## 6. First deploy

1. Set `RUN_DB_SEED` to `true`, then **Actions → Lenden Production Deployment → Run workflow** (or push to `main`). The new container applies the migrations and creates the first admin.
2. Set `RUN_DB_SEED` back to `false`. The seed never touches an existing account, but the password need not stay in the server's `.env`.
3. Open `SITE_URL`, sign in at `/login` and change the password.

After that, every push to `main` deploys.

## 7. Day to day

On the server, in `~/deployed-services/<APP_NAME>/`:

```bash
docker ps --filter name=lenden                 # live colour, proxy, health
docker logs -f --tail 100 lenden-blue          # or lenden-green
docker exec lenden-blue sh -c 'curl -fsS http://127.0.0.1:$PORT/api/health'
```

- **How a deploy switches:** the idle colour starts with the new image and must answer `/api/health`. Only then does the proxy reload to it; the old colour drains for 5 seconds and is removed. If the new one never gets healthy, it is removed and the live one keeps serving.
- **Roll back:** re-run the workflow run of the last good commit (**Actions → that run → Re-run all jobs**). The image the deploy replaced is also tagged `<APP_NAME>:previous` on the server.
- **Background jobs:** each app container calls `/api/cron/run` every `CRON_INTERVAL_SECONDS` with `CRON_SECRET` (see `entrypoint.sh`). It expires payments (and sends their webhooks), retries failed webhooks, emails you when a paired phone goes quiet, sends the daily summary and prunes old records.
- **Health:** `GET /api/health` answers `{ "ok": true }` (200) when the app and database respond, `503` otherwise. Point an uptime monitor at `https://pay.example.com/api/health`.

## 8. The wallet phone

1. Build the Android app from its own repository (`yarn android:build:release` with your release key; see its README) and install it on the phone that holds the wallet SIMs.
2. Admin → **Devices → Add device → Show QR code**, then scan it in the app.
3. Admin → **Wallets**: pick that phone as each wallet's device.
4. Keep the phone charged and online. If it stops checking in for 30 minutes you get an email, and the dashboard shows it as offline.

## 9. Launch checklist

- [ ] `SITE_URL` is the real `https://` address (checkout links, emails, QR codes and webhooks use it).
- [ ] `SESSION_SECRET` and `CRON_SECRET` are long random values, different from development.
- [ ] Ports 80/443 accept only Cloudflare; PostgreSQL is not open to the internet.
- [ ] `docker logs` shows `GET /api/cron/run 200` every few minutes.
- [ ] SMTP works: Admin → Team → add yourself with an email, or use "Forgot password" once.
- [ ] Admin → Settings: business name, logo, notification email, support phone.
- [ ] At least one wallet with checkout instructions, and its phone paired and online.
- [ ] A real test: request ৳10, pay it from another number, and watch it turn paid.
- [ ] For each website: Admin → Apps & API → add the app, copy the API key and webhook secret into the site, and send a test webhook.
- [ ] `RUN_DB_SEED` is back to `false`, and the first admin's password is changed.

## 10. Cloudflare Workers

Instead of the Docker server, Lenden can run on Cloudflare Workers. It is the same code built with `LENDEN_TARGET=cloudflare` (`vite.config.ts`): the server entry is `workers/app.ts`, settings live in `wrangler.jsonc`, and the parts that need Node are swapped for Worker versions (`app/lib/platform/*.worker.ts`):

| | Docker | Workers |
|---|---|---|
| Passwords | `@node-rs/argon2` (native) | `@noble/hashes` argon2id (same hashes, both read each other's) |
| Email | nodemailer | worker-mailer (SMTP over Cloudflare sockets; port 25 is blocked, use 587 or 465) |
| Database | one Prisma client per process | one Prisma client per request (workerd client in `app/generated/prisma-worker`), closed after the response and its background work |
| Background work (emails, webhooks, alerts) | runs after the response | kept alive with `waitUntil` |
| Cron | the container loop calls `/api/cron/run` | a Cron Trigger every 5 minutes calls it inside the Worker |

**Needs:** the Workers Paid plan (the free plan's 10 ms CPU limit is too small for page rendering and password checks), a PostgreSQL that is either open to the internet (with TLS) or behind a Cloudflare Tunnel (see below), an S3-compatible bucket and an SMTP provider. The in-memory rate limits (login, checkout) count per Worker instance, so they are looser than on one container.

**Set up**

1. Cloudflare → **My Profile → API Tokens → Create Token** with the "Edit Cloudflare Workers" template. Add it as the repository secret `CLOUDFLARE_API_TOKEN`, and your account id (dashboard sidebar) as `CLOUDFLARE_ACCOUNT_ID`.
2. Choose how Cloudflare reaches the database with the variable `CLOUDFLARE_DB_ACCESS`:
   - `public` (default): the database is open to the internet. `CF_DATABASE_URL` is used as it is. A Hyperdrive is optional but recommended (**Workers → Hyperdrive → Create**, put its id in `CLOUDFLARE_HYPERDRIVE_ID`); it pools connections close to the database.
   - `tunnel`: the database is not open, only reachable through a Cloudflare Tunnel. Set it up once:
     1. On the database server run `cloudflared` with a tunnel that publishes the database as a TCP service on a hostname, e.g. `db.example.com` → `tcp://localhost:5432`. This can run next to NetBird; the Docker deployment is not affected.
     2. **Zero Trust → Access → Applications**: a self-hosted application for that hostname, with a policy that allows a **service token** (Zero Trust → Access → Service auth).
     3. **Workers → Hyperdrive → Create → Private database**: the tunnel hostname, the service token, and the database's user, password and name. Put its id in `CLOUDFLARE_HYPERDRIVE_ID` (required in this mode).
     4. GitHub: variable `CLOUDFLARE_DB_TUNNEL_HOSTNAME` (`db.example.com`), secrets `CLOUDFLARE_DB_ACCESS_CLIENT_ID` and `CLOUDFLARE_DB_ACCESS_CLIENT_SECRET` (the service token). The workflow opens the tunnel on the runner with `cloudflared access tcp` for migrations and the seed; `CF_DATABASE_URL` keeps the user, password and database name, its host and port are replaced.

   With a Hyperdrive, the Worker reaches the database only through it and never receives `DATABASE_URL`.
3. Optional: `CLOUDFLARE_WORKER_NAME` (default `lenden`).
4. Every other setting is a secret or variable from [5. GitHub settings](#5-github-settings) with a `CF_` prefix, so the two deployments never share values: secrets `CF_DATABASE_URL`, `CF_SESSION_SECRET`, `CF_CRON_SECRET`, `CF_SEED_ADMIN_PASSWORD`, `CF_S3_ACCESS_KEY_ID`, `CF_S3_SECRET_ACCESS_KEY`, `CF_SMTP_USER`, `CF_SMTP_PASS`; variables `CF_SITE_URL`, `CF_SEED_ADMIN_*`, `CF_S3_*`, `CF_SMTP_HOST`/`PORT`/`SECURE`, `CF_MAIL_FROM_*`, `CF_ADMIN_NOTIFY_EMAIL`, `CF_RUN_DB_MIGRATIONS`, `CF_RUN_DB_SEED`. `HOST*`, `APP_NAME`, `PORT` and `CRON_INTERVAL_SECONDS` have no Workers counterpart. With `CLOUDFLARE_DB_ACCESS=public` the database must accept connections from GitHub's runners too, because the workflow applies migrations (`CF_RUN_DB_MIGRATIONS`, default on) and, with `CF_RUN_DB_SEED=true`, creates the first admin.
5. **Actions → Lenden Cloudflare Deployment → Run workflow.** It installs, migrates, builds and runs `wrangler deploy`, uploading the settings as Worker secrets.
6. Worker → **Settings → Domains & Routes → Add custom domain** with the host in `SITE_URL`.

**Locally:** `LENDEN_TARGET=cloudflare yarn build`, then `LENDEN_TARGET=cloudflare npx vite preview` runs the build in workerd with the settings from `.env`.

