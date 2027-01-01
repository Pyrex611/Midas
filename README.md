# MIDAS — Deliverability-First Cold Email, Shadow-DOM Newsletter & MCP Infrastructure

> **Autonomous B2B cold email outreach and permission-based newsletter infrastructure (`v3.4`)** with multi-mailbox rotation, bounded 5-send sweep pacing, Knowledge Base AI reply agents, 1-line **Shadow DOM** newsletter modals, **Behavioral Events**, and a native **Model Context Protocol (MCP)** server.

**Live Marketing & Docs:** [`https://midas.pyrexxai.com`](https://midas.pyrexxai.com)  
**Developer Portal & OpenAPI:** [`https://midas.pyrexxai.com/docs`](https://midas.pyrexxai.com/docs) · [`/docs/mcp-server`](https://midas.pyrexxai.com/docs/mcp-server) · [`/docs/shadow-dom-embeds`](https://midas.pyrexxai.com/docs/shadow-dom-embeds) · [`/openapi.json`](https://midas.pyrexxai.com/openapi.json)  
**Dashboard:** [`https://midas.pyrexxai.com/dashboard`](https://midas.pyrexxai.com/dashboard) *(Free Forever Scout tier — 2,000 emails/month + Zero-Setup Sandbox)*

---

## Why Developers & Growth Teams Choose MIDAS

| Capability | Architectural Implementation |
| :--- | :--- |
| **Native MCP Server** | Stateless Streamable HTTP (`POST https://midas.pyrexxai.com/api/mcp`) + stdio bridge (`npx @midas-aem/client mcp`) exposing 42 scoped tools for campaigns, Town Crier newsletters, transactional/template email, artifacts, webhooks and GitHub website integration (`midas_plan_website_integration`, `midas_open_website_integration_pr`, and more). |
| **Transactional & Operational Email API** | Works without connecting a provider via the MIDAS managed sender (platform Mailgun; reply-to your chosen address), or connect Brevo HTTP API / SMTP relay (`smtp-relay.brevo.com:587` STARTTLS) to send from your own domain; workspace/project-scoped templates with versioning and safe nested rendering, `dryRun`/`simulate`, idempotent sends, class-aware suppression, delivery logs with retries, recipient groups, team roles + audit trail, per-project attachments, signed `transactional.*` webhooks. |
| **Shadow DOM Embeds (No Iframes)** | Universal `<script>` (`widget.js`) + `@midas-aem/client/react` + 1-line Next.js App Router proxy (`@midas-aem/client/next`), write-only `midas_pk_` keys, dynamic `match-host` color extraction, and Cart Recovery. |
| **Bounded Outbound Pacing** | `Domain` (DNS/BIMI/ESP credentials) decoupled from `Sender` (mailbox warmup & daily cap); `CronLock` + PostgreSQL `FOR UPDATE SKIP LOCKED` draining `≤ 5` emails per tick with `20s` per-sender cooldowns. |
| **Multi-ESP & Circuit Breakers** | Encrypted BYO **Mailgun** (with per-domain webhook signing keys), **Resend** (guarded for opt-in newsletters/events), **Brevo** (transactional HTTP API or SMTP relay), and **Custom SMTP**; auto-pauses domains at `≥ 5.0%` bounce or `≥ 0.3%` complaint rate. |
| **AI Reply State-Graph & KB** | Classifies replies into 9 intents (`OUT_OF_OFFICE` freezes sequences until return date; objections generate Knowledge-Base & Artifact-grounded replies) across Vercel AI Gateway, OpenRouter, Gemini, OpenAI, DeepSeek, or Ollama. |

---

## Quickstart: Connect via SDK or MCP

### 1. TypeScript / React / Next.js (`@midas-aem/client`)
```bash
npm install @midas-aem/client
npx @midas-aem/client init
```

Operations CLI (email OTP login creates and stores a scoped `midas_live_` key):

```bash
npx @midas-aem/client login --email you@example.com
npx @midas-aem/client whoami
npx @midas-aem/client campaigns list
npx @midas-aem/client api GET /api/transactional/projects
```

Transactional & operational email API (Brevo + templates + logs + webhooks): `POST /api/transactional/send`, `POST /api/transactional/send-test`, `/api/transactional/templates`, `/api/transactional/logs`, `/api/transactional/groups`, `/api/transactional/members`, `/api/transactional/esp/brevo/*`, `POST /api/transactional/webhooks/brevo` (see `/docs#api-transactional` and `/openapi.json`).

```typescript
// app/api/midas/subscribe/route.ts (Zero-CLI Next.js Server Proxy)
export { POST } from '@midas-aem/client/next';
```

```typescript
import { MidasClient } from '@midas-aem/client';

const midas = new MidasClient(); // Reads process.env.MIDAS_API_KEY
await midas.subscribe({ email: 'founder@acme.com', gongId: 'weekly-alpha', cadence: 'weekly' });
await midas.trackEvent({ email: 'founder@acme.com', eventName: 'trial.expiring', properties: { daysLeft: 3 } });
```

### 2. Claude Code / Cursor / Windsurf (`.mcp.json`)
```json
{
  "mcpServers": {
    "midas": {
      "command": "npx",
      "args": ["-y", "@midas-aem/client", "mcp"],
      "env": {
        "MIDAS_API_KEY": "midas_live_YOUR_SECRET_KEY",
        "MIDAS_BASE_URL": "https://midas.pyrexxai.com"
      }
    }
  }
}
```

### 3. Python (`midas-aem`)
```bash
pip install midas-aem
```

---

## Standalone Ecosystem Mirrors (`PyrexxAI` Org)

To make SDKs and MCP integrations lightweight and easy to inspect independently:
- **MCP Server & Registry Manifest:** [`github.com/Pyrexx-AI/midas-mcp`](https://github.com/Pyrexx-AI/midas-mcp)
- **TypeScript / React / Next.js SDK:** [`github.com/Pyrexx-AI/midas-client`](https://github.com/Pyrexx-AI/midas-client)
- **Python SDK (`httpx` Sync/Async):** [`github.com/Pyrexx-AI/midas-python`](https://github.com/Pyrexx-AI/midas-python)

---

## Local Development & Verification (`midas-unified`)

- **Frontend:** React 18, Vite 5, Tailwind CSS v4 (`src/`)
- **Backend:** Express 4, Prisma 7.9.1 + `@prisma/adapter-pg` + `pg.Pool` (`server/`, `api/index.ts`)
- **Database & Auth:** Supabase PostgreSQL + Supabase Auth (OTP, Magic Links, Password, Google OAuth) + Clerk dual mode
- **Billing:** Dodo Payments (`SCOUT` Free Forever · `CHIEF` $35/mo · `SYNDICATE` $99/mo)

```cmd
npm install --no-audit --no-fund
npx prisma generate
npm test
npm run typecheck
npm run build
```

### Live platform verification (`npm run test:live`)

The live harness calls the deployed HTTPS platform; it never boots a local server and refuses localhost/loopback or plain-HTTP targets. Put credentials in an untracked `.env.local` (or the environment):

```env
MIDAS_BASE_URL=https://midas.pyrexxai.com
MIDAS_API_KEY=midas_live_...
# optional for session-only checks and PR opening:
MIDAS_SESSION_TOKEN=...
# required for --stage=plan / --stage=pr:
MIDAS_TEST_REPO=your-org/test-repo
MIDAS_TEST_PRESET=newsletter_modal
# optional: use an existing Gong for draft checks (otherwise a temporary Gong is created and removed)
MIDAS_TEST_GONG_ID=...
```

Stages are deliberately opt-in:

| Command | Live effect |
| :--- | :--- |
| `npm run test:live` | Read-only health, API-key reads for Town Crier/campaigns/leads/GitHub status, MCP discovery/read tools, and session-only rejection checks. |
| `npm run test:live -- --stage=draft` | Creates a temporary AI campaign, newsletter draft and blog article draft via MCP, verifies them via REST, then removes them (unless `--keep`). Uses AI credits; sends no email. |
| `npm run test:live -- --stage=publish` | Draft stage plus a `WEB_ONLY` newsletter publish (no email), verifies the public archive, then cleans up. |
| `npm run test:live -- --stage=plan` | Runs GitHub integration planning through both the API-key REST job endpoint and the MCP tool against `MIDAS_TEST_REPO`; opens no PR. |
| `npm run test:live -- --stage=pr --confirm-pr` | Opens a real pull request to `MIDAS_TEST_REPO`. Uses the dashboard-session REST flow by default, or `--open-via=mcp` to exercise the human approval flow in MIDAS Approvals. |

Secret values are never printed. The harness reports missing scopes, plan limits and API failures with actionable names (for example `integrations:read`, `town_crier:send`, or Chief-plan blog requirements).

### Google OAuth activation

`GOOGLE_OAUTH_ENABLED` controls the Google button on the login screen:

| Value | Behavior |
| :--- | :--- |
| `auto` (default) | Backend checks Supabase `GET /auth/v1/settings` for `external.google` and enables the button automatically. Result is cached in memory for 60 seconds. |
| `true` | Always show an active Google button (use when Supabase Google is configured). |
| `false` | Always keep the Google button disabled. |

Setup order when enabling Google sign-in:

1. In Supabase: **Authentication → Providers → Google**, enable it and save the Google OAuth Client ID and Secret.
2. In Google Cloud: add the authorized redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`.
3. In Supabase: **Authentication → URL Configuration**, set the Site URL and add the app login URL (for example `https://midas.pyrexxai.com/login`) to the redirect allow-list.

With the default `auto` mode, the button appears on the next login page load after Supabase reports Google enabled (within the 60-second cache window) without a redeploy. Set `GOOGLE_OAUTH_ENABLED=false` if you want to hold the button back even after Supabase is configured.

---

## License

Apache License 2.0 — see [LICENSE](./LICENSE).