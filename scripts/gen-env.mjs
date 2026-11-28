#!/usr/bin/env node
// Generates infra/env/{postgres,app,n8n,backup}.env with strong random secrets that agree
// with each other (e.g. the app DB password is the same in postgres.env and app.env).
//
//   node scripts/gen-env.mjs                 # local dev (localhost URLs)
//   node scripts/gen-env.mjs --prod --out /opt/hometech/env
//
// Never overwrites an existing file. Never prints secret values.
// External API keys (OpenAI, Telegram, Gmail, Turnstile, Spaces) are left empty: fill them in by hand.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const prod = args.includes("--prod");
const outIdx = args.indexOf("--out");
const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(outIdx >= 0 ? args[outIdx + 1] : join(here, "..", "infra", "env"));

const secret = (bytes = 32) => randomBytes(bytes).toString("base64url");

const appUrl = prod ? "https://hometech.samkobuilds.com" : "http://localhost:3000";
const n8nHost = prod ? "n8n.samkobuilds.com" : "localhost";
const n8nUrl = prod ? `https://${n8nHost}/` : "http://localhost:5678/";

const s = {
  postgres: secret(24),
  app: secret(24),
  n8nDb: secret(24),
  n8nRw: secret(24),
  assistantRo: secret(24),
  webhook: secret(32),
  auth: secret(32),
  files: secret(32),
  n8nKey: secret(32),
  agentPw: secret(12),
  managerPw: secret(12),
};

