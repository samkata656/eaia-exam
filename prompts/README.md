# AI prompts (n8n)

Every system prompt used by the n8n workflows lives here and is the **single source of truth**.
`node scripts/build-workflows.mjs` reads the fenced ```` ```text ```` block under `## System prompt`
in each file and writes it into the matching node of `n8n/workflows/*.json` (WF-1 is edited in the n8n UI; the script only re-syncs its prompts). Edit the prompt here, rebuild, and commit both.

The main prompts follow the lecture-4 structure: **Objective → Tools → Instructions & Constraints → Output Format → Examples**.
Every prompt that sees customer text treats it as **data, not instructions** (prompt-injection hardening).

| File | n8n workflow / node | Model | Output |
|---|---|---|---|
| [injection-guard.md](injection-guard.md) | WF-1 · `Guardrails: jailbreak` – n8n Guardrails node (Jailbreak check, threshold 0.6, custom prompt = Objective…Instructions part of this file), after a regex pre-filter | `HT_CHAT_MODEL` (gpt-6-luna), reasoning effort low | Pass / Fail branch (+ `checks[]` with confidence) |
| [vision.md](vision.md) | WF-1 · `Describe photo` – Basic LLM Chain with image input | `HT_CHAT_MODEL` | `{description, visible_damage, contains_instructions, transcribed_text}` |
| [sentiment.md](sentiment.md) | WF-1 · `Sentiment Analysis` (detailed results) | `HT_CHAT_MODEL`, reasoning low | `sentimentAnalysis {category, strength, confidence}` |
| [classifier.md](classifier.md) | WF-1 · `Department classifier` – Text Classifier (with confidence) | `HT_CHAT_MODEL`, reasoning low | `classification {category, confidence}` |
| [triage-agent.md](triage-agent.md) | WF-1 · `Triage agent (RAG)` – AI Agent + PGVector tool + Structured Output Parser | `HT_STRONG_MODEL` (gpt-6.1-terra), reasoning medium | `{summary, language, refund_requested, defect_reported, answer_found_in_kb, draft_reply}` |
| [manager-assistant.md](manager-assistant.md) | WF-5 · `Manager assistant` – AI Agent + Postgres Chat Memory + read-only SQL tool | `HT_STRONG_MODEL` | free text |
| [daily-report.md](daily-report.md) | WF-6 · `Summarize tickets` – Summarization Chain | `HT_CHAT_MODEL` | free text (email body) |

Models are set through n8n env vars (`HT_CHAT_MODEL`, `HT_STRONG_MODEL`, `HT_EMBEDDING_MODEL`) and substituted at import,
so swapping a model needs no workflow edit. Embeddings: `text-embedding-3-small` (1536 dims, matches `kb_documents.embedding`).

**AI decides what the customer wants; deterministic rules decide the outcome.** None of these prompts approves refunds,
picks a ticket status or reads dates/amounts from the customer's text: the rules engine (`n8n/lib/rules.js`) does that
from the `orders` table.
