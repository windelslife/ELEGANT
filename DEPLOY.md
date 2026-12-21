# Deploy EVFC on a VPS

This app is a single Node.js process that serves both the API and (optionally) the built
frontend, plus a PostgreSQL database. The recommended production shape is:

```
Browser ──► nginx (HTTPS, static dist/) ──► Express API (127.0.0.1:4174) ──► PostgreSQL
```

The Express process also runs the background workers (outbound mail pump, IMAP sync,
snooze release, trash purge, and scheduled page/post publishing), so it must stay running.

## Prerequisites

- Ubuntu 22.04/24.04 (or similar) with `sudo` access
- Node.js 20 LTS or newer (Node 22 recommended)
- PostgreSQL 14+ (16 recommended)
- nginx
- A DNS name pointing at the server

## 1. Create a deploy user and directories

```bash
sudo useradd --system --create-home --shell /usr/sbin/nologin evfc
sudo mkdir -p /var/www/ELEGANT /var/lib/evfc/cms-media
sudo chown -R evfc:evfc /var/www/ELEGANT /var/lib/evfc
```

## 2. Install Node.js and PostgreSQL

```bash
# NodeSource Node 22
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs postgresql postgresql-contrib
sudo systemctl enable --now postgresql
```

## 3. Create the database

```bash
sudo -u postgres psql <<'SQL'
CREATE USER evfc WITH PASSWORD 'CHANGE_ME_STRONG_PASSWORD';
CREATE DATABASE evfc OWNER evfc;
SQL
```

## 4. Put the code on the server

```bash
sudo -u evfc git clone <your-repo-url> /var/www/ELEGANT
cd /var/www/ELEGANT
sudo -u evfc npm ci          # install dev deps too: the build and Prisma CLI need them
```

`npm ci` also runs `postinstall`, which applies `patches/@prisma+adapter-pg+6.19.3.patch`.
That patch is required for `prisma migrate deploy` to work (upstream Prisma issue #27403).

## 5. Configure the environment

```bash
sudo -u evfc cp .env.example .env
sudo -u evfc nano .env
```

Minimum production values:

```dotenv
NODE_ENV=production
API_PORT=4174
DATABASE_URL=postgresql://evfc:CHANGE_ME_STRONG_PASSWORD@127.0.0.1:5432/evfc?schema=public
APP_BASE_URL=https://your-domain.example
TRUST_PROXY_HOPS=1
SITE_URL=https://your-domain.example
CMS_MEDIA_DIR=/var/lib/evfc/cms-media
SMTP_URL=smtps://user:pass@smtp-host:465
EMAIL_FROM=EVFC <verified-sender@your-domain.example>
EMAIL_ENCRYPTION_KEY=<32+ random bytes, base64 or hex>
MFA_ENCRYPTION_KEY=<32+ random bytes, base64 or hex>
```

Notes:

- `APP_BASE_URL` must be the exact public origin. Writes are rejected when the browser
  `Origin` does not match it.
- `TRUST_PROXY_HOPS=1` matches the single nginx hop. Do not raise it without reasoning
  about spoofed forwarding headers.
- Keep `EMAIL_ENCRYPTION_KEY` and `MFA_ENCRYPTION_KEY` stable across deploys. Losing them
  makes stored mailbox passwords and MFA secrets unrecoverable.
- Payment keys may stay empty; the site then correctly reports payments disabled.
- Generate keys with `openssl rand -base64 32`.

## 6. Build the frontend and the server

```bash
sudo -u evfc npm run prisma:generate
sudo -u evfc npm run build:production
```

This writes `dist/` (browser build, sitemap and robots) and `dist-server/` (compiled API).

## 7. Apply database migrations

```bash
sudo -u evfc npm run prisma:migrate:deploy
```

## 8. Create the first Super Admin (private, interactive)

```bash
cd /var/www/ELEGANT
sudo -u evfc npm run admin:bootstrap
```

This refuses non-interactive input and requires a 14-character password. Do not script it
or share the password in chat. Provision a second trusted Super Admin from the dashboard.

## 9. Run the API with systemd

```bash
sudo cp deploy/evfc.service /etc/systemd/system/evfc.service
sudo systemctl daemon-reload
sudo systemctl enable --now evfc
sudo systemctl status evfc
```

The unit reads `/var/www/ELEGANT/.env`, restarts on failure, and allows writes to the
media directory. Confirm `User=evfc` and `ReadWritePaths` match your paths.

## 10. Configure nginx and HTTPS

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo cp deploy/nginx-evfc.conf /etc/nginx/sites-available/evfc
sudo nano /etc/nginx/sites-available/evfc   # replace your-domain.example
sudo ln -s /etc/nginx/sites-available/evfc /etc/nginx/sites-enabled/evfc
sudo certbot --nginx -d your-domain.example
sudo nginx -t && sudo systemctl reload nginx
```

## 11. Verify

```bash
curl -s https://your-domain.example/api/health
# {"status":"ok","database":"connected"}

curl -s -o /dev/null -w '%{http_code}\n' https://your-domain.example/
curl -s -o /dev/null -w '%{http_code}\n' https://your-domain.example/about
```

## Updating

```bash
cd /var/www/ELEGANT
sudo -u evfc git pull
sudo -u evfc npm ci
sudo -u evfc npm run build:production
sudo -u evfc npm run prisma:migrate:deploy
sudo systemctl restart evfc
```

Take a database backup before migrations. Keep the previous release until the new one is
verified.

## Operations notes

- **One API instance.** The rate-limit store is process-local and the background timers
  assume a single process. Do not run multiple replicas without a shared store.
- **Media.** `CMS_MEDIA_DIR` must be durable and outside the public web root. Back it up.
- **Email.** The Messages & Email Center needs authenticated TLS SMTP and, for inbox
  sync, IMAP access. Publish SPF/DKIM/DMARC for the sending domain before enabling.
- **Backups.** Schedule daily PostgreSQL dumps and copy `CMS_MEDIA_DIR` off-server.
- **Logs.** `sudo journalctl -u evfc -f`.
