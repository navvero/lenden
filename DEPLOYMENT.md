# Deploying Lenden

Lenden is one app that can run in two places. Pick one and point it at your database; never run both against the same database at once.

| | Docker on your server | Cloudflare Workers |
|---|---|---|
| Workflow | `.github/workflows/production.yml` ("Lenden Production Deployment") | `.github/workflows/cloudflare.yml` ("Lenden Cloudflare Deployment") |
| When it runs | Every push to `main`, or by hand | Only by hand (Actions → Run workflow) |
| Where the app runs | Blue/green containers on your Linux server, behind nginx | Cloudflare's network |
| Database | Reached from your server (same machine, or NetBird); never needs to be open to the internet | Open to the internet with TLS, or private behind a Cloudflare Tunnel + Hyperdrive |
| Migrations | Each new container runs them when it starts | The workflow runs them from GitHub's runner |
| Background jobs | The container calls `/api/cron/run` every `CRON_INTERVAL_SECONDS` | A Cron Trigger every 5 minutes |
| GitHub settings | Plain names (`DATABASE_URL`, …) | `CF_` prefix (`CF_DATABASE_URL`, …) plus `CLOUDFLARE_*` |
| Cost | Your server | Workers Paid plan ($5/month) |

Contents: [1. What you need](#1-what-you-need) · [2. Settings](#2-settings) · [3. Docker deployment](#3-docker-deployment) · [4. Cloudflare Workers deployment](#4-cloudflare-workers-deployment) · [5. PostgreSQL with SSL](#5-postgresql-with-ssl-for-hyperdrive) · [6. The wallet phone](#6-the-wallet-phone) · [7. Launch checklist](#7-launch-checklist)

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

The same settings with two names: the Docker workflow reads the plain name, the Cloudflare workflow the `CF_` one, so the two never share values.

| Docker name | Cloudflare name | Type | Required? | What it is |
|---|---|---|---|---|
| `DATABASE_URL` | `CF_DATABASE_URL` | secret | **Required** | `postgresql://lenden:<password>@<host>:5432/lenden`. Docker: the address as seen from your server ([3.3](#33-database-connection)). Cloudflare: see [4.2](#42-how-cloudflare-reaches-the-database) |
| `SESSION_SECRET` | `CF_SESSION_SECRET` | secret | **Required** | Signs sign-in cookies. `openssl rand -hex 32`. Changing it signs everyone out |
| `SITE_URL` | `CF_SITE_URL` | variable | **Required** | `https://pay.example.com`, no trailing slash |
| `CRON_SECRET` | `CF_CRON_SECRET` | secret | **Required** | Protects `/api/cron/run`. `openssl rand -hex 24` |
| `SEED_ADMIN_PHONE` | `CF_SEED_ADMIN_PHONE` | variable | Only for the first deploy (`RUN_DB_SEED=true`) | First admin's phone, `+8801XXXXXXXXX` |
| `SEED_ADMIN_PASSWORD` | `CF_SEED_ADMIN_PASSWORD` | secret | Only for the first deploy | First admin's password; change it after signing in |
| `SEED_ADMIN_NAME` | `CF_SEED_ADMIN_NAME` | variable | Optional | First admin's name (default `Admin`) |
| `SEED_ADMIN_EMAIL` | `CF_SEED_ADMIN_EMAIL` | variable | Optional | First admin's email; enables password reset |
| `S3_BUCKET` | `CF_S3_BUCKET` | variable | Needed for uploads | Bucket name |
| `S3_ACCESS_KEY_ID` | `CF_S3_ACCESS_KEY_ID` | secret | Needed for uploads | Key that can read, write and delete in the bucket |
| `S3_SECRET_ACCESS_KEY` | `CF_S3_SECRET_ACCESS_KEY` | secret | Needed for uploads | Its secret |
| `S3_PROVIDER` | `CF_S3_PROVIDER` | variable | Optional | `aws_s3` (default), `cloudflare_r2`, `digitalocean`, `supabase`, `backblaze`, `minio` or `custom` |
| `S3_ENDPOINT` | `CF_S3_ENDPOINT` | variable | Needed for every provider except AWS | API endpoint, e.g. `https://<account>.r2.cloudflarestorage.com` |
| `S3_REGION` | `CF_S3_REGION` | variable | Optional | Default `us-east-1`; R2 uses `auto` |
| `S3_PUBLIC_URL` | `CF_S3_PUBLIC_URL` | variable | Needed for R2; optional otherwise | Public base URL of the files (CDN or custom domain) |
| `S3_FOLDER` | `CF_S3_FOLDER` | variable | Optional | Key prefix, e.g. `media` |
| `S3_PUBLIC_ACL` | `CF_S3_PUBLIC_ACL` | variable | Optional | `true` only for buckets that use ACLs (default `false`) |
| `SMTP_HOST` | `CF_SMTP_HOST` | variable | Needed for email | SMTP server |
| `MAIL_FROM_EMAIL` | `CF_MAIL_FROM_EMAIL` | variable | Needed for email | Sender address; email stays off until it is set |
| `SMTP_PORT` | `CF_SMTP_PORT` | variable | Optional | Default `587`. Workers can't use port 25 |
| `SMTP_SECURE` | `CF_SMTP_SECURE` | variable | Optional | `true` for TLS from the start (port 465); default: `true` only on 465 |
| `SMTP_USER` | `CF_SMTP_USER` | secret | If the server needs a login | SMTP login |
| `SMTP_PASS` | `CF_SMTP_PASS` | secret | If the server needs a login | SMTP password |
| `MAIL_FROM_NAME` | `CF_MAIL_FROM_NAME` | variable | Optional | Sender name (default: the product name from Settings → Branding) |
| `ADMIN_NOTIFY_EMAIL` | `CF_ADMIN_NOTIFY_EMAIL` | variable | Optional | Where owner notifications go (default: the email in Admin → Settings) |
| `RUN_DB_MIGRATIONS` | `CF_RUN_DB_MIGRATIONS` | variable | Optional | `true` (default): apply migrations on deploy |
| `RUN_DB_SEED` | `CF_RUN_DB_SEED` | variable | Optional | `true` for the first deploy only (creates the first admin), then `false` (default) |

### 2.2 Docker only

| Name | Type | Required? | What it is |
|---|---|---|---|
| `HOST` | secret | **Required** | Server address for SSH |
| `HOST_USERNAME` | secret | **Required** | SSH user; must run `docker` without `sudo` |
| `HOST_PASSWORD` | secret | **Required** | Its password |
| `APP_NAME` | variable | **Required** | Container and folder name, e.g. `lenden` |
| `PORT` | variable | **Required** | Port on `127.0.0.1` that the host nginx forwards to, e.g. `3000` (must be free) |
| `CRON_INTERVAL_SECONDS` | variable | Optional | How often the container runs background jobs (default `300`, `0` turns them off) |

### 2.3 Cloudflare only

| Name | Type | Required? | What it is |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | secret | **Required** | API token from the "Edit Cloudflare Workers" template ([4.5](#45-api-token-and-github-settings)) |
| `CLOUDFLARE_ACCOUNT_ID` | secret | **Required** | Account ID (dashboard → Workers & Pages, right sidebar) |
| `CLOUDFLARE_DB_ACCESS` | variable | Optional | `public` (default) or `tunnel` ([4.2](#42-how-cloudflare-reaches-the-database)) |
| `CLOUDFLARE_HYPERDRIVE_ID` | variable | **Required with `tunnel`**; recommended with `public` | ID of the Hyperdrive for the database. With it the Worker never gets `DATABASE_URL` |
| `CLOUDFLARE_DB_TUNNEL_HOSTNAME` | variable | **Required with `tunnel`** | The tunnel's database hostname, e.g. `db.example.com` |
| `CLOUDFLARE_DB_ACCESS_CLIENT_ID` | secret | **Required with `tunnel`** | Client ID of the Access service token |
| `CLOUDFLARE_DB_ACCESS_CLIENT_SECRET` | secret | **Required with `tunnel`** | Its client secret |
| `CLOUDFLARE_WORKER_NAME` | variable | Optional | Worker name (default `lenden`) |

A new app setting needs a line in `.env.example`, an entry in the **Generate .env** step of `production.yml` and in the `env` block of `cloudflare.yml`.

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

### 3.5 First deploy

1. Fill in [2.1](#21-app-settings-both-deployments) (plain names) and [2.2](#22-docker-only). Set `RUN_DB_SEED` to `true`.
2. **Actions → Lenden Production Deployment.** If GitHub shows the workflow as disabled, select **Enable workflow**. Then **Run workflow** (or push to `main`). The new container applies the migrations and creates the first admin.
3. Set `RUN_DB_SEED` back to `false`. The seed never touches an existing account, but the password need not stay in the server's `.env`.
4. Open `SITE_URL`, sign in at `/login` and change the password.

After that, every push to `main` deploys.

### 3.6 Day to day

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
- It is one long-running Node process: background work runs after the response, and the in-memory rate limits (sign-in, checkout) hold per container.

## 4. Cloudflare Workers deployment

**Actions → Lenden Cloudflare Deployment → Run workflow** (never on push). The workflow installs, checks the settings, opens the database tunnel when `CLOUDFLARE_DB_ACCESS=tunnel`, applies migrations (and the seed), builds with `LENDEN_TARGET=cloudflare` and runs `wrangler deploy`, uploading the app settings as Worker secrets.

### 4.1 How it differs from Docker

It is the same code. `vite.config.ts` swaps the parts that need Node for Worker versions (`app/lib/platform/*.worker.ts`); `workers/app.ts` is the entry and `wrangler.jsonc` the Worker's config.

| | Docker | Workers |
|---|---|---|
| Passwords | `@node-rs/argon2` (native) | `@noble/hashes` argon2id; the same hashes, each reads the other's |
| Email | nodemailer | worker-mailer (SMTP over Cloudflare sockets; port 25 is blocked) |
| Database | One Prisma client per process | One Prisma client per request (`app/generated/prisma-worker`), closed after the response and its background work |
| Background work (emails, webhooks, alerts) | Runs after the response | Kept alive with `waitUntil` |
| Cron | Container loop | Cron Trigger every 5 minutes (`wrangler.jsonc`) |
| Rate limits | Per container | Per Worker instance, so looser |

**Plan:** Workers Paid ($5/month). The free plan's 10 ms of CPU per request is too little for rendering pages and checking passwords.

### 4.2 How Cloudflare reaches the database

Two things connect to the database: the **Worker** (every request) and **GitHub's runner** (migrations and the seed, during the workflow). Choose with `CLOUDFLARE_DB_ACCESS`:

| | `public` (default) | `tunnel` |
|---|---|---|
| Use it when | The database is open to the internet with a proper TLS certificate, e.g. a managed database (Neon, Supabase, RDS, …) | The database is not open (your own server, NetBird, a private network) |
| Worker connects | Through Hyperdrive if `CLOUDFLARE_HYPERDRIVE_ID` is set (recommended: pools connections close to the database), else directly with `CF_DATABASE_URL` | Through Hyperdrive → Cloudflare Access → Cloudflare Tunnel. Hyperdrive is required |
| Runner connects | Directly with `CF_DATABASE_URL` | Through the same tunnel: `cloudflared access tcp` opens it on `127.0.0.1:15432`, and the workflow replaces the host and port of `CF_DATABASE_URL` (user, password and database stay) |
| `CF_DATABASE_URL` | The public address, e.g. `postgresql://lenden:<password>@db.provider.com:5432/lenden?sslmode=require` | The database's user, password and name; the host is replaced, e.g. `postgresql://lenden:<password>@db.example.com:5432/lenden` (no `sslmode`) |
| Database needs SSL | Yes, if Hyperdrive is used (and a public database should have it anyway) | Yes, Hyperdrive requires it ([5](#5-postgresql-with-ssl-for-hyperdrive)) |

With a Hyperdrive the Worker reaches the database only through it: `DATABASE_URL` is uploaded to the Worker empty, so its password lives only in Hyperdrive and GitHub.

### 4.3 Private database: tunnel, Access and Hyperdrive

Only for `CLOUDFLARE_DB_ACCESS=tunnel`. `cloudflared` runs next to the database and makes an outbound connection to Cloudflare, so no port is opened. It can run beside NetBird; the Docker deployment is not affected.

1. **PostgreSQL with SSL.** Do [5](#5-postgresql-with-ssl-for-hyperdrive) first and keep `ca.crt`.
2. **Tunnel.** Cloudflare dashboard → **Networking → Tunnels → Create a tunnel**, name it (e.g. `lenden-db`), then run the install command it shows on the database server (or a machine that can reach the database). Wait until it shows as connected.
3. **Database hostname.** In the tunnel → **Published application routes → Add**: a subdomain such as `db.example.com`, service type **TCP**, URL `localhost:5432` (the database as seen from `cloudflared`). This is `CLOUDFLARE_DB_TUNNEL_HOSTNAME`. PostgreSQL sees these connections coming from `cloudflared`'s machine (`127.0.0.1` when it runs on the database server), so `pg_hba.conf` must allow that address, e.g. `host lenden lenden 127.0.0.1/32 scram-sha-256`.
4. **Service token.** **Zero Trust → Access controls → Service credentials → Service Tokens → Create Service Token**, duration **Non-expiring**. Copy the Client ID and Client Secret now (the secret is shown once): they are `CLOUDFLARE_DB_ACCESS_CLIENT_ID` and `CLOUDFLARE_DB_ACCESS_CLIENT_SECRET`, and Hyperdrive uses them too.
5. **Access application.** **Zero Trust → Access controls → Applications → Create new application → Self-hosted and private.** Add the public hostname `db.example.com`. Create a policy with **Action: Service Auth** and an **Include** rule **Service Token** = the token from step 4. Under **Identity providers** turn off "Accept all available identity providers"; set **Session Duration** to "No duration, expires immediately". Create it.
6. **CA for Hyperdrive.** Upload the CA from step 1 and enable it for Hyperdrive (once; `cf` is Cloudflare's CLI, `npx cf` works too):

   ```bash
   npx wrangler cert upload certificate-authority --ca-cert ca.crt --name lenden-db-ca   # prints the certificate ID
   npx cf hyperdrive mtls bind --mtls-certificate-id <certificate ID> --enabled
   ```

7. **Hyperdrive.** **Storage & Databases → Hyperdrive → Create configuration → Private database.** Select the tunnel and the hostname `db.example.com`; for the Access service token and the Access application choose the **existing** ones from steps 4–5 (the workflow needs the same token, so don't let it create new ones). Enter the database name, user and password. Under **Server certificates** choose **Verify CA** and the CA from step 6. Save; Hyperdrive connects once to check. Its ID is `CLOUDFLARE_HYPERDRIVE_ID`.

### 4.4 Public database with Hyperdrive

For `CLOUDFLARE_DB_ACCESS=public`, optional but recommended: **Storage & Databases → Hyperdrive → Create configuration** with the database's public host, port, name, user and password, and put its ID in `CLOUDFLARE_HYPERDRIVE_ID`. Managed databases already have certificates that Hyperdrive's default `require` mode accepts. For your own database, set up SSL as in [5](#5-postgresql-with-ssl-for-hyperdrive) and choose **Server certificates → Verify CA**. The database must also accept GitHub's runners (they have no fixed IPs), so a self-hosted database is usually better off with `tunnel`.

### 4.5 API token and GitHub settings

1. Cloudflare → **My Profile → API Tokens → Create Token → "Edit Cloudflare Workers"** template, limited to your account (and the zone of `SITE_URL`). Save it as `CLOUDFLARE_API_TOKEN`; save the account ID as `CLOUDFLARE_ACCOUNT_ID`.
2. Fill in [2.1](#21-app-settings-both-deployments) with the `CF_` names and [2.3](#23-cloudflare-only). The workflow stops at **Check settings** and names anything required that is missing.

### 4.6 First deploy

1. Set `CF_RUN_DB_SEED` to `true`.
2. **Actions → Lenden Cloudflare Deployment → Run workflow.** It applies the migrations, creates the first admin and deploys the Worker.
3. Set `CF_RUN_DB_SEED` back to `false`.
4. Worker (`lenden`, or `CLOUDFLARE_WORKER_NAME`) → **Settings → Domains & Routes → Add → Custom domain**: the host of `CF_SITE_URL`. Cloudflare creates the DNS record and certificate. If the same host pointed at the Docker server before, its old DNS record must go first.
5. Open `CF_SITE_URL`, sign in at `/login` and change the password.

Run the workflow again after each push you want live.

### 4.7 Day to day

- **Logs:** Worker → **Observability** (enabled in `wrangler.jsonc`), or `npx wrangler tail lenden` from a machine signed in to Cloudflare.
- **Cron:** Worker → **Settings → Trigger Events** shows the `*/5 * * * *` trigger; past runs are under **Observability**.
- **Roll back:** Worker → **Deployments** → pick an earlier version → **Rollback**, or re-run the workflow of an older commit. Migrations are not rolled back.
- **Settings:** change them in GitHub and run the workflow again; it uploads them as Worker secrets. Variables added in the dashboard are kept (`keep_vars`).
- **Health:** `GET /api/health` as with Docker.
- **Locally:** `LENDEN_TARGET=cloudflare yarn build`, then `LENDEN_TARGET=cloudflare npx vite preview` runs the build in workerd with the settings from `.env`.

## 5. PostgreSQL with SSL (for Hyperdrive)

Hyperdrive only talks to PostgreSQL over TLS, also through a tunnel. Its default mode (`require`) accepts only certificates from a public authority, which a self-hosted database usually doesn't have, so make your own small certificate authority (CA), sign the server certificate with it, and tell Hyperdrive to trust that CA (**Verify CA**). Docker, NetBird and the runner keep connecting as before: turning SSL on doesn't force it on anyone while `pg_hba.conf` uses `host` lines (not `hostssl`).

Check first whether SSL is already on:

```bash
sudo -u postgres psql -c "SHOW ssl;"          # PostgreSQL on the server
docker exec <db container> psql -U postgres -c "SHOW ssl;"   # PostgreSQL in Docker
```

If it says `on` with a certificate you made from your own CA, skip to uploading that CA. Otherwise:

**1. Make the CA and the server certificate** (on the database server; valid 10 years / 825 days):

```bash
mkdir -p ~/pg-ssl && cd ~/pg-ssl
openssl req -x509 -new -nodes -days 3650 -newkey rsa:4096 -keyout ca.key -out ca.crt -subj "/CN=Lenden DB CA"
openssl req -new -nodes -newkey rsa:2048 -keyout server.key -out server.csr -subj "/CN=db.example.com"
printf "subjectAltName=DNS:db.example.com,DNS:localhost\n" > san.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -days 825 -sha256 -extfile san.ext -out server.crt
chmod 600 ca.key server.key
```

Keep `ca.key` private and offline; `ca.crt` is what Hyperdrive gets. Use your tunnel hostname instead of `db.example.com`.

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

It should print `t` and a TLS version. Then upload `ca.crt` to Cloudflare ([4.3](#43-private-database-tunnel-access-and-hyperdrive) step 6) and create the Hyperdrive with **Verify CA**.

**Renewing:** before the server certificate expires (825 days), repeat the two `server` commands of step 1 with the same CA and restart PostgreSQL. Hyperdrive keeps working because it trusts the CA, not the certificate.

## 6. The wallet phone

1. Build the Android app from its own repository (`yarn android:build:release` with your release key; see its README) and install it on the phone that holds the wallet SIMs.
2. Admin → **Devices → Add device → Show QR code**, then scan it in the app.
3. Admin → **Wallets**: pick that phone as each wallet's device.
4. Keep the phone charged and online. If it stops checking in for 30 minutes you get an email, and the dashboard shows it as offline.

## 7. Launch checklist

- [ ] `SITE_URL` / `CF_SITE_URL` is the real `https://` address.
- [ ] Session and cron secrets are long random values, different from development.
- [ ] Docker: ports 80/443 accept only Cloudflare; PostgreSQL is not open to the internet; `docker logs` shows `GET /api/cron/run 200` every few minutes.
- [ ] Cloudflare: the custom domain is attached to the Worker; **Observability** shows the cron runs; with `tunnel`, the database port is still closed.
- [ ] Email works: Admin → Team → add yourself with an email, or use "Forgot password" once.
- [ ] Admin → Settings: business name, logo, notification email, support phone.
- [ ] At least one wallet with checkout instructions, and its phone paired and online.
- [ ] A real test: request ৳10, pay it from another number, and watch it turn paid.
- [ ] For each website: Admin → Apps & API → add the app, copy the API key and webhook secret into the site, and send a test webhook.
- [ ] `RUN_DB_SEED` / `CF_RUN_DB_SEED` is back to `false`, and the first admin's password is changed.
