// Writes n8n credential + workflow import files into the directory given as argv[2].
// Secrets come from HT_* env vars and are encrypted by n8n on import (N8N_ENCRYPTION_KEY).
// Credential IDs are fixed so the committed workflow JSON can reference them.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2];
const env = process.env;
const WF_DIR = "/opt/hometech/workflows";

const creds = [];
const add = (id, name, type, data, required) => {
  if (required.some((k) => !env[k])) {
    console.log(`[bootstrap] skip credential "${name}" (missing ${required.filter((k) => !env[k]).join(", ")})`);
    return;
  }
  creds.push({ id, name, type, data });
};

const pg = (user, password) => ({
  host: "postgres",
  port: 5432,
  database: "hometech",
  user,
  password,
  ssl: "disable",
  maxConnections: 10,
});

add("htPgRw000000001", "HomeTech Postgres (n8n_rw)", "postgres", pg("n8n_rw", env.HT_DB_RW_PASSWORD), ["HT_DB_RW_PASSWORD"]);
add("htPgRo000000001", "HomeTech Postgres (assistant_ro)", "postgres", pg("assistant_ro", env.HT_DB_RO_PASSWORD), ["HT_DB_RO_PASSWORD"]);
add(
  "htHdrAuth000001",
  "HomeTech Webhook Header Auth",
  "httpHeaderAuth",
  { name: env.HT_WEBHOOK_HEADER_NAME || "X-HomeTech-Key", value: env.HT_WEBHOOK_SECRET },
  ["HT_WEBHOOK_SECRET"],
);
add("htOpenAi0000001", "HomeTech OpenAI", "openAiApi", { apiKey: env.HT_OPENAI_API_KEY }, ["HT_OPENAI_API_KEY"]);
add("htTelegram00001", "HomeTech Telegram Bot", "telegramApi", { accessToken: env.HT_TELEGRAM_BOT_TOKEN }, ["HT_TELEGRAM_BOT_TOKEN"]);

writeFileSync(join(out, "credentials.json"), JSON.stringify(creds), { mode: 0o600 });

// OAuth credentials hold tokens obtained in the UI ("Sign in with Google"), so import them only once.
const once = [];
if (env.HT_GMAIL_CLIENT_ID && env.HT_GMAIL_CLIENT_SECRET && !existsSync("/home/node/.n8n/.ht-oauth-imported")) {
  once.push({
    id: "htGmail00000001",
    name: "HomeTech Gmail",
    type: "gmailOAuth2",
    data: { clientId: env.HT_GMAIL_CLIENT_ID, clientSecret: env.HT_GMAIL_CLIENT_SECRET },
  });
}
if (once.length) writeFileSync(join(out, "credentials-once.json"), JSON.stringify(once), { mode: 0o600 });

// Non-secret settings substituted into workflow JSON: "__HT_TELEGRAM_CHAT_ID__" -> value.
const placeholders = {
  __HT_TELEGRAM_CHAT_ID__: env.HT_TELEGRAM_CHAT_ID || "0",
  __HT_MANAGER_EMAIL__: env.HT_MANAGER_EMAIL || "manager@hometech.example",
  __HT_APP_URL__: env.HT_APP_URL || "http://localhost:3000",
  __HT_CHAT_MODEL__: env.HT_CHAT_MODEL || "gpt-6-luna",
  __HT_STRONG_MODEL__: env.HT_STRONG_MODEL || env.HT_CHAT_MODEL || "gpt-6-luna",
  __HT_N8N_URL__: env.WEBHOOK_URL || "http://localhost:5678/",
  __HT_EMBEDDING_MODEL__: env.HT_EMBEDDING_MODEL || "text-embedding-3-small",
};
const jsonEscape = (v) => JSON.stringify(String(v)).slice(1, -1);

mkdirSync(join(out, "workflows"), { recursive: true });
const publish = [];
for (const f of readdirSync(WF_DIR).filter((f) => f.endsWith(".json"))) {
  let text = readFileSync(join(WF_DIR, f), "utf8");
  for (const [k, v] of Object.entries(placeholders)) text = text.split(k).join(jsonEscape(v));
  const wf = JSON.parse(text); // fail fast on broken JSON
  if (wf.active === true && wf.id) {
    // sub-workflows (Execute Workflow Trigger) must be published before the workflows that call them
    const isSub = (wf.nodes || []).some((n) => n.type === "n8n-nodes-base.executeWorkflowTrigger");
    isSub ? publish.unshift(wf.id) : publish.push(wf.id);
  }
  writeFileSync(join(out, "workflows", f), text, { mode: 0o600 });
}
// trailing newline on every id, or `while read` in entrypoint.sh skips the last one
writeFileSync(join(out, "publish.txt"), publish.map((id) => id + "\n").join(""), { mode: 0o600 });
console.log(`[bootstrap] ${creds.length + once.length} credential(s), ${readdirSync(join(out, "workflows")).length} workflow(s) prepared`);
