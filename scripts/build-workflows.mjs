#!/usr/bin/env node
/**
 * Generates n8n/workflows/*.json from compact definitions, so that
 *   - every AI system prompt comes from prompts/*.md (single source of truth)
 *   - WF-1 (edited in the n8n UI) gets its system prompts re-synced from prompts/*.md
 *   - credential IDs, webhook paths and the Error Workflow are consistent everywhere.
 *
 *   node scripts/build-workflows.mjs          (writes n8n/workflows/)
 *   node scripts/build-workflows.mjs --check  (fails if the committed JSON is stale – used in CI)
 *
 * Placeholders like __HT_CHAT_MODEL__ are replaced with env values when n8n imports them
 * (infra/n8n/bootstrap.mjs). Target: n8n 2.49.x.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "n8n", "workflows");
const check = process.argv.includes("--check");

// ------------------------------------------------------------------ sources
const prompt = (file, heading = "System prompt") => {
  const md = readFileSync(join(ROOT, "prompts", file), "utf8").replace(/\r\n/g, "\n");
  const idx = md.indexOf(`## ${heading}`);
  if (idx < 0) throw new Error(`${file}: missing "## ${heading}"`);
  const m = md.slice(idx).match(/```text\n([\s\S]*?)\n```/);
  if (!m) throw new Error(`${file}: no \`\`\`text block under ${heading}`);
  return m[1];
};

// ------------------------------------------------------------------ constants
const CRED = {
  rw: { postgres: { id: "htPgRw000000001", name: "HomeTech Postgres (n8n_rw)" } },
  ro: { postgres: { id: "htPgRo000000001", name: "HomeTech Postgres (assistant_ro)" } },
  header: { httpHeaderAuth: { id: "htHdrAuth000001", name: "HomeTech Webhook Header Auth" } },
  openai: { openAiApi: { id: "htOpenAi0000001", name: "HomeTech OpenAI" } },
  telegram: { telegramApi: { id: "htTelegram00001", name: "HomeTech Telegram Bot" } },
  gmail: { gmailOAuth2: { id: "htGmail00000001", name: "HomeTech Gmail" } },
};
const WF = {
  ingest: "htWfIngest00001",
  intake: "htWfIntake00001",
  reply: "htWfReply000001",
  send: "htWfSend0000001",
  assistant: "htWfAssist00001",
  report: "htWfReport00001",
  error: "htWfError000001",
};
const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 2000 };
const SETTINGS = {
  executionOrder: "v1",
  errorWorkflow: WF.error,
  timezone: "Europe/Sofia",
  saveDataErrorExecution: "all",
  saveDataSuccessExecution: "all",
  saveManualExecutions: true,
  callerPolicy: "workflowsFromSameOwner",
};

// ------------------------------------------------------------------ builder
function workflow(id, name, { active = false, tags = [] } = {}) {
  const nodes = [];
  const connections = {};
  const uid = (s) => {
    const h = createHash("sha1").update(`${id}:${s}`).digest("hex");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
  };
  const api = {
    add(nodeName, type, typeVersion, parameters, position, extra = {}) {
      nodes.push({ id: uid(nodeName), name: nodeName, type, typeVersion, position, parameters, ...extra });
      return nodeName;
    },
    /** main connection; fromOut = output index of the source */
    link(from, to, fromOut = 0, toIn = 0) {
      connections[from] ??= {};
      connections[from].main ??= [];
      while (connections[from].main.length <= fromOut) connections[from].main.push([]);
      connections[from].main[fromOut].push({ node: to, type: "main", index: toIn });
    },
    /** AI sub-node connection (ai_languageModel, ai_tool, ai_embedding, ...) */
    ai(from, to, kind) {
      connections[from] ??= {};
      connections[from][kind] ??= [[]];
      connections[from][kind][0].push({ node: to, type: kind, index: 0 });
    },
    build() {
      return {
        id,
        name,
        active,
        nodes,
        connections,
        settings: SETTINGS_FOR(id),
        pinData: {},
        meta: { templateCredsSetupCompleted: true },
        tags: [],
        versionId: uid("version"),
      };
    },
  };
  return api;
}
const SETTINGS_FOR = (id) => (id === WF.error ? { ...SETTINGS, errorWorkflow: undefined } : SETTINGS);

