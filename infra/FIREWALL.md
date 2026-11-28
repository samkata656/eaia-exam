# DigitalOcean Cloud Firewall – `hometech-fw`

Attached to the droplet. The Cloud Firewall sits **outside** the droplet, so Docker can't bypass it
(Docker-published ports skip `ufw`, but not the Cloud Firewall).

## Inbound rules

| Type | Protocol | Port | Sources | Why |
|---|---|---|---|---|
| SSH | TCP | 22 | **your IP only** (`x.x.x.x/32`) | team login, SSH tunnel to NPM admin |
| HTTP | TCP | 80 | All IPv4, All IPv6 | Let's Encrypt HTTP-01 + redirect to HTTPS |
| HTTPS | TCP | 443 | All IPv4, All IPv6 | app + n8n through NGINX Proxy Manager |
| Custom | TCP | 9443 | **your IP only** | Portainer (releases) |

Everything else is closed. **Not opened:** 81 (NPM admin – bound to `127.0.0.1` on the droplet, reach it with
`ssh -L 81:localhost:81 deploy@178.62.223.241` then open http://localhost:81), 5432 (Postgres), 5678 (n8n), 3000 (app).

## Outbound
All TCP/UDP/ICMP allowed (OpenAI, Gmail, Telegram, Cloudflare Turnstile, DO Spaces, Let's Encrypt, GHCR pulls).

## Verify from your laptop
```powershell
Test-NetConnection 178.62.223.241 -Port 443   # True
Test-NetConnection 178.62.223.241 -Port 5432  # False
Test-NetConnection 178.62.223.241 -Port 5678  # False
Test-NetConnection 178.62.223.241 -Port 81    # False
```
From another network (e.g. phone hotspot) ports 22 and 9443 must also be closed.

Screenshot of these rules goes into the exam email (bonus requirement).
