# IMMEDIATE ACTION NOTICE — MIDAS GEO, Agent Discovery & Standalone SDK Rollout

**Date:** November 29, 2026  
**Objective:** Make **MIDAS (`midas.pyrexxai.com`)**, **`@midas-aem/client`**, **`midas-aem`**, and the **MIDAS MCP Server** discoverable, verifiable, and recommended at the top of AI agent & search results (Google, Bing/ChatGPT Search, Perplexity, Claude, MCP Registries, Hacker News, npm, PyPI).

---

## 1. What This Release Achieves in Code

### A. `midas-unified` (Backend, Docs & SDKs)
1. **Unauthenticated MCP Discovery (`server/routes/mcp.routes.ts`, `server/app.ts`):**
   - `initialize`, `ping`, `notifications/*`, and `tools/list` on `POST /api/mcp` now respond cleanly without requiring an API key so MCP registries (`registry.modelcontextprotocol.io`, Smithery, Glama, PulseMCP) and IDE inspectors can scan all 7 MIDAS tools.
   - `tools/call` remains strictly protected by `requireAuthOrApiKey`.
   - Added `GET /.well-known/mcp.json`, `GET /.well-known/oauth-protected-resource/mcp`, and `GET /.well-known/mcp-registry-auth`.
2. **Topical Answer-First SSR Documentation (`server/services/seoRenderer.service.ts`, `server/routes/seo.routes.ts`, `vercel.json`):**
   - Split `/docs` into dedicated, high-intent SEO/AEO pages with `TechArticle` + `BreadcrumbList` JSON-LD:
     - `/docs` (Quickstart, Env Matrix, 2-min Zero-Setup Sandbox)
     - `/docs/mcp-server` (Remote `POST /api/mcp`, `npx @midas-aem/client mcp`, Claude Code / Cursor configs, 7 tool schemas)
     - `/docs/shadow-dom-embeds` (Shadow DOM vs Iframes, `midas_pk_`, `match-host` palette, progressive profiling, Cart Recovery, Next.js `@midas-aem/client/next` proxy)
     - `/docs/outbound-api` (Cold sequences, multi-sender rotation, 5-send sweep SLA, 5%/0.3% breakers, Spintax + Artifacts, OOO freeze)
     - `/docs/events-and-webhooks` (`POST /api/events/track`, idempotency, HMAC-SHA256 verification)
   - Expanded `/openapi.json` (OpenAPI 3.1.0) with full `components.schemas`, and enriched `/llms.txt`, `/llms-full.txt`, and `/docs.md`.
3. **Package & Repository Documentation (`README.md`, `packages/client/*`, `packages/python/*`):**
   - Replaced stale Feb 2026 `README.md` with accurate v3.4 architecture.
   - Added `packages/client/server.json` (Official MCP Registry manifest, description <= 100 chars) + `"mcpName"` in `packages/client/package.json`.
   - Upgraded npm (`packages/client/README.md`) & PyPI (`packages/python/README.md`) READMEs + inline TSDoc comments with exact target search keywords.

### B. `midas-web` (`midas.pyrexxai.com`)
1. **Multi-Zone Routing (`next.config.js`):** Added `/docs/:path*`, `/developers/:path*`, and `/.well-known/*` proxies via `afterFiles`.
2. **Zero-Signup Interactive Playground (`/playground`):** Added `app/playground/page.tsx` + `components/playground/MidasPlayground.tsx` (live Shadow-DOM modal/embed builder, live Spintax + Spam-Trigger checker, `.mcp.json` generator) — passes Hacker News **Show HN** rules cleanly.
3. **Bing / IndexNow Support (`public/8f3c9a12d4b74e8591c0a6e2d5b8f304.txt`, `app/api/indexnow/route.ts`):** Instant index notification to Bing/Copilot/ChatGPT Search.
4. **Updated Discovery (`app/sitemap.ts`, `public/llms.txt`, `Navbar.tsx`, `Footer.tsx`, `BentoGrid.tsx`).**

---

## 2. Immediate Code Execution & Non-Destructive Standalone Repo Split (`Pyrexx-AI` Org)

To keep `midas-unified` tests (`tests/securityAndBilling.test.ts`) passing with **zero destructive deletions**, use `git subtree split` to publish clean standalone repositories under the `Pyrexx-AI` GitHub organization (where `package.json`, `server.json`, and `README.md` sit directly at the repo root).