// common node factories ------------------------------------------------
const T = {
  webhook: "n8n-nodes-base.webhook",
  respond: "n8n-nodes-base.respondToWebhook",
  code: "n8n-nodes-base.code",
  pg: "n8n-nodes-base.postgres",
  pgTool: "n8n-nodes-base.postgresTool",
  sw: "n8n-nodes-base.switch",
  exec: "n8n-nodes-base.executeWorkflow",
  execTrigger: "n8n-nodes-base.executeWorkflowTrigger",
  gmail: "n8n-nodes-base.gmail",
  telegram: "n8n-nodes-base.telegram",
  readFile: "n8n-nodes-base.readWriteFile",
  extract: "n8n-nodes-base.extractFromFile",
  manual: "n8n-nodes-base.manualTrigger",
  schedule: "n8n-nodes-base.scheduleTrigger",
  errorTrigger: "n8n-nodes-base.errorTrigger",
  stop: "n8n-nodes-base.stopAndError",
  sticky: "n8n-nodes-base.stickyNote",
  chat: "@n8n/n8n-nodes-langchain.lmChatOpenAi",
  embed: "@n8n/n8n-nodes-langchain.embeddingsOpenAi",
  pgv: "@n8n/n8n-nodes-langchain.vectorStorePGVector",
  loader: "@n8n/n8n-nodes-langchain.documentDefaultDataLoader",
  splitter: "@n8n/n8n-nodes-langchain.textSplitterRecursiveCharacterTextSplitter",
  agent: "@n8n/n8n-nodes-langchain.agent",
  chain: "@n8n/n8n-nodes-langchain.chainLlm",
  parser: "@n8n/n8n-nodes-langchain.outputParserStructured",
  sentiment: "@n8n/n8n-nodes-langchain.sentimentAnalysis",
  classifier: "@n8n/n8n-nodes-langchain.textClassifier",
  memory: "@n8n/n8n-nodes-langchain.memoryPostgresChat",
  summarize: "@n8n/n8n-nodes-langchain.chainSummarization",
};

const webhookParams = (path, responseMode = "responseNode") => ({
  httpMethod: "POST",
  path,
  authentication: "headerAuth",
  responseMode,
  options: {},
});
// gpt-6 family are reasoning models: temperature is fixed at 1, steer with reasoning effort instead.
// Tool-using agents need the Responses API (Chat Completions rejects tools + reasoning_effort).
const chatModel = (model = "__HT_CHAT_MODEL__", reasoningEffort = "low", responses = false) => ({
  model: { __rl: true, mode: "id", value: model },
  responsesApiEnabled: responses,
  options: { modelSupportsReasoning: true, reasoningEffort, timeout: 90000, maxRetries: 2 },
});
const sql = (query, replacement) => ({
  operation: "executeQuery",
  query,
  options: replacement ? { queryReplacement: replacement } : {},
});
const respondJson = (body, code = 200) => ({
  respondWith: "json",
  responseBody: body,
  options: { responseCode: code },
});
const sticky = (w, name, content, position, width = 360, height = 220) =>
  w.add(name, T.sticky, 1, { content, width, height, color: 7 }, position);