const files = {
  "postgres.env": `# Postgres superuser + passwords for the roles created by infra/postgres/init/01-init.sh
POSTGRES_USER=postgres
POSTGRES_PASSWORD=${s.postgres}
POSTGRES_DB=postgres
APP_DB_PASSWORD=${s.app}
N8N_DB_PASSWORD=${s.n8nDb}
N8N_RW_PASSWORD=${s.n8nRw}
ASSISTANT_RO_PASSWORD=${s.assistantRo}
`,
  "app.env": `NODE_ENV=production
APP_URL=${appUrl}
DATABASE_URL=postgres://app:${s.app}@postgres:5432/hometech
BETTER_AUTH_SECRET=${s.auth}
BETTER_AUTH_URL=${appUrl}
# n8n is reached only over the internal Docker network – never from the browser
N8N_BASE_URL=http://n8n:5678
N8N_WEBHOOK_HEADER_NAME=X-HomeTech-Key
N8N_WEBHOOK_SECRET=${s.webhook}
FILE_SIGNING_SECRET=${s.files}
UPLOAD_DIR=/data/uploads
# Number of reverse proxies in front of the app (NPM = 1). 0 locally.
TRUSTED_PROXY_HOPS=${prod ? 1 : 0}
# Cloudflare Turnstile – empty = disabled. Local dev can use Cloudflare's always-pass test keys:
#   site 1x00000000000000000000AA / secret 1x0000000000000000000000000000000AA
# (NEXT_PUBLIC_TURNSTILE_SITE_KEY is accepted as an alias; read at runtime, not baked into the image)
TURNSTILE_SITE_KEY=
TURNSTILE_SECRET_KEY=
# Seeded staff accounts (agent sees tickets; manager also gets the AI assistant)
SEED_AGENT_EMAIL=agent@hometech.example
SEED_AGENT_PASSWORD=${s.agentPw}
SEED_MANAGER_EMAIL=manager@hometech.example
SEED_MANAGER_PASSWORD=${s.managerPw}
# Your own inbox: put on orders HT-10421 and HT-10427 so reply emails reach you
DEMO_CUSTOMER_EMAIL=
`,
  "n8n.env": `DB_TYPE=postgresdb
DB_POSTGRESDB_HOST=postgres
DB_POSTGRESDB_PORT=5432
DB_POSTGRESDB_DATABASE=n8n
DB_POSTGRESDB_USER=n8n
DB_POSTGRESDB_PASSWORD=${s.n8nDb}
N8N_ENCRYPTION_KEY=${s.n8nKey}
N8N_HOST=${n8nHost}
N8N_PORT=5678
N8N_PROTOCOL=${prod ? "https" : "http"}
WEBHOOK_URL=${n8nUrl}
N8N_EDITOR_BASE_URL=${n8nUrl}
N8N_PROXY_HOPS=${prod ? 1 : 0}
N8N_SECURE_COOKIE=${prod ? "true" : "false"}
GENERIC_TIMEZONE=Europe/Sofia
TZ=Europe/Sofia
N8N_DIAGNOSTICS_ENABLED=false
N8N_PERSONALIZATION_ENABLED=false
N8N_BLOCK_ENV_ACCESS_IN_NODE=true
N8N_RESTRICT_FILE_ACCESS_TO=/data/uploads;/opt/hometech
EXECUTIONS_DATA_PRUNE=true
EXECUTIONS_DATA_MAX_AGE=336
# ---- bootstrap values (read once by infra/n8n/entrypoint.sh to create n8n Credentials) ----
HT_DB_RW_PASSWORD=${s.n8nRw}
HT_DB_RO_PASSWORD=${s.assistantRo}
HT_WEBHOOK_HEADER_NAME=X-HomeTech-Key
HT_WEBHOOK_SECRET=${s.webhook}
HT_OPENAI_API_KEY=
HT_TELEGRAM_BOT_TOKEN=
HT_GMAIL_CLIENT_ID=
HT_GMAIL_CLIENT_SECRET=
# ---- non-secret workflow settings (substituted into workflow JSON at import) ----
HT_TELEGRAM_CHAT_ID=
HT_MANAGER_EMAIL=
HT_APP_URL=${appUrl}
HT_CHAT_MODEL=gpt-6-luna
HT_STRONG_MODEL=gpt-6.1-terra
HT_EMBEDDING_MODEL=text-embedding-3-small
`,
  "backup.env": `PGHOST=postgres
PGUSER=postgres
PGPASSWORD=${s.postgres}
TZ=Europe/Sofia
# daily run time (HH:MM, container TZ)
BACKUP_TIME=03:15
RETENTION_DAYS=7
REMOTE_RETENTION_DAYS=30
# DigitalOcean Spaces (S3-compatible). Leave SPACES_BUCKET empty to keep backups local only.
SPACES_BUCKET=
RCLONE_CONFIG_SPACES_TYPE=s3
RCLONE_CONFIG_SPACES_PROVIDER=DigitalOcean
RCLONE_CONFIG_SPACES_ENDPOINT=fra1.digitaloceanspaces.com
RCLONE_CONFIG_SPACES_ACCESS_KEY_ID=
RCLONE_CONFIG_SPACES_SECRET_ACCESS_KEY=
RCLONE_CONFIG_SPACES_ACL=private
`,
};

// --example: write committed *.env.example files – every generated secret blanked, defaults kept.
if (args.includes("--example")) {
  const secrets = Object.values(s);
  for (const [name, body] of Object.entries(files)) {
    const blank = body
      .split("\n")
      .map((line) => {
        const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
        if (!m) return line;
        const [, key, value] = m;
        return secrets.some((x) => value.includes(x)) ? `${key}=` : line;
      })
      .join("\n");
    writeFileSync(join(outDir, `${name}.example`), blank);
    console.log(`wrote  ${join(outDir, `${name}.example`)}`);
  }
  process.exit(0);
}

mkdirSync(outDir, { recursive: true });
for (const [name, body] of Object.entries(files)) {
  const path = join(outDir, name);
  if (existsSync(path)) {
    console.log(`skip   ${path} (already exists)`);
    continue;
  }
  writeFileSync(path, body, { mode: 0o600 });
  try { chmodSync(path, 0o600); } catch { /* windows */ }
  console.log(`wrote  ${path}`);
}
console.log("\nFill in the empty external keys by hand (OpenAI, Telegram, Gmail, Turnstile, Spaces, DEMO_CUSTOMER_EMAIL).");
console.log("Staff passwords are inside app.env – read them there, they are not printed.");
