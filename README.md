# MIDAS — Cold Email Outreach & Shadow-DOM Newsletter Infrastructure (v3.4)

> Autonomous B2B cold email outbound platform, **Town Crier** Shadow-DOM newsletter & Cart Recovery engine, **Behavioral Events API**, and **Remote MCP Server**—engineered to keep cold sequences and audience broadcasts in strictly isolated deliverability lanes.

- **Website & Playground:** [https://midas.pyrexxai.com](https://midas.pyrexxai.com)
- **Developer Docs:** [https://midas.pyrexxai.com/docs](https://midas.pyrexxai.com/docs)
- **MCP Server Docs:** [https://midas.pyrexxai.com/docs/mcp-server](https://midas.pyrexxai.com/docs/mcp-server)
- **TypeScript/React SDK & MCP Bridge (`@midas-aem/client`):** [GitHub (`PyrexxAI/midas-mcp`)](https://github.com/PyrexxAI/midas-mcp) · [npm](https://www.npmjs.com/package/@midas-aem/client)
- **Python SDK (`midas-aem`):** [GitHub (`PyrexxAI/midas-python`)](https://github.com/PyrexxAI/midas-python) · [PyPI](https://pypi.org/project/midas-aem/)

---

## Core Capabilities

1. **Cold Email Sequences & Multi-Mailbox Rotation:**
   - Decouples DNS `Domain` records from individual `Sender` mailboxes with per-mailbox daily warmup curves and atomic SQL quota claims.
   - Bounded send sweeps (`<= 5` sends per tick, `20s` per-sender cooldown) protected by database `CronLock` + PostgreSQL `FOR UPDATE SKIP LOCKED`.
   - Automated domain circuit breakers halt sending at `>= 5.0%` bounce rate or `>= 0.3%` complaint rate.
   - Knowledge Base grounded AI State-Graph reply triage automatically freezes cadences on Out-of-Office responses (`OOO_FROZEN`) and stages contextual objection responses.

2. **Town Crier — Shadow DOM Newsletter Embeds & Cart Recovery:**
   - 1-line `<script>` & `<MidasModal />` Web Component embeds mounted inside an isolated Shadow DOM root (`zero host CSS bleed`) with `match-host` palette sampling and write-only `midas_pk_` Gong keys.
   - Zero-CLI 1-line Next.js App Router proxy: `export { POST } from '@midas-aem/client/next'`.
   - Step-1 partial progressive capture & Cart Recovery nudges, hosted SEO newsletter archives (`/g/:handle/:slug`), RSS 2.0 feeds, and self-serve preference centers (`/p/:token`).

3. **Native Remote & Stdio Model Context Protocol (MCP) Server:**
   - Streamable HTTP endpoint at `POST https://midas.pyrexxai.com/api/mcp` and stdio bridge via `npx -y @midas-aem/client mcp`.
   - Exposes 7 scoped tools (`midas_create_gong_channel`, `midas_get_embed_snippet`, `midas_subscribe_contact`, `midas_track_event`, `midas_send_sandbox_test`, `midas_get_campaign_health`, `midas_create_artifact`).

4. **Multi-ESP & AI Engine Flexibility:**
   - Supports **Mailgun** (with per-domain encrypted webhook signing keys), **Resend** (automatically guarded for opt-in newsletters/events), and **Custom SMTP**, plus Zero-Setup Sandbox test sends.
   - Supports **Vercel AI Gateway**, **OpenRouter**, **Google Gemini**, **OpenAI**, **DeepSeek**, and **Ollama**.

---

## Quickstart & Local Development

### Prerequisites
- Node.js `>= 18`
- PostgreSQL (Supabase Postgres recommended)

### Setup & Verification (Windows CMD)
```cmd
npm install
npx prisma generate
npx prisma migrate deploy
npm test
npm run typecheck
npm run build
```

---

## Architecture Overview

- `server/`: Express 4 API (`app.ts`), Prisma 7 + `@prisma/adapter-pg` + `pg.Pool`, queue workers, AI State-Graph, SSR/AEO docs (`seoRenderer.service.ts`), and MCP server (`mcp.routes.ts`).
- `src/`: React 18 + Vite 5 + Tailwind v4 Dashboard SPA mounted at `/dashboard`.
- `packages/client/`: `@midas-aem/client` universal TypeScript SDK, React components, Next.js proxy handler, interactive CLI scaffolder, and MCP stdio bridge (mirrored to `PyrexxAI/midas-mcp`).
- `packages/python/`: `midas-aem` synchronous and asynchronous `httpx` Python SDK (mirrored to `PyrexxAI/midas-python`).
- `prisma/`: 35-model PostgreSQL schema and idempotent migrations.

---

## License

Apache License 2.0 — see [LICENSE](./LICENSE).