// ===================================================================== WF-0 KB ingest
function buildIngest() {
  const w = workflow(WF.ingest, "HT · WF-0 Knowledge base ingest", { active: true, tags: ["hometech"] });
  sticky(w, "About", "## WF-0 – Knowledge base ingest\nLoads `n8n/kb/handbook.md` (Appendix A), splits it per section, embeds with OpenAI and stores the chunks in `kb_documents` (PGVector).\n\n**Idempotent:** deletes all rows with `metadata.source = hometech-handbook` first, so re-runs never create duplicates.", [-60, -260], 440);
  w.add("Run manually", T.manual, 1, {}, [0, 0]);
  w.add("Webhook (re-ingest)", T.webhook, 2.1, webhookParams("ht-ingest", "lastNode"), [0, 200], { webhookId: "5a6f0c1e-ht-ingest", credentials: CRED.header });
  w.add("Read handbook", T.readFile, 1.1, { operation: "read", fileSelector: "/opt/hometech/kb/handbook.md", options: {} }, [240, 100]);
  w.add("Delete old chunks", T.pg, 2.6, sql("DELETE FROM kb_documents WHERE metadata->>'source' = 'hometech-handbook';"), [720, 100], { credentials: CRED.rw, alwaysOutputData: true, executeOnce: true, ...RETRY });
  w.add("File to text", T.extract, 1.1, { operation: "text", destinationKey: "markdown", options: {} }, [480, 100], {});
  w.add(
    "Split into sections",
    T.code,
    2,
    {
      jsCode: `// One chunk per handbook section (## ...) and per FAQ entry (### ...), with section metadata.
const md = String($('File to text').first().json.markdown || '').replace(/\\r\\n/g, '\\n');
const out = [];
let section = null, buf = [];
const flush = () => { const text = buf.join('\\n').trim(); if (section && text) out.push({ json: { section, text: section + '\\n' + text, source: 'hometech-handbook' } }); buf = []; };
let parent = '';
for (const line of md.split('\\n')) {
  if (line.startsWith('## ')) { flush(); parent = line.slice(3).trim(); section = parent; continue; }
  if (line.startsWith('### ')) { flush(); section = parent + ' – ' + line.slice(4).trim(); continue; }
  if (line.startsWith('# ')) continue;
  buf.push(line);
}
flush();
if (!out.length) throw new Error('Handbook is empty – nothing to ingest');
return out.map((o, i) => ({ json: { ...o.json, chunk: i } }));`,
    },
    [960, 100],
  );
  w.add(
    "Store in kb_documents",
    T.pgv,
    1.4,
    {
      mode: "insert",
      tableName: "kb_documents",
      embeddingBatchSize: 50,
      options: { skipInitializationCheck: true },
    },
    [1220, 100],
    { credentials: CRED.rw, ...RETRY },
  );
  w.add("OpenAI embeddings", T.embed, 1.2, { model: "__HT_EMBEDDING_MODEL__", options: { dimensions: 1536 } }, [1140, 320], { credentials: CRED.openai });
  w.add(
    "Section loader",
    T.loader,
    1.1,
    {
      jsonMode: "expressionData",
      jsonData: "={{ $json.text }}",
      textSplittingMode: "custom",
      options: {
        metadata: {
          metadataValues: [
            { name: "source", value: "={{ $json.source }}" },
            { name: "section", value: "={{ $json.section }}" },
            { name: "chunk", value: "={{ $json.chunk }}" },
          ],
        },
      },
    },
    [1300, 320],
  );
  w.add("Text splitter", T.splitter, 1, { chunkSize: 1200, chunkOverlap: 100, options: { splitCode: "markdown" } }, [1380, 520]);
  w.add("Result", T.code, 2, { jsCode: "return [{ json: { ok: true, source: 'hometech-handbook', chunks: $input.all().length } }];" }, [1500, 100]);

  w.link("Run manually", "Read handbook");
  w.link("Webhook (re-ingest)", "Read handbook");
  w.link("Read handbook", "File to text");
  // Guard BEFORE the delete: an empty/broken handbook must never wipe the existing knowledge base.
  w.add("Handbook has sections?", T.sw, 3.2, { mode: "expression", numberOutputs: 2, output: "={{ /^## /m.test(String($json.markdown || '')) ? 0 : 1 }}" }, [600, 260]);
  w.add(
    "Stop: handbook empty",
    T.stop,
    1,
    { errorType: "errorMessage", errorMessage: "Handbook has no '## ' sections – nothing was ingested and the existing knowledge base was kept. Check n8n/kb/handbook.md." },
    [820, 360],
  );
  w.link("File to text", "Handbook has sections?");
  w.link("Handbook has sections?", "Delete old chunks", 0);
  w.link("Handbook has sections?", "Stop: handbook empty", 1);
  w.link("Delete old chunks", "Split into sections");
  w.link("Split into sections", "Store in kb_documents");
  w.link("Store in kb_documents", "Result");
  w.ai("OpenAI embeddings", "Store in kb_documents", "ai_embedding");
  w.ai("Section loader", "Store in kb_documents", "ai_document");
  w.ai("Text splitter", "Section loader", "ai_textSplitter");
  return w.build();
}

// ===================================================================== WF-1 Intake & triage
// WF-1 is maintained in the n8n editor (no Code nodes; canvas layout matters), so it is NOT generated here.
// The committed n8n/workflows/wf1-intake-triage.json is the source; this only re-syncs its system prompts
// from prompts/*.md so the prompt files stay the single source of truth (and --check catches drift).
function refreshIntake() {
  const wf = JSON.parse(readFileSync(join(OUT, "wf1-intake-triage.json"), "utf8"));
  const node = (name) => {
    const n = wf.nodes.find((x) => x.name === name);
    if (!n) throw new Error(`wf1-intake-triage.json: node "${name}" not found`);
    return n.parameters;
  };
  node("Guardrails: jailbreak").guardrails.jailbreak.value.prompt = prompt("injection-guard.md").split("# Output Format")[0].trim();
  node("Describe photo").messages.messageValues[0].message = prompt("vision.md");
  node("Sentiment Analysis").options.systemPromptTemplate = prompt("sentiment.md");
  node("Department classifier").options.systemPromptTemplate = prompt("classifier.md");
  node("Triage agent (RAG)").options.systemMessage = prompt("triage-agent.md");
  return wf;
}

