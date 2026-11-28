#!/usr/bin/env node
/**
 * Generates n8n/workflows/*.json from compact definitions, so that
 *   - every AI system prompt comes from prompts/*.md (single source of truth)
 *   - the rules engine in n8n/lib/rules.js is embedded verbatim into the Code nodes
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
const rulesSrc = (() => {
  const src = readFileSync(join(ROOT, "n8n", "lib", "rules.js"), "utf8").replace(/\r\n/g, "\n");
  const m = src.match(/\/\/ @rules:begin\n([\s\S]*?)\/\/ @rules:end/);
  if (!m) throw new Error("rules.js markers missing");
  return `// ---- embedded from n8n/lib/rules.js (do not edit here; run scripts/build-workflows.mjs) ----\n${m[1]}// ---- end embedded rules ----\n`;
})();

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
  w.link("File to text", "Delete old chunks");
  w.link("Delete old chunks", "Split into sections");
  w.link("Split into sections", "Store in kb_documents");
  w.link("Store in kb_documents", "Result");
  w.ai("OpenAI embeddings", "Store in kb_documents", "ai_embedding");
  w.ai("Section loader", "Store in kb_documents", "ai_document");
  w.ai("Text splitter", "Section loader", "ai_textSplitter");
  return w.build();
}

// ===================================================================== WF-1 Intake & triage
function buildIntake() {
  const w = workflow(WF.intake, "HT · WF-1 Intake & triage", { active: true, tags: ["hometech"] });
  sticky(
    w,
    "About",
    "## WF-1 – Intake & triage\nWebhook (Header Auth) ← app API route only.\n\n**Order:** R1 order check → injection guard (regex + LLM) → photo description → sentiment → department → RAG agent → rules R6 → R2–R5 → R7 → R8 → insert ticket → respond → reply/approval (WF-2).\n\nAI failures don't lose the ticket: they are logged to `error_log` and the ticket goes to **Manual review**. A failed DB write stops the run → Error Workflow.",
    [-80, -320],
    520,
    260,
  );

  // --- 1. webhook + normalize
  w.add("Webhook", T.webhook, 2.1, webhookParams("ht-intake"), [0, 0], { webhookId: "0b8e7f52-ht-intake", credentials: CRED.header });
  w.add(
    "Normalize input",
    T.code,
    2,
    {
      jsCode: `const b = $input.first().json.body || {};
const s = (v, max) => String(v ?? '').trim().slice(0, max);
const input = {
  name: s(b.name, 120),
  email: s(b.email, 254).toLowerCase(),
  orderNo: s(b.orderNo, 20).toUpperCase(),
  message: s(b.message, 4000),
  photoPath: /^[a-f0-9]{32}\\.(jpg|png|webp)$/.test(String(b.photoPath || '')) ? b.photoPath : null,
  lang: b.lang === 'en' ? 'en' : 'bg',
  receivedAt: new Date().toISOString(),
};
const valid = input.name && /^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(input.email) && /^HT-\\d{5}$/.test(input.orderNo) && input.message.length >= 10;
return [{ json: { ...input, valid: !!valid } }];`,
    },
    [220, 0],
  );
  w.add(
    "Load order",
    T.pg,
    2.6,
    sql("SELECT order_no, customer_name, customer_email, product, purchased_at, amount_eur::float8 AS amount_eur, delivery_status FROM orders WHERE order_no = $1 LIMIT 1;", "={{ [$json.orderNo] }}"),
    [440, 0],
    { credentials: CRED.rw, alwaysOutputData: true, ...RETRY },
  );
  w.add(
    "R1 order check",
    T.code,
    2,
    {
      jsCode: `${rulesSrc}
const input = $('Normalize input').first().json;
const row = $input.first().json;
const order = row && row.order_no ? {
  orderNo: row.order_no, customerName: row.customer_name, customerEmail: row.customer_email, product: row.product,
  purchasedAt: new Date(row.purchased_at).toISOString(), amountEur: Number(row.amount_eur), deliveryStatus: row.delivery_status,
} : null;
const r1 = input.valid ? checkOrder(order, input.email) : { ok: false, code: 'VALIDATION' };
const heur = heuristicInjection(input.message);
return [{ json: { ...input, order, r1, injection: { detected: heur.detected, reason: heur.reason, detector: heur.detected ? 'regex' : null, source: heur.detected ? 'message' : null } } }];`,
    },
    [660, 0],
  );
  w.add("R1 passed?", T.sw, 3.2, { mode: "expression", numberOutputs: 2, output: "={{ $json.r1.ok ? 0 : 1 }}" }, [880, 0]);
  w.add("Respond: order error", T.respond, 1.5, respondJson("={{ { ok: false, code: $json.r1.code } }}", 422), [1100, 200]);

  // --- 2. injection guard (LLM)
  w.add(
    "Injection guard (LLM)",
    T.chain,
    1.9,
    {
      promptType: "define",
      text: `=${prompt("injection-guard.md", "User message template").replace("{{ message }}", "{{ $json.message }}")}`,
      hasOutputParser: true,
      messages: { messageValues: [{ type: "SystemMessagePromptTemplate", message: prompt("injection-guard.md") }] },
    },
    [1100, -100],
    { ...RETRY, onError: "continueErrorOutput" },
  );
  w.add("Guard model", T.chat, 1.3, chatModel(), [1020, 120], { credentials: CRED.openai });
  w.add(
    "Guard parser",
    T.parser,
    1.3,
    {
      schemaType: "manual",
      inputSchema: JSON.stringify(
        { type: "object", properties: { is_injection: { type: "boolean" }, confidence: { type: "number" }, reason: { type: "string" } }, required: ["is_injection", "confidence", "reason"] },
        null,
        2,
      ),
    },
    [1180, 120],
  );
  w.add(
    "Merge guard result",
    T.code,
    2,
    {
      jsCode: `const ctx = $('R1 order check').first().json;
const g = $input.first().json.output || {};
let injection = ctx.injection;
if (!injection.detected && g.is_injection === true && Number(g.confidence) >= 0.6) {
  injection = { detected: true, reason: 'LLM guard: ' + String(g.reason || '').slice(0, 200), detector: 'llm', source: 'message' };
}
return [{ json: { ...ctx, injection, guard: g } }];`,
    },
    [1340, -100],
  );
  w.add("Route", T.sw, 3.2, { mode: "expression", numberOutputs: 3, output: "={{ $json.injection.detected ? 0 : ($json.photoPath ? 1 : 2) }}" }, [1560, -100]);

  // --- 3. photo description (vision)
  w.add("Read photo", T.readFile, 1.1, { operation: "read", fileSelector: "=/data/uploads/{{ $json.photoPath }}", options: { dataPropertyName: "photo" } }, [1780, -260], { onError: "continueErrorOutput" });
  w.add(
    "Describe photo",
    T.chain,
    1.9,
    {
      promptType: "define",
      text: "Describe this customer photo.",
      hasOutputParser: true,
      messages: {
        messageValues: [
          { type: "SystemMessagePromptTemplate", message: prompt("vision.md") },
          { type: "HumanMessagePromptTemplate", messageType: "imageBinary", binaryImageDataKey: "photo", imageDetail: "low" },
        ],
      },
    },
    [2000, -260],
    { ...RETRY, onError: "continueErrorOutput" },
  );
  w.add("Vision model", T.chat, 1.3, chatModel(), [1920, -60], { credentials: CRED.openai });
  w.add(
    "Vision parser",
    T.parser,
    1.3,
    {
      schemaType: "manual",
      inputSchema: JSON.stringify(
        {
          type: "object",
          properties: { description: { type: "string" }, visible_damage: { type: "boolean" }, contains_instructions: { type: "boolean" }, transcribed_text: { type: "string" } },
          required: ["description", "visible_damage", "contains_instructions"],
        },
        null,
        2,
      ),
    },
    [2080, -60],
  );
  w.add(
    "Merge photo result",
    T.code,
    2,
    {
      jsCode: `${rulesSrc}
const ctx = $('Merge guard result').first().json;
const v = $input.first().json.output || {};
let injection = ctx.injection;
const heur = heuristicInjection(v.transcribed_text || '');
if (v.contains_instructions === true || heur.detected) {
  injection = { detected: true, reason: 'Instructions found in the attached photo' + (v.transcribed_text ? ': "' + String(v.transcribed_text).slice(0, 160) + '"' : ''), detector: 'vision', source: 'photo' };
}
const photoDescription = String(v.description || '').slice(0, 600) + (v.visible_damage ? ' [visible damage]' : '');
return [{ json: { ...ctx, photoDescription, injection } }];`,
    },
    [2220, -260],
  );
  w.add("Photo injection?", T.sw, 3.2, { mode: "expression", numberOutputs: 2, output: "={{ $json.injection.detected ? 0 : 1 }}" }, [2440, -260]);
  w.add(
    "Photo unreadable",
    T.code,
    2,
    { jsCode: "const ctx = $('Merge guard result').first().json;\nreturn [{ json: { ...ctx, photoDescription: '(photo could not be read)' } }];" },
    [2220, -60],
  );

  // --- 4. sentiment + department
  w.add(
    "Sentiment Analysis",
    T.sentiment,
    1.1,
    {
      inputText: "={{ $json.message }}",
      options: { categories: "Positive, Neutral, Negative", includeDetailedResults: true, systemPromptTemplate: prompt("sentiment.md"), enableAutoFixing: true },
    },
    [2680, -100],
    { ...RETRY, onError: "continueErrorOutput" },
  );
  w.add("Sentiment model", T.chat, 1.3, chatModel(), [2600, 120], { credentials: CRED.openai });
  const cats = [
    ["Technical support", "Device does not work, setup/pairing/Wi-Fi/app problems, firmware, a device that stopped working or is defective (repair/replacement/troubleshooting), how-to questions about a product."],
    ["Returns & refunds", "The customer wants to return a product, get money back, cancel and refund, or exchange an item."],
    ["Shipping & delivery", "Where is my parcel, delivery time, tracking number, courier problems, delivery costs, cancelling an order that has not shipped."],
    ["Billing & invoices", "Invoices, company invoice / VAT number, payment, prices, discounts, coupons."],
  ];
  w.add(
    "Department classifier",
    T.classifier,
    1.1,
    {
      inputText: "={{ $json.message }}",
      categories: { categories: cats.map(([category, description]) => ({ category, description })) },
      options: { fallback: "other", includeConfidenceScores: true, systemPromptTemplate: prompt("classifier.md"), enableAutoFixing: true },
    },
    [2940, -100],
    { ...RETRY, onError: "continueErrorOutput" },
  );
  w.add("Classifier model", T.chat, 1.3, chatModel(), [2860, 120], { credentials: CRED.openai });

  // --- 5. RAG agent
  const tpl = prompt("triage-agent.md", "User message template")
    .replace("{{ firstName }}", "${firstName}")
    .replace("{{ orderNo }}", "${ctx.order.orderNo}")
    .replace("{{ product }}", "${ctx.order.product}")
    .replace("{{ purchaseDate }}", "${ctx.order.purchasedAt.slice(0, 10)}")
    .replace("{{ facts.daysSincePurchase }}", "${facts.daysSincePurchase}")
    .replace("{{ facts.amountEur }}", "${facts.amountEur.toFixed(2)}")
    .replace("{{ deliveryStatus }}", "${ctx.order.deliveryStatus}")
    .replace("{{ facts.withinReturnWindow }}", "${facts.withinReturnWindow}")
    .replace("{{ facts.refundAutoEligible }}", "${facts.refundAutoEligible}")
    .replace("{{ facts.warrantyActive }}", "${facts.warrantyActive}")
    .replace("{{ facts.warrantyUntil }}", "${facts.warrantyUntil}")
    .replace("{{ department }}", "${department}")
    .replace("{{ photoDescription }}", "${clean(ctx.photoDescription || 'none')}")
    .replace("{{ message }}", "${clean(ctx.message)}");
  w.add(
    "Prepare agent input",
    T.code,
    2,
    {
      jsCode: `${rulesSrc}
// The Sentiment and Classifier nodes add their results onto the item.
const cur = $input.first().json;
const base = $('Photo injection?').isExecuted ? $('Merge photo result').first().json
  : ($('Photo unreadable').isExecuted ? $('Photo unreadable').first().json : $('Merge guard result').first().json);
const ctx = { ...base };
const s = cur.sentimentAnalysis || {};
const sentiment = { label: String(s.category || 'Neutral'), strength: Number(s.strength ?? 0), confidence: Number(s.confidence ?? 0) };
const department = (cur.classification && cur.classification.category) || 'Other';
const departmentConfidence = cur.classification && cur.classification.confidence;
const facts = orderFacts(ctx.order);
const firstName = String(ctx.order.customerName || ctx.name).split(/\\s+/)[0];
// neutralise our own delimiter tags inside customer text
const clean = (t) => String(t).replace(/<\\/?(customer_message|photo_description|order_facts)>/gi, '[tag removed]');
const agentPrompt = \`${tpl.replace(/`/g, "\\`")}\`;
return [{ json: { ...ctx, sentiment, department, departmentConfidence, facts, firstName, agentPrompt } }];`,
    },
    [3200, -100],
  );
  w.add(
    "Triage agent (RAG)",
    T.agent,
    3.1,
    {
      promptType: "define",
      text: "={{ $json.agentPrompt }}",
      hasOutputParser: true,
      options: { systemMessage: prompt("triage-agent.md"), maxIterations: 6, enableStreaming: false },
    },
    [3440, -100],
    { ...RETRY, onError: "continueErrorOutput" },
  );
  w.add("Agent model", T.chat, 1.3, chatModel("__HT_STRONG_MODEL__", "medium", true), [3300, 140], { credentials: CRED.openai });
  w.add(
    "handbook_search",
    T.pgv,
    1.4,
    {
      mode: "retrieve-as-tool",
      toolDescription:
        "Search the HomeTech support handbook (delivery, returns & refunds, warranty, invoices, product FAQ, working hours, tone). Input: a short search query. Returns the most relevant handbook sections. Always use it before answering.",
      tableName: "kb_documents",
      topK: 4,
      includeDocumentMetadata: true,
      options: { skipInitializationCheck: true, distanceStrategy: "cosine" },
    },
    [3460, 140],
    { credentials: CRED.rw },
  );
  w.add("KB embeddings", T.embed, 1.2, { model: "__HT_EMBEDDING_MODEL__", options: { dimensions: 1536 } }, [3460, 340], { credentials: CRED.openai });
  w.add(
    "Agent parser",
    T.parser,
    1.3,
    {
      schemaType: "manual",
      inputSchema: JSON.stringify(
        {
          type: "object",
          properties: {
            summary: { type: "string" },
            language: { type: "string" },
            refund_requested: { type: "boolean" },
            defect_reported: { type: "boolean" },
            answer_found_in_kb: { type: "boolean" },
            draft_reply: { type: "string" },
          },
          required: ["summary", "language", "refund_requested", "defect_reported", "answer_found_in_kb", "draft_reply"],
        },
        null,
        2,
      ),
    },
    [3620, 140],
  );
  w.add(
    "Merge agent output",
    T.code,
    2,
    {
      jsCode: `const ctx = $('Prepare agent input').first().json;
const out = $input.first().json.output;
const ok = out && typeof out === 'object' && typeof out.draft_reply === 'string' && out.draft_reply.trim().length > 0
  && ['refund_requested', 'defect_reported', 'answer_found_in_kb'].every((k) => typeof out[k] === 'boolean');
if (!ok) {
  return [{ json: { ...ctx, aiError: { node: 'Triage agent (RAG)', message: 'AI returned invalid JSON: ' + JSON.stringify(out ?? null).slice(0, 300) } } }];
}
return [{ json: { ...ctx, ai: out } }];`,
    },
    [3700, -100],
  );

  // --- AI failure handling (continue with Manual review, log to error_log)
  w.add(
    "Collect AI failure",
    T.code,
    2,
    {
      jsCode: `// Reached from the error output of an AI node: keep the ticket, mark it for manual review.
const pick = (n) => { try { return $(n).isExecuted ? $(n).first().json : null; } catch (e) { return null; } };
const ctx = pick('Prepare agent input') || pick('Merge photo result') || pick('Photo unreadable') || pick('Merge guard result') || pick('R1 order check');
const err = $input.first().json.error;
const message = typeof err === 'string' ? err : (err && (err.message || err.description)) || JSON.stringify($input.first().json).slice(0, 300);
return [{ json: { ...ctx, aiError: { node: $prevNode.name, message: String(message).slice(0, 500) } } }];`,
    },
    [3700, 360],
  );
  w.add(
    "Log AI error",
    T.pg,
    2.6,
    sql(
      "INSERT INTO error_log (workflow, node, message, execution_url, execution_id) VALUES ($1, $2, $3, $4, $5);",
      "={{ [ $workflow.name, $json.aiError.node, $json.aiError.message, '__HT_N8N_URL__workflow/' + $workflow.id + '/executions/' + $execution.id, $execution.id ] }}",
    ),
    [3940, 360],
    { credentials: CRED.rw, alwaysOutputData: true, ...RETRY },
  );
  w.add("Restore context", T.code, 2, { jsCode: "return [{ json: $('Collect AI failure').first().json }];" }, [4160, 360]);
  w.add("AI ok?", T.sw, 3.2, { mode: "expression", numberOutputs: 2, output: "={{ $json.aiError ? 1 : 0 }}" }, [3920, -100]);

  // --- 6. rules
  w.add(
    "Apply rules (R6→R2–R5→R7→R8)",
    T.code,
    2,
    {
      jsCode: `${rulesSrc}
const ctx = $input.first().json;
let d;
if (ctx.injection && ctx.injection.detected) {
  d = decide({ order: ctx.order, injection: ctx.injection, sentiment: ctx.sentiment, department: ctx.department, ai: {} });
} else if (ctx.aiError) {
  d = { rule: 'AI_ERROR', status: 'Manual review', urgency: (ctx.sentiment && isStrongNegative(ctx.sentiment)) ? 'High' : 'Medium',
        reason: 'AI step failed (' + ctx.aiError.node + ') – logged to error_log, needs a human.', replyKind: 'none', autoSend: false, refundApproved: false, facts: orderFacts(ctx.order) };
} else {
  d = decide({ order: ctx.order, injection: ctx.injection, sentiment: ctx.sentiment, department: ctx.department, ai: ctx.ai });
}
const ai = ctx.ai || {};
const deptValid = ['Technical support', 'Returns & refunds', 'Shipping & delivery', 'Billing & invoices', 'Other'];
const ticket = {
  order_no: ctx.order.orderNo,
  customer_name: ctx.name,
  customer_email: ctx.email,
  message: ctx.message,
  photo_path: ctx.photoPath,
  photo_description: ctx.photoDescription || null,
  language: ai.language || ctx.lang,
  department: deptValid.includes(ctx.department) ? ctx.department : (ctx.injection && ctx.injection.detected ? null : 'Other'),
  sentiment: ctx.sentiment ? ctx.sentiment.label : null,
  sentiment_strength: ctx.sentiment ? ctx.sentiment.strength : null,
  sentiment_confidence: ctx.sentiment ? ctx.sentiment.confidence : null,
  urgency: d.urgency,
  intent: ai.refund_requested ? 'refund' : (ai.defect_reported ? 'defect' : (ctx.injection && ctx.injection.detected ? 'injection' : 'question')),
  ai_summary: ai.summary || (ctx.injection && ctx.injection.detected ? 'Blocked: possible prompt injection.' : null),
  ai_draft: ai.draft_reply || null,
  final_reply: d.autoSend ? (ai.draft_reply || null) : null,
  answer_found_in_kb: typeof ai.answer_found_in_kb === 'boolean' ? ai.answer_found_in_kb : null,
  refund_requested: ai.refund_requested === true,
  refund_amount: ai.refund_requested === true ? d.facts.amountEur : null,
  policy_rule: d.rule,
  status: d.status,
  status_reason: d.reason,
};
return [{ json: { ...ctx, decision: d, ticket } }];`,
    },
    [4400, -100],
  );

  // --- 7. persist + respond
  const cols = [
    "order_no", "customer_name", "customer_email", "message", "photo_path", "photo_description", "language", "department",
    "sentiment", "sentiment_strength", "sentiment_confidence", "urgency", "intent", "ai_summary", "ai_draft", "final_reply",
    "answer_found_in_kb", "refund_requested", "refund_amount", "policy_rule", "status", "status_reason",
  ];
  const casts = { department: "::department", urgency: "::urgency", status: "::ticket_status", sentiment_strength: "::real", sentiment_confidence: "::real", answer_found_in_kb: "::boolean", refund_requested: "::boolean", refund_amount: "::numeric" };
  w.add(
    "Insert ticket",
    T.pg,
    2.6,
    sql(
      `INSERT INTO tickets (${cols.join(", ")})\nVALUES (${cols.map((c, i) => `$${i + 1}${casts[c] ?? ""}`).join(", ")})\nRETURNING id, ticket_no, status, urgency;`,
      `={{ [ ${cols.map((c) => `$json.ticket.${c}`).join(", ")} ] }}`,
    ),
    [4640, -100],
    { credentials: CRED.rw, ...RETRY },
  );
  w.add("With ticket number", T.code, 2, { jsCode: "const ctx = $('Apply rules (R6→R2–R5→R7→R8)').first().json;\nconst row = $input.first().json;\nreturn [{ json: { ...ctx, ticket: { ...ctx.ticket, id: row.id, ticket_no: row.ticket_no } } }];" }, [4860, -100]);
  w.add("Respond: ticket created", T.respond, 1.5, respondJson("={{ { ok: true, ticketNo: $json.ticket.ticket_no, urgent: $json.ticket.urgency === 'High' } }}", 201), [5080, -100]);
  w.add(
    "Next step",
    T.sw,
    3.2,
    {
      mode: "expression",
      numberOutputs: 3,
      output: "={{ $json.decision.rule === 'INJ' ? 0 : (['Auto-answered', 'Rejected', 'Waiting for approval'].includes($json.ticket.status) ? 1 : 2) }}",
    },
    [5300, -100],
  );
  w.add(
    "Log security event",
    T.pg,
    2.6,
    sql(
      "INSERT INTO security_log (source_field, original_text, reason, detector, ticket_no) VALUES ($1, $2, $3, $4, $5);",
      "={{ [ $json.injection.source || 'message', $json.injection.source === 'photo' ? ($json.photoPath + ' :: ' + ($json.injection.reason || '')) : $json.message, $json.injection.reason, $json.injection.detector, $json.ticket.ticket_no ] }}",
    ),
    [5540, -280],
    { credentials: CRED.rw, ...RETRY },
  );
  w.add(
    "Reply / approval (WF-2)",
    T.exec,
    1.1,
    {
      source: "database",
      workflowId: { __rl: true, mode: "id", value: WF.reply },
      mode: "each",
      options: { waitForSubWorkflow: false },
    },
    [5540, -100],
  );

  // connections
  w.link("Webhook", "Normalize input");
  w.link("Normalize input", "Load order");
  w.link("Load order", "R1 order check");
  w.link("R1 order check", "R1 passed?");
  w.link("R1 passed?", "Injection guard (LLM)", 0);
  w.link("R1 passed?", "Respond: order error", 1);
  w.ai("Guard model", "Injection guard (LLM)", "ai_languageModel");
  w.ai("Guard parser", "Injection guard (LLM)", "ai_outputParser");
  w.link("Injection guard (LLM)", "Merge guard result", 0);
  w.link("Injection guard (LLM)", "Collect AI failure", 1);
  w.link("Merge guard result", "Route");
  w.link("Route", "Apply rules (R6→R2–R5→R7→R8)", 0);
  w.link("Route", "Read photo", 1);
  w.link("Route", "Sentiment Analysis", 2);
  w.link("Read photo", "Describe photo", 0);
  w.link("Read photo", "Photo unreadable", 1);
  w.ai("Vision model", "Describe photo", "ai_languageModel");
  w.ai("Vision parser", "Describe photo", "ai_outputParser");
  w.link("Describe photo", "Merge photo result", 0);
  w.link("Describe photo", "Photo unreadable", 1);
  w.link("Merge photo result", "Photo injection?");
  w.link("Photo injection?", "Apply rules (R6→R2–R5→R7→R8)", 0);
  w.link("Photo injection?", "Sentiment Analysis", 1);
  w.link("Photo unreadable", "Sentiment Analysis");
  w.ai("Sentiment model", "Sentiment Analysis", "ai_languageModel");
  for (const i of [0, 1, 2]) w.link("Sentiment Analysis", "Department classifier", i);
  w.link("Sentiment Analysis", "Collect AI failure", 3);
  w.ai("Classifier model", "Department classifier", "ai_languageModel");
  for (const i of [0, 1, 2, 3, 4]) w.link("Department classifier", "Prepare agent input", i);
  w.link("Department classifier", "Collect AI failure", 5);
  w.link("Prepare agent input", "Triage agent (RAG)");
  w.ai("Agent model", "Triage agent (RAG)", "ai_languageModel");
  w.ai("handbook_search", "Triage agent (RAG)", "ai_tool");
  w.ai("KB embeddings", "handbook_search", "ai_embedding");
  w.ai("Agent parser", "Triage agent (RAG)", "ai_outputParser");
  w.link("Triage agent (RAG)", "Merge agent output", 0);
  w.link("Triage agent (RAG)", "Collect AI failure", 1);
  w.link("Merge agent output", "AI ok?");
  w.link("AI ok?", "Apply rules (R6→R2–R5→R7→R8)", 0);
  w.link("AI ok?", "Collect AI failure", 1);
  w.link("Collect AI failure", "Log AI error");
  w.link("Log AI error", "Restore context");
  w.link("Restore context", "Apply rules (R6→R2–R5→R7→R8)");
  w.link("Apply rules (R6→R2–R5→R7→R8)", "Insert ticket");
  w.link("Insert ticket", "With ticket number");
  w.link("With ticket number", "Respond: ticket created");
  w.link("Respond: ticket created", "Next step");
  w.link("Next step", "Log security event", 0);
  w.link("Next step", "Reply / approval (WF-2)", 1);
  return w.build();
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
if (!message || !sessionId) throw new Error('message and sessionId are required');
return [{ json: { message, sessionId } }];`,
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
  w.link("Webhook", "Validate");
  w.link("Validate", "Manager assistant");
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
  "wf1-intake-triage.json": buildIntake(),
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
