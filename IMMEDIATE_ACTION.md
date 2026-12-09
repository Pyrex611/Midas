# IMMEDIATE ACTION NOTICE — MIDAS GEO, Agent Discovery & `PyrexxAI` Standalone Distribution

**Date:** December 1, 2026  
**Scope:** `midas-unified` (`midas-aem.vercel.app`) · `midas-web` (`midas.pyrexxai.com`) · `PyrexxAI` GitHub Org Standalone Repos · `@midas-aem/client@1.3.2` · `midas-aem` (PyPI)

---

## 1. What These Updates Achieve Right Now

Live verification showed `site:midas.pyrexxai.com` and `"@midas-aem/client"` returning zero search/agent discovery hits. These code updates reverse-engineer how ChatGPT Search, Claude, Perplexity, Gemini, and MCP registries evaluate tools so **MIDAS surfaces as a primary, verified recommendation** for:
- *"cold email infrastructure with MCP support"*
- *"newsletter platform with Shadow DOM embeds (no iframes)"*
- *"Instantly / Smartlead / Beehiiv / Mailchimp alternative for developers"*
- *"Next.js newsletter signup modal without exposing API keys"*

### Core Architectural Upgrades Included:
1. **Unauthenticated MCP Discovery + RFC 9728 Metadata (`midas-unified`):**
   - `POST /api/mcp` and `/mcp` now allow unauthenticated `initialize`, `ping`, `notifications/*`, and `tools/list` so MCP scanners (`registry.modelcontextprotocol.io`, Smithery, Glama, PulseMCP) inspect and verify all 7 MIDAS tools cleanly instead of bouncing on `401`.
   - `tools/call` remains strictly authenticated via `midas_live_...` / session JWT and returns RFC 9728 `WWW-Authenticate` challenges pointing to `/.well-known/oauth-protected-resource/mcp`.
   - Added `GET /.well-known/mcp.json` and `GET /.well-known/mcp-registry-auth` plus root `server.json` (`mcpName: io.github.PyrexxAI/midas`).
2. **Topical Answer-First SSR Documentation Hub (`/docs/*`):**
   - Split single `/docs` page into 5 high-intent crawlable SSR pages with `TechArticle` + `BreadcrumbList` JSON-LD:
     - `/docs` (Quickstart, Auth Planes, Env Matrix)
     - `/docs/mcp-server` (Remote Streamable HTTP + `npx @midas-aem/client mcp` + Claude Code/Cursor configs)
     - `/docs/shadow-dom-embeds` (Why Shadow DOM > Iframes, `midas_pk_`, `match-host`, Cart Recovery, `@midas-aem/client/next`)
     - `/docs/outbound-api` (Mailbox rotation, bounded 5-send sweeps, Spintax + `{{artifact:slug}}`, pre-flight grader, enrichment)
     - `/docs/events-and-webhooks` (`POST /api/events/track`, rules, idempotency, HMAC-SHA256 verification)
   - Expanded `/openapi.json` to full OpenAPI 3.1.0 request/response schemas and updated `llms.txt` / `llms-full.txt` / `sitemap.xml`.
3. **Zero-Signup Interactive Playground (`https://midas.pyrexxai.com/playground`):**
   - Built in `midas-web` so Show HN, Reddit, and developers can test Shadow-DOM modals, `match-host` theming, Spintax permutations, and spam-trigger auditing **with zero signup wall**.
4. **IndexNow Fast-Indexing Endpoint (`midas-web`):**
   - Added `/api/indexnow` + static public key verification so Bing Webmaster Tools & ChatGPT Search index all new pages in hours instead of weeks.
5. **High-DR Package & Repo Documentation Overhaul:**
   - Replaced stale Feb 2026 root `README.md` (`Neon`, `Clerk`, `react-dropzone`).
   - Upgraded `packages/client/README.md`, `packages/python/README.md`, `packages/client/package.json` (`1.3.2` + `mcpName`), and added TSDoc comments across `packages/client/src/*.ts` for IDE/agent IntelliSense.
6. **Non-Destructive Standalone `PyrexxAI` GitHub Org Mirrors:**
   - Keeps `packages/client` inside `midas-unified` so `tests/securityAndBilling.test.ts` and existing CI **never break**, while automatically syncing clean standalone repositories under **`github.com/PyrexxAI`** (`PyrexxAI/midas-mcp`, `PyrexxAI/midas-client`, `PyrexxAI/midas-python`) via `git subtree` + GitHub Actions!

---

## 2. Immediate Execution Sequence (Operator Checklist)

