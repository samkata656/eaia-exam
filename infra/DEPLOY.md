# Deploy runbook – droplet 178.62.223.241

Already done once: cloud-init hardening, Cloud Firewall, Docker, swap, `/opt/hometech/env/*.env` (chmod 600, generated with
`node scripts/gen-env.mjs --prod`), standalone Portainer with `/opt/hometech/env` mounted read-only, DNS A records
`hometech` and `n8n` → droplet (Vercel DNS).

## 1. First release in Portainer (https://178.62.223.241:9443)

Stacks → **Add stack**
- Name: `eaia-exam` (containers are then called `eaia-exam-*`)
- Build method: **Repository**
  - URL: `https://github.com/samkata656/eaia-exam`
  - Reference: `refs/tags/v1.0.0`
  - Compose path: `infra/docker-compose.yml`
- Environment variables:
  - `APP_VERSION` = `1.0.0`
  - `ENV_DIR` = `/opt/hometech/env`
- **Deploy the stack.** `migrate` runs once (migrations, grants, seed) and exits; then `app` and `n8n` start.
  n8n imports + publishes all workflows on start (~1 min).

## 2. NGINX Proxy Manager (admin only via SSH tunnel)

```powershell
ssh -L 8181:localhost:81 deploy@178.62.223.241
```
Open http://localhost:8181, create the admin account on first login.

**Proxy host 1 – app**
- Domain: `hometech.samkobuilds.com` → scheme `http`, host `app`, port `3000`
- Block common exploits: on · Websockets: off
- SSL: *Request a new certificate* (Let's Encrypt), Force SSL, HTTP/2, HSTS
- Advanced:
  ```nginx
  client_max_body_size 6m;          # 5 MB photo uploads
  proxy_buffering off;              # Server-Sent Events (live dashboard)
  proxy_read_timeout 3600s;
  add_header X-Robots-Tag "noindex" always;
  ```

**Proxy host 2 – n8n**
- Domain: `n8n.samkobuilds.com` → scheme `http`, host `n8n`, port `5678`
- Block common exploits: on · **Websockets: on** (editor live updates)
- SSL: Let's Encrypt, Force SSL, HTTP/2, HSTS
- Advanced:
  ```nginx
  # Production webhooks are only for the app (internal network). Approval forms
  # (/webhook-waiting/, /form-waiting/) must stay public for Telegram.
  location /webhook/      { return 403; }
  location /webhook-test/ { return 403; }
  ```

## 3. n8n (https://n8n.samkobuilds.com)
1. Create the owner account.
2. Credentials → **HomeTech Gmail** → *Sign in with Google* (redirect URI `https://n8n.samkobuilds.com/rest/oauth2-credential/callback` is already on the OAuth client).
3. Open **HT · WF-0 Knowledge base ingest** → *Execute workflow* (loads the handbook into `kb_documents`).

## 4. Verify
```powershell
curl.exe -s https://hometech.samkobuilds.com/api/health
curl.exe -s -o NUL -w "%{http_code}`n" -X POST https://n8n.samkobuilds.com/webhook/ht-intake   # 403
Test-NetConnection 178.62.223.241 -Port 5432    # False
```
Submit a request on the form, approve one in Telegram, check the dashboard updates live.

## 5. Backup & restore drill
```bash
docker exec eaia-exam-backup-1 backup.sh                       # manual run, prints dump sizes
docker exec eaia-exam-backup-1 restore.sh latest hometech_restore_test   # restores into a scratch DB, compares row counts, drops it
```

## Next releases
`git tag vX.Y.Z && git push origin vX.Y.Z` → Actions builds images → Portainer: stack → *Editor* → set `APP_VERSION` →
*Update the stack* with **Re-pull image and redeploy**. Rollback: set the previous version.