// ===================================================================== WF-2 Reply & approval
const SUBJECT = `={{ ({ bg: 'Отговор на запитване ', en: 'Reply to your request ', de: 'Antwort auf Ihre Anfrage ' }[$json.ticket.language] || 'Reply to your request ') + $json.ticket.ticket_no + ' · HomeTech' }}`;
function buildReply() {
  const w = workflow(WF.reply, "HT · WF-2 Reply & human approval", { active: true, tags: ["hometech"] });
  sticky(w, "About", "## WF-2 – Reply & human approval\nCalled by WF-1 (no wait).\n- **Waiting for approval** → Telegram *Send and Wait* with a custom form (decision, edited reply prefilled with the AI draft, comment) → update ticket → Gmail.\n- **Auto-answered / Rejected** → Gmail right away.\n\nEmail failures are logged to `error_log` and the ticket goes to Manual review.", [-60, -300], 460, 240);
  w.add("From WF-1", T.execTrigger, 1.1, { inputSource: "passthrough" }, [0, 0]);
  w.add("Needs approval?", T.sw, 3.2, { mode: "expression", numberOutputs: 2, output: "={{ $json.ticket.status === 'Waiting for approval' ? 0 : 1 }}" }, [220, 0]);
  w.add(
    "Ask staff on Telegram",
    T.telegram,
    1.2,
    {
      resource: "message",
      operation: "sendAndWait",
      chatId: "__HT_TELEGRAM_CHAT_ID__",
      message:
        "={{ '🔶 Approval needed · ' + $json.ticket.ticket_no + ' · ' + $json.ticket.urgency + ' urgency\\n' + 'Rule ' + $json.decision.rule + ': ' + $json.decision.reason + '\\n\\n' + 'Customer: ' + $json.ticket.customer_name + ' (' + $json.ticket.order_no + ')\\n' + 'Dept: ' + ($json.ticket.department || '-') + ' · Sentiment: ' + ($json.ticket.sentiment || '-') + ' ' + ($json.ticket.sentiment_strength ?? '') + '\\n' + 'Summary: ' + ($json.ticket.ai_summary || '-') + '\\n\\n' + 'Message: ' + $json.ticket.message.slice(0, 600) }}",
      responseType: "customForm",
      defineForm: "json",
      jsonOutput:
        "={{ JSON.stringify([ { fieldLabel: 'Decision', fieldType: 'dropdown', requiredField: true, fieldOptions: { values: [ { option: 'Approve & send' }, { option: 'Reject' } ] } }, { fieldLabel: 'Reply to customer', fieldType: 'textarea', defaultValue: $json.ticket.ai_draft || '' }, { fieldLabel: 'Comment (internal)', fieldType: 'textarea' } ]) }}",
      options: {
        messageButtonLabel: "Review & decide",
        responseFormTitle: "={{ 'HomeTech · ' + $json.ticket.ticket_no }}",
        responseFormDescription: "={{ 'AI draft is prefilled – edit if needed. ' + $json.decision.reason }}",
        responseFormButtonLabel: "Submit decision",
        appendAttribution: false,
      },
    },
    [460, -120],
    { credentials: CRED.telegram, webhookId: "7c2d9e10-ht-approval", ...RETRY },
  );
  w.add(
    "Apply decision",
    T.code,
    2,
    {
      jsCode: `const ctx = $('From WF-1').first().json;
const d = $input.first().json.data || {};
const approved = String(d['Decision'] || '').startsWith('Approve');
const edited = String(d['Reply to customer'] || '').trim();
const comment = String(d['Comment (internal)'] || '').trim();
const reply = edited || ctx.ticket.ai_draft || '';
const send = approved ? !!reply : !!edited; // reject without text = no email, human follows up
const status = approved ? 'Approved & sent' : 'Rejected';
const reason = (approved ? 'Approved in Telegram' : 'Rejected in Telegram') + (comment ? ' – ' + comment : '') + (!send ? ' (no email sent)' : '');
return [{ json: { ...ctx, ticket: { ...ctx.ticket, final_reply: send ? reply : null, status, status_reason: reason }, send, handledBy: 'Telegram approval' } }];`,
    },
    [700, -120],
  );
  w.add("Auto reply", T.code, 2, { jsCode: "const ctx = $input.first().json;\nreturn [{ json: { ...ctx, send: !!ctx.ticket.final_reply, handledBy: 'AI (automatic, ' + ctx.decision.rule + ')' } }];" }, [460, 120]);
  w.add("Send email?", T.sw, 3.2, { mode: "expression", numberOutputs: 2, output: "={{ $json.send ? 0 : 1 }}" }, [940, 0]);
  w.add(
    "Email customer",
    T.gmail,
    2.2,
    {
      resource: "message",
      operation: "send",
      sendTo: "={{ $json.ticket.customer_email }}",
      subject: SUBJECT,
      emailType: "text",
      message: "={{ $json.ticket.final_reply }}",
      options: { appendAttribution: false, senderName: "HomeTech Support" },
    },
    [1180, -100],
    { credentials: CRED.gmail, ...RETRY, onError: "continueErrorOutput" },
  );
  w.add(
    "Mark replied",
    T.pg,
    2.6,
    sql(
      "UPDATE tickets SET status = $2::ticket_status, final_reply = $3, status_reason = COALESCE($4, status_reason), handled_by = $5, replied_at = now() WHERE id = $1::uuid;",
      "={{ [ $('Send email?').item.json.ticket.id, $('Send email?').item.json.ticket.status, $('Send email?').item.json.ticket.final_reply, $('Send email?').item.json.ticket.status_reason, $('Send email?').item.json.handledBy ] }}",
    ),
    [1420, -100],
    { credentials: CRED.rw, ...RETRY },
  );
  w.add(
    "Save decision (no email)",
    T.pg,
    2.6,
    sql("UPDATE tickets SET status = $2::ticket_status, status_reason = $3, handled_by = $4 WHERE id = $1::uuid;", "={{ [ $json.ticket.id, $json.ticket.status, $json.ticket.status_reason, $json.handledBy ] }}"),
    [1180, 120],
    { credentials: CRED.rw, ...RETRY },
  );
  w.add(
    "Email failed → log",
    T.pg,
    2.6,
    sql(
      "WITH e AS (INSERT INTO error_log (workflow, node, message, execution_id) VALUES ($1, 'Email customer', $2, $3)) UPDATE tickets SET status = 'Manual review', status_reason = 'Email could not be sent: ' || $2 WHERE id = $4::uuid;",
      "={{ [ $workflow.name, String($json.error?.message || $json.error || 'unknown').slice(0, 400), $execution.id, $('Send email?').item.json.ticket.id ] }}",
    ),
    [1420, 120],
    { credentials: CRED.rw, ...RETRY },
  );
  w.link("From WF-1", "Needs approval?");
  w.link("Needs approval?", "Ask staff on Telegram", 0);
  w.link("Needs approval?", "Auto reply", 1);
  w.link("Ask staff on Telegram", "Apply decision");
  w.link("Apply decision", "Send email?");
  w.link("Auto reply", "Send email?");
  w.link("Send email?", "Email customer", 0);
  w.link("Send email?", "Save decision (no email)", 1);
  w.link("Email customer", "Mark replied", 0);
  w.link("Email customer", "Email failed → log", 1);
  return w.build();
}