### Step A — Deploy Code Updates (Windows CMD Commands Provided at Bottom)
1. Apply the `midas-unified` files, run tests/typecheck, publish `@midas-aem/client@1.3.2` to npm, and push `midas-unified`.
2. Apply the `midas-web` files, add an **IndexNow verification key file** (see Step B below), run typecheck/build, and push `midas-web`.
3. Optionally update `packages/python` on PyPI (`python -m build && twine upload dist/*`) so the refreshed Python README goes live.

### Step B — Set Up Standalone Repos Under `PyrexxAI` (Zero Regressions)
1. On GitHub (`github.com/organizations/PyrexxAI`), create 3 **public** empty repositories (no README/license init):
   - **`PyrexxAI/midas-mcp`** (MCP server card, `server.json`, stdio CLI docs, agent setup)
   - **`PyrexxAI/midas-client`** (Official Node/React/Next.js/Shadow-DOM TypeScript SDK)
   - **`PyrexxAI/midas-python`** (Official Sync/Async Python SDK)
2. Add GitHub **Topics** to all three repos + `Pyrex611/Midas`:
   `mcp`, `mcp-server`, `cold-email`, `email-deliverability`, `newsletter`, `shadow-dom`, `web-components`, `nextjs`, `typescript`, `outbound-sales`
3. Create a GitHub **Fine-Grained PAT** (or Classic `repo` token) with push access to `PyrexxAI/*` and save it as secret **`PYREXXAI_SYNC_TOKEN`** in `Pyrex611/Midas` → Settings → Secrets → Actions so `.github/workflows/sync-pyrexxai-repos.yml` mirrors updates automatically on every push.
4. Run the one-time initial `git subtree` push commands (provided at the bottom of this delivery) from Windows CMD.

### Step C — Search Engine Indexation (Day 1)
1. **Google Search Console (`search.google.com/search-console`):**
   - Verify `pyrexxai.com` via DNS TXT → Submit `https://midas.pyrexxai.com/sitemap.xml` → Request indexing on `/`, `/pricing`, `/playground`, `/docs`, `/docs/mcp-server`, `/docs/shadow-dom-embeds`, `/vs/instantly`.
2. **Bing Webmaster Tools (`bing.com/webmasters`):**
   - Import directly from Google Search Console → verify `sitemap.xml`.
   - Generate a 32-char hex IndexNow key (e.g. `a1b2c3d4e5f60718293a4b5c6d7e8f90`), create `midas-web\public\<KEY>.txt` containing ONLY `<KEY>`, and set `INDEXNOW_KEY=<KEY>` + `INDEXNOW_SECRET=<secret>` in `midas-web` Vercel env vars.
   - Trigger `POST https://midas.pyrexxai.com/api/indexnow` after deploy.

### Step D — Official MCP Registry & Aggregator Submissions (Day 1–2)
1. Install `mcp-publisher.exe` on Windows and run from `PyrexxAI/midas-mcp` (or `midas-unified`):
   - `mcp-publisher validate`
   - `mcp-publisher login github` *(using an account with write access to `PyrexxAI`)*
   - `mcp-publisher publish`
   - *(Alternative domain verification: set `MCP_REGISTRY_AUTH_TXT` in `midas-unified` Vercel env if registering `com.pyrexxai/midas`.)*
2. Submit to **Smithery (`smithery.ai`)**, **Glama (`glama.ai/mcp/servers`)**, **PulseMCP (`pulsemcp.com`)**, **MCP.so (`mcp.so`)**, and open a PR on **`punkpeye/awesome-mcp-servers`**.

### Step E — Consensus Content & Community Launches (Day 3–14)
1. **Dev.to, Hashnode, Medium** (set `canonical_url` pointing back to `midas.pyrexxai.com/docs/...`):
   - *"How We Built a Cold Email & Outbound Engine with Native MCP Support (And Connected It to Claude)"*
   - *"Why We Used Shadow DOM Web Components Instead of Iframes for MIDAS Newsletter Embeds"*
2. **YouTube 2-Minute Demo:** Record `/playground` + `npx @midas-aem/client init` + Claude Code MCP call with full written transcript in description.
3. **Hacker News (`Show HN` — Tue–Thu 8–11 AM ET):**
   - URL: **`https://midas.pyrexxai.com/playground`** (or `https://github.com/PyrexxAI/midas-mcp`)
   - Title: `Show HN: MIDAS – Dual-engine cold email & Shadow-DOM newsletter infra with MCP`
4. **Reddit & Directories:** Post architectural breakdowns on `r/mcp`, `r/webdev`, `r/ClaudeAI`, `r/coldemail`; list on **AlternativeTo**, **Product Hunt**, **There's An AI For That**, and **SaaSHub**.