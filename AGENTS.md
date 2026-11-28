# AGENTS.md – guidance for coding / review agents (Codex, Claude Code)

HomeTech Smart Support Desk: Next.js app (`web/`) + n8n workflows (`n8n/`) + Postgres/pgvector, self-hosted with Docker Compose.

## Review guidelines (Codex PR reviews)
Flag as **P0/P1**:
- Any secret in code, workflow JSON, logs or test fixtures (API keys, passwords, webhook secrets). Secrets belong in `infra/env/*.env` (gitignored) or GitHub Secrets.
- The browser learning the n8n URL or the webhook header secret. n8n is called only from server code (`web/src/lib/n8n.ts`).
- Staff data returned without `currentStaff()` (`web/src/lib/staff.ts`) – a valid session is not enough, the user must be approved staff.
- Customer data readable without both ticket number **and** e-mail (`/api/track`).
- Business decisions taken by the AI instead of `n8n/lib/rules.js` (refund approval, status, dates/amounts from customer text).
- Prompts that stop treating customer text as data, or any new AI step that runs before the injection guard in WF-1.
- SQL built by string concatenation (use parameters / `queryReplacement`).
- GitHub Actions not pinned to a full commit SHA, or any automatic deploy step.
- Containers running as root where the image supports a user; new published ports other than NPM's 80/443.

Flag as **P2**: missing tests for `rules.js` changes, user-facing errors without a recovery hint, UI that breaks below 375 px or ignores `prefers-reduced-motion`.

## Conventions
- Prompts: edit `prompts/*.md`, then `node scripts/build-workflows.mjs` – never hand-edit prompt text inside `n8n/workflows/*.json`. CI fails if they drift.
- Rules: edit `n8n/lib/rules.js` + `web/tests/unit/rules.test.ts`, then rebuild workflows.
- DB: change `web/src/db/schema.ts`, run `npm run db:generate`; grants live in `web/scripts/migrate.ts`.
- Next.js 16: middleware is `src/proxy.ts`; read `web/node_modules/next/dist/docs/` before using new APIs.
- Checks: `npm run lint && npm run typecheck && npm test` in `web/`.