// ===================================================================== WF-4 Dashboard send
function buildSend() {
  const w = workflow(WF.send, "HT · WF-4 Send reply from dashboard", { active: true, tags: ["hometech"] });
  sticky(w, "About", "## WF-4 – Send from dashboard\nThe staff dashboard (server-side API route, Header Auth) posts `{ticketNo, reply, staffName}`. Emails the edited reply and sets **Approved & sent**.", [-60, -240], 420, 180);
  w.add("Webhook", T.webhook, 2.1, webhookParams("ht-send"), [0, 0], { webhookId: "3e1a4b77-ht-send", credentials: CRED.header });
  w.add(
    "Load ticket",
    T.pg,
    2.6,
    sql("SELECT id, ticket_no, customer_email, customer_name, language, status FROM tickets WHERE ticket_no = $1 LIMIT 1;", "={{ [ String($json.body.ticketNo || '') ] }}"),
    [220, 0],
    { credentials: CRED.rw, alwaysOutputData: true, ...RETRY },
  );
  w.add(
    "Validate",
    T.code,
    2,
    {
      jsCode: `const b = $('Webhook').first().json.body || {};
const t = $input.first().json;
const reply = String(b.reply || '').trim();
const staff = String(b.staffName || 'Support agent').slice(0, 120);
let error = null;
if (!t || !t.id) error = 'NOT_FOUND';
else if (reply.length < 5 || reply.length > 5000) error = 'INVALID_REPLY';
else if (t.status === 'Closed') error = 'CLOSED';
return [{ json: { error, ticket: t && t.id ? { ...t, final_reply: reply } : null, staff } }];`,
    },
    [440, 0],
  );
  w.add("Valid?", T.sw, 3.2, { mode: "expression", numberOutputs: 2, output: "={{ $json.error ? 1 : 0 }}" }, [660, 0]);
  w.add("Respond: invalid", T.respond, 1.5, respondJson("={{ { ok: false, code: $json.error } }}", 400), [880, 180]);
  w.add(
    "Email customer",
    T.gmail,
    2.2,
    {
      resource: "message",
      operation: "send",
      sendTo: "={{ $json.ticket.customer_email }}",
      subject: SUBJECT,
      emailType: "text",
      message: "={{ $json.ticket.final_reply }}",
      options: { appendAttribution: false, senderName: "HomeTech Support" },
    },
    [880, -100],
    { credentials: CRED.gmail, ...RETRY, onError: "continueErrorOutput" },
  );
  w.add(
    "Mark sent",
    T.pg,
    2.6,
    sql(
      "UPDATE tickets SET status = 'Approved & sent', final_reply = $2, handled_by = $3, status_reason = 'Edited and sent from the dashboard', replied_at = now() WHERE id = $1::uuid RETURNING ticket_no;",
      "={{ [ $('Valid?').item.json.ticket.id, $('Valid?').item.json.ticket.final_reply, $('Valid?').item.json.staff ] }}",
    ),
    [1120, -100],
    { credentials: CRED.rw, ...RETRY },
  );
  w.add("Respond: sent", T.respond, 1.5, respondJson("={{ { ok: true, ticketNo: $json.ticket_no } }}", 200), [1340, -100]);
  w.add(
    "Log email error",
    T.pg,
    2.6,
    sql("INSERT INTO error_log (workflow, node, message, execution_id) VALUES ($1, 'Email customer', $2, $3);", "={{ [ $workflow.name, String($json.error?.message || $json.error || 'unknown').slice(0, 400), $execution.id ] }}"),
    [1120, 100],
    { credentials: CRED.rw, alwaysOutputData: true, ...RETRY },
  );
  w.add("Respond: email failed", T.respond, 1.5, respondJson("={{ { ok: false, code: 'EMAIL_FAILED' } }}", 502), [1340, 100]);
  w.link("Webhook", "Load ticket");
  w.link("Load ticket", "Validate");
  w.link("Validate", "Valid?");
  w.link("Valid?", "Email customer", 0);
  w.link("Valid?", "Respond: invalid", 1);
  w.link("Email customer", "Mark sent", 0);
  w.link("Email customer", "Log email error", 1);
  w.link("Mark sent", "Respond: sent");
  w.link("Log email error", "Respond: email failed");
  return w.build();
}