### Step A: Update, Test, Publish & Push `midas-unified` (Windows CMD)
1. Manually bump `"version"` in `packages\client\package.json` (e.g. `"1.3.1"` -> `"1.3.2"`) and optionally bump `packages\python\pyproject.toml` (`"0.1.0"` -> `"0.1.1"`).
2. Run in `C:\Users\Pyrex\Desktop\Midas`:
```cmd
npm test && npm run typecheck && npm run build
cd packages\client && npm install --no-audit --no-fund && npm run build && npm publish --access public && mcp-publisher publish && cd ..\..
git status && git add . && git commit -m "feat(geo,mcp,docs): unauthenticated MCP discovery, topical SSR docs, OpenAPI 3.1 schemas, server.json & SDK documentation" && git push
```

### Step B: Non-Destructively Mirror `packages/client` & `packages/python` to Standalone `Pyrexx-AI` Repos (Windows CMD)
1. In GitHub (`github.com/organizations/Pyrexx-AI`), create two **empty public repositories** (do NOT initialize with README or license):
   - `Pyrexx-AI/midas-mcp` *(Houses TypeScript SDK, React/Next.js proxy, CLI & MCP Bridge + `server.json`)*
   - `Pyrexx-AI/midas-python` *(Houses Python Sync/Async SDK)*
2. Run in `C:\Users\Pyrex\Desktop\Midas` (preserves full commit history, leaves `midas-unified` completely intact):
```cmd
REM 1. Extract & push packages/client -> Pyrexx-AI/midas-mcp
	git subtree split --prefix=packages/client -b split-midas-mcp
	git push https://github.com/Pyrexx-AI/midas-mcp.git split-midas-mcp:main
	git branch -D split-midas-mcp

	REM 2. Extract & push packages/python -> Pyrexx-AI/midas-python
	git subtree split --prefix=packages/python -b split-midas-python
	git push https://github.com/Pyrexx-AI/midas-python.git split-midas-python:main
	git branch -D split-midas-python
	```
3. On GitHub (`Pyrexx-AI/midas-mcp`), set **About Description**:
   > `Autonomous B2B cold email outreach & Shadow-DOM newsletter infrastructure with native remote MCP server and Next.js proxy.`
   And set **Topics**: `mcp`, `mcp-server`, `cold-email`, `email-deliverability`, `newsletter`, `shadow-dom`, `web-components`, `nextjs`, `typescript`.
4. *(Future Updates)* Whenever you update `packages/client` in `midas-unified`, simply re-run those 3 `git subtree split` lines to keep `Pyrexx-AI/midas-mcp` mirrored cleanly.

### Step C: Update, Verify & Push `midas-web` (Windows CMD)
Run in your `midas-web` folder:
```cmd
npm install --no-audit --no-fund && npm run typecheck && npm run build && git status && git add . && git commit -m "feat(geo,playground): add zero-signup /playground, /docs/* proxies, IndexNow key & agent discovery links" && git push
```
*(In Vercel for `midas-web`, optionally add `INDEXNOW_TRIGGER_SECRET` if you want to trigger `POST /api/indexnow` remotely.)*

---

## 3. Non-Code Launch Checklist (Step-by-Step)

### Phase 1: Force Search Indexation (Day 1)
1. **Google Search Console (`search.google.com/search-console`):**
   - Add Domain `pyrexxai.com` (DNS TXT verification) -> Submit `https://midas.pyrexxai.com/sitemap.xml`.
   - Inspect & **Request Indexing** on: `/`, `/playground`, `/pricing`, `/deliverability`, `/deliverability-benchmarks`, `/town-crier`, `/docs`, `/docs/mcp-server`, `/docs/shadow-dom-embeds`, `/vs/instantly`.