// ===================================================================== WF-5 Manager assistant
function buildAssistant() {
  const w = workflow(WF.assistant, "HT · WF-5 Manager assistant", { active: true, tags: ["hometech"] });
  sticky(w, "About", "## WF-5 – Manager assistant\nDashboard chat (manager role) → Header-Auth webhook.\nAI Agent + Postgres Chat Memory (`agent.n8n_chat_histories`) + read-only SQL tool (role `assistant_ro`: SELECT on tickets/orders, read-only transactions, 5 s timeout).", [-60, -260], 460, 200);
  w.add("Webhook", T.webhook, 2.1, webhookParams("ht-assistant"), [0, 0], { webhookId: "9d4c2b18-ht-assistant", credentials: CRED.header });
  w.add(
    "Validate",
    T.code,
    2,
    {
      jsCode: `const b = $input.first().json.body || {};
const message = String(b.message || '').trim().slice(0, 2000);
const sessionId = String(b.sessionId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
return [{ json: { message, sessionId, valid: !!(message && sessionId) } }];`,
    },
    [220, 0],
  );
  w.add(
    "Manager assistant",
    T.agent,
    3.1,
    {
      promptType: "define",
      text: "={{ $json.message }}",
      hasOutputParser: false,
      options: { systemMessage: prompt("manager-assistant.md"), maxIterations: 8, enableStreaming: false },
    },
    [460, 0],
    { ...RETRY, onError: "continueErrorOutput" },
  );
  w.add("Assistant model", T.chat, 1.3, chatModel("__HT_STRONG_MODEL__", "medium", true), [340, 220], { credentials: CRED.openai });
  w.add(
    "Chat memory",
    T.memory,
    1.3,
    { sessionIdType: "customKey", sessionKey: "={{ 'mgr-' + $('Validate').first().json.sessionId }}", tableName: "agent.n8n_chat_histories", contextWindowLength: 10 },
    [480, 220],
    { credentials: CRED.rw },
  );
  w.add(
    "query_tickets_db",
    T.pgTool,
    2.6,
    {
      descriptionType: "manual",
      toolDescription: "Run ONE read-only PostgreSQL SELECT against the tickets and orders tables and return the rows. Input: the SQL query.",
      operation: "executeQuery",
      query: "={{ $fromAI('sql_query', 'A single read-only PostgreSQL SELECT statement over tickets/orders, with LIMIT', 'string') }}",
      options: {},
    },
    [620, 220],
    { credentials: CRED.ro },
  );
  w.add("Respond", T.respond, 1.5, respondJson("={{ { ok: true, answer: $json.output } }}", 200), [720, -60]);
  w.add("Respond: error", T.respond, 1.5, respondJson("={{ { ok: false, code: 'ASSISTANT_FAILED' } }}", 502), [720, 120]);
  // Invalid request: answer the caller with a clear 400, then stop the run with Stop and Error
  // so it lands in error_log and the Telegram alert via the Error Workflow.
  w.add("Input valid?", T.sw, 3.2, { mode: "expression", numberOutputs: 2, output: "={{ $json.valid ? 0 : 1 }}" }, [340, 0]);
  w.add("Respond: invalid", T.respond, 1.5, respondJson("={{ { ok: false, code: 'INVALID_REQUEST' } }}", 400), [460, 300]);
  w.add(
    "Stop: invalid request",
    T.stop,
    1,
    { errorType: "errorMessage", errorMessage: "Manager assistant called without a message or sessionId – request rejected (400)." },
    [680, 300],
  );
  w.link("Webhook", "Validate");
  w.link("Validate", "Input valid?");
  w.link("Input valid?", "Manager assistant", 0);
  w.link("Input valid?", "Respond: invalid", 1);
  w.link("Respond: invalid", "Stop: invalid request");
  w.ai("Assistant model", "Manager assistant", "ai_languageModel");
  w.ai("Chat memory", "Manager assistant", "ai_memory");
  w.ai("query_tickets_db", "Manager assistant", "ai_tool");
  w.link("Manager assistant", "Respond", 0);
  w.link("Manager assistant", "Respond: error", 1);
  return w.build();
}

// ===================================================================== WF-6 Daily report
function buildReport() {
  const w = workflow(WF.report, "HT · WF-6 Daily report 08:00", { active: true, tags: ["hometech"] });
  sticky(w, "About", "## WF-6 – Daily report\nEvery day 08:00 Europe/Sofia: yesterday's tickets → Summarization Chain → Gmail to the manager.", [-60, -220], 400, 160);
  w.add("Every day 08:00", T.schedule, 1.2, { rule: { interval: [{ field: "days", daysInterval: 1, triggerAtHour: 8, triggerAtMinute: 0 }] } }, [0, 0]);
  w.add("Run manually", T.manual, 1, {}, [0, 180]);
  w.add(
    "Yesterday's tickets",
    T.pg,
    2.6,
    sql(
      "SELECT ticket_no, department, urgency, status, policy_rule, refund_requested, COALESCE(ai_summary, left(message, 160)) AS summary FROM tickets WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'Europe/Sofia') AT TIME ZONE 'Europe/Sofia' - interval '1 day' AND created_at < date_trunc('day', now() AT TIME ZONE 'Europe/Sofia') AT TIME ZONE 'Europe/Sofia' ORDER BY created_at;",
    ),
    [240, 80],
    { credentials: CRED.rw, alwaysOutputData: true, ...RETRY },
  );
  w.add(
    "Build digest",
    T.code,
    2,
    {
      jsCode: `const rows = $input.all().map((i) => i.json).filter((r) => r.ticket_no);
const by = (k) => rows.reduce((m, r) => ((m[r[k] || '-'] = (m[r[k] || '-'] || 0) + 1), m), {});
const fmt = (o) => Object.entries(o).map(([k, v]) => k + ': ' + v).join(', ') || '-';
const totals = 'Total: ' + rows.length + ' | By status: ' + fmt(by('status')) + ' | By department: ' + fmt(by('department')) + ' | By urgency: ' + fmt(by('urgency')) + ' | Refund requests: ' + rows.filter((r) => r.refund_requested).length;
const lines = rows.map((r) => [r.ticket_no, r.department, r.urgency, r.status, r.policy_rule, String(r.summary || '').replace(/\\s+/g, ' ')].join(' | '));
const day = new Date(Date.now() - 86400000).toLocaleDateString('bg-BG', { timeZone: 'Europe/Sofia' });
return [{ json: { day, count: rows.length, text: totals + '\\n\\n' + (lines.join('\\n') || 'No tickets yesterday.') } }];`,
    },
    [460, 80],
  );
  w.add(
    "Summarize tickets",
    T.summarize,
    2.1,
    {
      operationMode: "nodeInputJson",
      chunkingMode: "simple",
      chunkSize: 12000,
      chunkOverlap: 0,
      options: { summarizationMethodAndPrompts: { values: { summarizationMethod: "stuff", prompt: prompt("daily-report.md") } } },
    },
    [700, 80],
    { ...RETRY },
  );
  w.add("Report model", T.chat, 1.3, chatModel("__HT_CHAT_MODEL__", "low"), [700, 300], { credentials: CRED.openai });
  w.add(
    "Email manager",
    T.gmail,
    2.2,
    {
      resource: "message",
      operation: "send",
      sendTo: "__HT_MANAGER_EMAIL__",
      subject: "={{ 'HomeTech · дневен отчет за ' + $('Build digest').first().json.day + ' (' + $('Build digest').first().json.count + ' запитвания)' }}",
      emailType: "text",
      message: "={{ ($json.output?.text || $json.response?.text || $json.text || JSON.stringify($json)) + '\\n\\n—\\nТабло: __HT_APP_URL__/dashboard' }}",
      options: { appendAttribution: false, senderName: "HomeTech Support Desk" },
    },
    [940, 80],
    { credentials: CRED.gmail, ...RETRY },
  );
  w.link("Every day 08:00", "Yesterday's tickets");
  w.link("Run manually", "Yesterday's tickets");
  w.link("Yesterday's tickets", "Build digest");
  w.link("Build digest", "Summarize tickets");
  w.ai("Report model", "Summarize tickets", "ai_languageModel");
  w.link("Summarize tickets", "Email manager");
  return w.build();
}