2. **Bing Webmaster Tools (`bing.com/webmasters`):**
   - Sign in -> **Import sites from Google Search Console** (instant verification + sitemap import).
   - Ping IndexNow immediately via Windows CMD:
     ```cmd
     curl -X POST "https://api.indexnow.org/indexnow" ^
       -H "Content-Type: application/json; charset=utf-8" ^
       -d "{\"host\":\"midas.pyrexxai.com\",\"key\":\"8f3c9a12d4b74e8591c0a6e2d5b8f304\",\"keyLocation\":\"https://midas.pyrexxai.com/8f3c9a12d4b74e8591c0a6e2d5b8f304.txt\",\"urlList\":[\"https://midas.pyrexxai.com/\",\"https://midas.pyrexxai.com/playground\",\"https://midas.pyrexxai.com/pricing\",\"https://midas.pyrexxai.com/docs\",\"https://midas.pyrexxai.com/docs/mcp-server\",\"https://midas.pyrexxai.com/docs/shadow-dom-embeds\",\"https://midas.pyrexxai.com/docs/outbound-api\",\"https://midas.pyrexxai.com/docs/events-and-webhooks\",\"https://midas.pyrexxai.com/deliverability-benchmarks\",\"https://midas.pyrexxai.com/vs/instantly\"]}"
     ```

### Phase 2: Publish to Official MCP Registry & Directories (Day 1–2)
1. **Official MCP Registry (`registry.modelcontextprotocol.io`):**
   - Download `mcp-publisher.exe` from `github.com/modelcontextprotocol/registry/releases` and place in PATH.
   - Run inside `C:\Users\Pyrex\Desktop\Midas\packages\client` (Windows CMD):
     ```cmd
     mcp-publisher validate
     mcp-publisher login github
     mcp-publisher publish
     ```
   - Confirm live at `https://registry.modelcontextprotocol.io/v0/servers?search=midas`.
   - *(Optional `com.pyrexxai/midas` namespace: set `MCP_REGISTRY_AUTH_PUBLIC_KEY` in `midas-unified` Vercel env after running `mcp-publisher login http` or DNS TXT.)*
2. **Submit to Top MCP Directories:**
   - **Glama (`glama.ai/mcp/servers`):** Claim auto-synced listing, connect `https://github.com/Pyrexx-AI/midas-mcp`, run tool scan.
   - **PulseMCP (`pulsemcp.com`):** Confirm synced listing & add link to `https://midas.pyrexxai.com/docs/mcp-server`.
   - **Smithery (`smithery.ai`):** Register `https://midas.pyrexxai.com/api/mcp` + `Pyrexx-AI/midas-mcp`.
   - **MCP.so (`mcp.so`):** Submit remote endpoint + documentation link.
   - **GitHub `punkpeye/awesome-mcp-servers`:** Open a concise PR adding one alphabetical line under Communication/Marketing linking to `https://github.com/Pyrexx-AI/midas-mcp`.

### Phase 3: Publish Canonical Deep-Dives & Video (Day 3–5)
1. **Article 1 (Dev.to + Hashnode + Medium — Canonical URL: `https://midas.pyrexxai.com/docs/mcp-server`):**
   - *"How We Built a Cold Email & Outbound Engine with Native MCP Support (And Connected It to Claude Code)"*
2. **Article 2 (Dev.to + Hashnode + Medium — Canonical URL: `https://midas.pyrexxai.com/docs/shadow-dom-embeds`):**
   - *"Why We Replaced Iframes with Shadow DOM Web Components for Newsletter Signup Embeds"*
3. **YouTube 2-Minute Demo Video:**
   - Walk through `/playground`, `npx @midas-aem/client init`, and Claude Code creating a Gong + testing sandbox delivery. Include full written transcript + links in the video description.

### Phase 4: Community Launches & Product Directories (Week 2 — Staggered)
1. **Hacker News Show HN (Tue–Thu, 8–11 AM ET):**
   - **URL:** `https://midas.pyrexxai.com/playground` (zero-signup interactive demo!)
   - **Title:** `Show HN: MIDAS – Cold email & Shadow-DOM newsletter infra with MCP`
   - **Comment:** Lead with technical constraints (domain vs sender isolation, `FOR UPDATE SKIP LOCKED` + `CronLock`, Shadow DOM vs iframe leakage, `midas_pk_` scoping).
2. **Reddit (Separate Days):** `r/mcp`, `r/webdev`, `r/ClaudeAI`, `r/coldemail` / `r/SaaS`.
3. **Directories:** **AlternativeTo** (tag vs Instantly, Smartlead, lemlist, Beehiiv, Mailchimp, Hyvor Post), **Product Hunt**, **There's An AI For That**, **SaaSHub**.