// ===================================================================== WF-ERR
function buildError() {
  const w = workflow(WF.error, "HT · WF-ERR Error handler", { active: true, tags: ["hometech"] });
  sticky(w, "About", "## Error Workflow\nSelected in the settings of every HomeTech workflow. Writes the failure to `error_log` and alerts the team on Telegram.", [-60, -220], 400, 160);
  w.add("Error Trigger", T.errorTrigger, 1, {}, [0, 0]);
  w.add(
    "Shape error",
    T.code,
    2,
    {
      jsCode: `const e = $input.first().json;
const ex = e.execution || {};
const wf = e.workflow || {};
const err = ex.error || e.trigger?.error || {};
return [{ json: {
  workflow: wf.name || 'unknown',
  node: ex.lastNodeExecuted || err.node?.name || null,
  message: String(err.message || err.description || 'Unknown error').slice(0, 1000),
  url: ex.url || null,
  id: ex.id ? String(ex.id) : null,
} }];`,
    },
    [220, 0],
  );
  w.add(
    "Write error_log",
    T.pg,
    2.6,
    sql("INSERT INTO error_log (workflow, node, message, execution_url, execution_id) VALUES ($1, $2, $3, $4, $5);", "={{ [ $json.workflow, $json.node, $json.message, $json.url, $json.id ] }}"),
    [440, 0],
    { credentials: CRED.rw, ...RETRY, onError: "continueRegularOutput" },
  );
  w.add(
    "Alert on Telegram",
    T.telegram,
    1.2,
    {
      resource: "message",
      operation: "sendMessage",
      chatId: "__HT_TELEGRAM_CHAT_ID__",
      text: "={{ '🔴 n8n error · ' + $('Shape error').first().json.workflow + '\\nNode: ' + ($('Shape error').first().json.node || '-') + '\\n' + $('Shape error').first().json.message + ($('Shape error').first().json.url ? '\\n' + $('Shape error').first().json.url : '') }}",
      additionalFields: { appendAttribution: false },
    },
    [660, 0],
    { credentials: CRED.telegram, ...RETRY, onError: "continueRegularOutput" },
  );
  w.link("Error Trigger", "Shape error");
  w.link("Shape error", "Write error_log");
  w.link("Write error_log", "Alert on Telegram");
  return w.build();
}

// ------------------------------------------------------------------ write
const files = {
  "wf0-kb-ingest.json": buildIngest(),
  "wf1-intake-triage.json": refreshIntake(),
  "wf2-reply-approval.json": buildReply(),
  "wf4-dashboard-send.json": buildSend(),
  "wf5-manager-assistant.json": buildAssistant(),
  "wf6-daily-report.json": buildReport(),
  "wf-err-error-handler.json": buildError(),
};

mkdirSync(OUT, { recursive: true });
let stale = 0;
for (const [name, wf] of Object.entries(files)) {
  const text = JSON.stringify(wf, null, 2) + "\n";
  const path = join(OUT, name);
  if (check) {
    const cur = existsSync(path) ? readFileSync(path, "utf8").replace(/\r\n/g, "\n") : "";
    if (cur !== text) {
      console.error(`stale: ${name}`);
      stale++;
    }
  } else {
    writeFileSync(path, text);
    console.log(`wrote n8n/workflows/${name} (${wf.nodes.length} nodes)`);
  }
}
if (check && stale) {
  console.error("Workflows are out of date – run: node scripts/build-workflows.mjs");
  process.exit(1);
}
if (check) console.log("workflows up to date");
