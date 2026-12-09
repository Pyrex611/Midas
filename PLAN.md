# PLAN.md — Master Engineering & Product Delivery Roadmap (Full Context Ledger)

**Project:** MIDAS Autonomous Email Management System (`Golden Email Infrastructure`)  
**Current Version:** `v3.3.1-PROD`  
**Hosting & Runtime:** Vercel Serverless (`/api/index.ts`, Node 20, 30s `maxDuration`, 15s Express `requestTimeoutGuard`) + Vite React 18 SPA  
**Database & Storage:** Supabase PostgreSQL (`prisma/schema.prisma`, `@prisma/adapter-pg` + `pg.Pool` max 2; Neon backward-compatible) + Supabase Storage (`midas-uploads`) / Vercel Blob  
**Auth & Billing:** Supabase Auth (Google OAuth + MIDAS-delivered 6-Digit Email OTP + Password + OTP Password Set/Reset for Clerk-migrated accounts) + Legacy Clerk dual support + Dodo Payments (`SCOUT` / `CHIEF` / `SYNDICATE`)  

---

## 1. COMPLETED DEVELOPMENT ARCHIVE (THROUGH `v3.3.1-PROD`)

### Phase 1–3 & Pre-Main Foundations (Completed)
- [x] **Security & RBAC:** Tightened CORS, removed hardcoded secret fallbacks, added `requireCampaignRole` (`OWNER`/`EDITOR`/`VIEWER`), scoped cross-tenant reply matching to domain owners, modularized verification (`mock`, `bounceban`, `neverbounce`, `zerobounce`).
- [x] **Multi-Scheduler Safety:** `CronLock` table (`queue`, `leads`, `followups`, `newsletter`, `snapshots`), atomic conditional `Sender` quota claiming, Upstash QStash verification (`cronAuth.middleware.ts`), Campaign Automation UI tab.
- [x] **Deliverability Split:** Separated `Domain` (DNS/credentials/BIMI) from `Sender` (per-mailbox warmup & daily quotas), added RFC-8058 one-click unsubscribe (`/api/unsubscribe/:token`), BYO Mailgun encrypted keys, and `/admin` operator view.

### Phases A, B & C.0/C.1: Dual-Engine, AI Studio, Knowledge Base & SDKs (Completed)
- [x] **Dual-Engine Architecture:** Bounded `LIMIT 5` queue sweeps (`SEND_SWEEP_BATCH_SIZE = 5`) + 20s per-sender cooldowns (`SENDER_COOLDOWN_SECONDS = 20`) across **Campaigns** (outbound rotation) and **Town Crier** (`Gong` newsletter channels + sub-60s welcome autoresponders + Shadow-DOM `widget.js` with progressive profiling).
- [x] **Multi-ESP & DNS Telemetry:** Pluggable `EspRouterService` (`mailgun`, `resend` guarded against cold outreach, `smtp`), authoritative DNS/DMARC/BIMI inspector (`dns.service.ts`), bot-filtered open/click tracking (`isBotScanner` handling Apple MPP `17.0.0.0/8`), `DomainHealthSnapshot`, and Zero-Setup Sandbox (`sandbox.service.ts`).
- [x] **AI Studio, Grounding & Billing:** Multi-provider AI Studio (`aigateway`, `openrouter`, `gemini`, `openai`, `deepseek`, `ollama`, `mock`) with encrypted keys & topbar switcher; `KnowledgeBase` (Text, SSRF-guarded URL scrapes, pure-Node `.pdf`/`.docx`/`.md` extraction); `Artifact` smart links (`{{artifact:slug}}`) & MIME attachments; `SequenceAgentService` 9-intent state-graph classifier; `ComplianceService` pre-flight grader; `EnrichmentService`; Dodo Payments tiering (`SCOUT` Free, `CHIEF` $35/mo, `SYNDICATE` $99/mo); Priority Notification Center + desktop alerts; SSRF-guarded HMAC CRM Webhooks.
- [x] **Royal Thistle UI & SDKs:** `#F3EBF6` / `#4A2559` / `#D4AF37` design system (`src/index.css`), Lineicons 4.0 (`src/lib/icons.tsx`), `AppShell`, `Sheet` slide-over drawers, `ConfirmDialog`, `CommandPalette` (`Cmd+K`), `@midas-aem/client` (ESM/CJS/React/CLI), `midas-aem` Python SDK, `cli/midas.js`, standalone 3-column `/docs` portal.

### Stage 1: Stabilization Patch Sprint (Completed)
- [x] **PATCH-1.1 (Public Widget CORS):** Isolated `publicWildcardCors` (`origin: '*'`) ahead of rate limiters on `/api/public/town-crier*`, `/api/track*`, and `/api/unsubscribe*` in `server/app.ts`.
- [x] **PATCH-1.2 (AI Grounding & Salvaged Strategy Editing):** Injected `params.companyContext` in `PromptManager.buildPrompt()`, propagated `campaignId` from `campaign.core` & `campaign.drafts` controllers, and salvaged `context`, `reference`, and `senderName` from legacy `EditCampaignModal`/`EditSenderModal` into `EditStrategyModal.tsx` & `CampaignSettingsTab.tsx`.
- [x] **PATCH-1.3 (Inbox Polling Closure):** Fixed stale `activeThreadId` closure inside 20s polling interval in `src/pages/Inbox.tsx`.
- [x] **PATCH-1.4 (Follow-Up, OOO State-Graph & Bounce Hygiene):** Preserved raw templates inside `FollowUpService` so `{{artifact:slug}}` & Spintax resolve at dispatch time; implemented `OOO_FROZEN` + `frozenUntil` pause/resume cycle in `sequenceAgentService` & `followUpService`; propagated `userId`/`campaignId`/`brandOptions`/`PlanGuard` into `sequenceAgentService`; purged `PendingEmail` on bounces/complaints; skipped `BOUNCED` leads in `emailQueueService`; fixed `Set<string>` TS inference in `townCrier.public.routes.ts` & `townCrier.controller.ts`.
- [x] **PATCH-1.5 (PlanGuard & Artifact Parity Across Queues):** Enforced monthly caps & `recordEmailSent()` inside `emailQueueService` & `newsletterQueueService`; wired `artifactService` (`{{artifact:slug}}` + `MIME_ATTACHMENT`) into `newsletterQueueService`; added & wired `assertDomainCapacity`, `assertSenderCapacity`, `assertGongCapacity`, `assertLeadCapacity`, `assertSubscriberCapacity`, and `assertFeatureAccess`.
- [x] **PATCH-1.6 (Multi-ESP, Auth, Webhooks & Cron Snapshots):** Added `nodemailer` + `@types/nodemailer` and live Resend/SMTP credential verification inside `domainService.connectEspDomain()`; added `/api/cron/snapshots` to `vercel.json` & `frequent-scheduler.yml`; added `redirect: 'manual'` in `webhookDispatchService`; handled missing tokens with `401` in dual-auth mode; added `leads:*` API scopes; fixed `getMyInvites` (`sender` projection) & `acceptInvite` (email verification + `upsert`).

### Stage 2: Cleanup, Pre-Launch Gate & Build Fixes (Completed)
- [x] **CLEANUP-2.1:** Purged 17 superseded dead files (`campaign.service.ts`, `draft.service.ts`, `autoReply.service.ts`, `lead.service.ts`, 11 unused UI components, `midas-client-1.0.0.tgz`, `INTEGRATION.md`).
- [x] **CLEANUP-2.2:** Untracked `README.md` from `.gitignore`, created root `README.md`, cleaned formatting in `INTENT.md` and `GUIDE.md`.
- [x] **LAUNCH-2.3:** Created idempotent `20261117000000_enterprise_schema_sync` migration + `scripts/baseline-migrations.js --auto` so `vercel-build` runs `prisma migrate deploy` cleanly on Supabase; removed hardcoded production fallback secrets in `operatorAuth.ts` & `tracking.ts` and exposed passphrase hint from `AdminDashboard.tsx`.
- [x] **BUILD-FIX:** Replaced `react-dropzone` inside `src/components/UploadArea.tsx` with native HTML5 drag-and-drop and removed `react-dropzone` from `package.json`; fixed `NodeJS.Timeout` and global `process` TS errors in `AdminDashboard.tsx`, `UploadArea.tsx`, and `src/lib/townCrierClient.ts` so `tsconfig.client.json` (`npm run typecheck`) passes cleanly.

### Stage 3A: Auth v2, Supabase OTP Hook, `isAdmin` Bootstrap, Onboarding & Plan UI (Completed)
- [x] **Auth UI v2 (`AuthExperience.tsx`, `Login.tsx`, `SignUp.tsx`):** Claude.ai-inspired split card layout — Left static minimalist Town Crier Showcase Card (Page 1) & Outbound Showcase Card (Page 2) toggled via plain background-free `<` / `>` arrows; Right Auth Card with Google OAuth active, Apple OAuth frosted/disabled ("Soon"), 6-digit Email OTP (default), Password login, and **Set / Reset Password via 6-Digit OTP** (creates/recovers Supabase credentials cleanly for Clerk-migrated accounts via `POST /auth/v1/otp` `create_user: true` + `PUT /auth/v1/user`).
- [x] **Supabase Send Email Auth Hook (`authEmailHook.service.ts`):** Standard Webhooks verified `POST /api/webhooks/supabase/auth-email` dispatching 6-digit OTPs, magic links, email change tokens, and password change alerts through MIDAS's Royal Thistle card envelope & ESP router with link/open tracking disabled (`disableTracking: true`).
- [x] **`isAdmin` Zero-Lockout Bootstrap & Bypass:** `requireAdmin` verifies `isAdmin` directly from Postgres (zero stale cache); `GET /api/admin/access-status` enables Bootstrap Mode whenever `adminCount === 0`; `AdminDashboard.tsx` allows claiming first admin, managing admin roles (with Last-Admin revocation guard), and redirects non-admins to `/`; `PlanGuardService` grants `isAdmin` unlimited quotas.
- [x] **Persona Onboarding $\rightarrow$ Plan Selector Modal:** Added `onboarding_persona` & `onboarding_completed_at` to `UserSettings` (`20261118000000_add_onboarding_persona`); 2-step `PersonaOnboardingModal` calibrates persona (`TOWN_CRIER` | `OUTBOUND` | `HYBRID`) and immediately chains into `PlanSelectorModal` (`~~$50~~ $35` Chief Founding Rate, dynamic annual toggle when `annualAvailable: true`, `AppShell` live Plan Pill).

---

## 2. SCHEDULED & REMAINING DEVELOPMENT ROADMAP (GRANULAR EXECUTION SPEC)

### STAGE 3B: Web Engine Optimizations (AEO / SEO / GEO) & Remote MCP Server *(NEXT UP)*
- [ ] **TASK 3B.1 — Crawlable SSR / Pre-Rendered Public Discovery Pages:**
  - *Problem:* Current Vite SPA returns a bare `<div id="root"></div>` to HTTP crawlers (`GPTBot`, `ClaudeBot`, `PerplexityBot`, `OAI-SearchBot`).
  - *Execution:* Serve semantic pre-rendered/SSR HTML snapshots from Express (before SPA fallback in `vercel.json`) for unauthenticated `/`, `/pricing`, `/docs`, `/deliverability-benchmarks`, and programmatic comparison pages (`/vs/instantly`, `/vs/smartlead`, `/vs/beehiiv`).
  - *Content Standards:* Place concise **40–60 word AEO answer blocks** immediately under question-led `<h2>` headings; publish dated primary benchmarks (e.g., 5-send sweep deliverability & Apple MPP filtering metrics) for E-E-A-T and GEO citations.
- [ ] **TASK 3B.2 — Machine-Readable Discovery Surfaces & JSON-LD Graph:**
  - Serve `GET /llms.txt` (v2 index), `GET /llms-full.txt`, `GET /docs.md` (token-efficient Markdown documentation twin), `GET /openapi.json` (OpenAPI 3.1 spec), `GET /robots.txt` (explicitly allowing `GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`, `OAI-SearchBot`), and `GET /sitemap.xml`.
  - Embed validated Schema.org JSON-LD: `SoftwareApplication`, `Organization` (`sameAs` GitHub/NPM/PyPI, `knowsAbout`), `Article`, and `BreadcrumbList` (explicitly avoiding deprecated Google FAQ rich-result markup).
- [ ] **TASK 3B.3 — Remote Stateless MCP Server & CLI Stdio Bridge:**
  - Implement `POST /api/mcp` authenticated via scoped `midas_live_` Bearer keys (`dualAuth.middleware.ts`).
  - Expose JSON-RPC MCP tools: `midas_create_gong_channel`, `midas_get_embed_snippet`, `midas_send_sandbox_test`, `midas_get_campaign_health`, `midas_create_artifact`, and `midas_subscribe_contact`.
  - Add `npx @midas-aem/client mcp` stdio bridge inside `packages/client/src/cli.ts` for Claude Code, Cursor, and Codex.

### STAGE 3C: Zero-CLI `@midas-aem/client` & Security Key Scoping *(HELD PENDING USER SCOPE SIGN-OFF)*
- [ ] **TASK 3C.1 — Zero-CLI Server Proxy (`@midas-aem/client/next`):**
  - Remove risky `NEXT_PUBLIC_MIDAS_API_KEY` pattern from `packages/client/src/cli.ts`, `packages/client/src/react.tsx`, and `src/lib/townCrierClient.ts`.
  - Export `export { POST } from '@midas-aem/client/next'` reading server-only `process.env.MIDAS_API_KEY`, while `<MidasModal />` defaults to `/api/midas/subscribe` on same-origin.
- [ ] **TASK 3C.2 — Publishable HTML Ingestion Key (`midas_pk_...`):**
  - Optional write-only key prefix (`midas_pk_...`) strictly limited to `POST /api/public/town-crier/subscribe` for static HTML/Webflow embeds (zero read/campaign/lead/delete access + optional `allowedOrigins` pinning).
- [ ] **TASK 3C.3 — Developer Docs Environment Variable Matrix:**
  - Add exhaustive Environment Variables reference table (`MIDAS_API_KEY`, `MIDAS_BASE_URL`, `MIDAS_WEBHOOK_SECRET`, `MIDAS_PUBLISHABLE_KEY`) to `DeveloperDocs.tsx` and `GUIDE.md`.

### STAGE 3D: Smart AI Router, Perplexity Research, Town Crier 3-Draft Studio & Checklist
- [ ] **TASK 3D.1 — Cost-Optimized Task AI Router (`server/services/ai.service.ts`):**
  - Keep **Vercel AI Gateway** (`aigateway`) free-tier credit models (`openai/gpt-4o-mini`, `deepseek/deepseek-chat`, `meta-llama/llama-3.3-70b-instruct`) as primary workhorse.
  - Auto-route any selected `gemini-*` model directly through `GeminiProvider` (`GEMINI_API_KEY` Google AI Studio) to conserve Vercel Gateway credits.
  - Route self-critique passes, long-context `KnowledgeBase` synthesis, and Gateway `402`/`429` failovers to `OpenRouterProvider` (`OPENROUTER_API_KEY`).
- [ ] **TASK 3D.2 — Perplexity `perplexity/sonar` Ultra-Personalization (`enrichment.service.ts`):**
  - Route live web-grounded company research through Vercel AI Gateway using **`perplexity/sonar`** (with `low` search context—explicitly avoiding costly `sonar-deep-research` loops).
  - Persist live citations, recent company achievements, and hiring hooks into `Lead.enrichedData` and expose `{{recent_achievement}}` and `{{company_specialization}}` interpolation tokens in `PersonalisationService`.
- [ ] **TASK 3D.3 — Town Crier Brand & Goal-Aware 3-Sample Iterative Content & Image Studio:**
  - Pull context from `Gong.description`, attached `KnowledgeBase`, attached `Artifact`s, **user-favorited historical `NewsletterBroadcast` drafts** (`isFavorite` / `rating` schema addition), and optional user activation inputs (`goal`, `contentType`, `description`, `sampleDraft`).
  - Synthesize **3 distinct tonal variants** in parallel (`Promise.allSettled`) $\rightarrow$ execute an automated **Self-Critique & Brand-Alignment Pass** via OpenRouter before returning $\rightarrow$ render interactive selection (`0–3` variants locked as fit) + natural-language feedback input to regenerate only unselected slots until approved.
  - Add AI hero image prompt generation $\rightarrow$ image generation (`gpt-image-1` / `imagen-3`) $\rightarrow$ permanent CDN upload via `BlobService` $\rightarrow$ auto-register as `Artifact` (`type: 'IMAGE'`) embedded inside `EmailTemplateService` (`card` / `editorial`).
- [ ] **TASK 3D.4 — First-3-Minutes Interactive Onboarding Checklist Drawer (`AppShell.tsx`):**
  - Contextual checklist tailored by `UserSettings.onboardingPersona` (`TOWN_CRIER` | `OUTBOUND` | `HYBRID`) tracking: 1-Click Sandbox Send $\rightarrow$ First Gong or Campaign $\rightarrow$ Domain/Sender Verification $\rightarrow$ API Key Provisioning.

### STAGE 4: Continuation Plan — 2026 Market & Deliverability Multipliers
- [ ] **TASK 4.1 — Peer-to-Peer Warmup Exchange Pool:** Opt-in cross-tenant real mailbox reply threads + spam-folder rescue loop (`WarmupPool` model + scheduled cron).
- [ ] **TASK 4.2 — Paid Town Crier Newsletters & Double Opt-In:** Dodo Payments subscription gating per `Gong` channel (`paid_only` tiers) + optional double opt-in confirmation links.
- [ ] **TASK 4.3 — Signal-Based Outbound Webhook Triggers:** `SignalTriggerRule` endpoints enrolling leads dynamically from Clay/Stripe/intent webhooks with `{{signal_context}}`.
- [ ] **TASK 4.4 — 2026 Copy & Timezone Peak Intelligence:** Update `ComplianceService` to warn on first touches `> 85` words (2026 `<50–80` word `1.47%` reply benchmark) and infer recipient timezone for **7am recipient-local send windows** (`1.34%` peak).
- [ ] **TASK 4.5 — Seed-List Inbox Placement Tester:** Automated Primary vs Promotions vs Spam diagnostic across seeded Gmail/Outlook/Yahoo accounts.
- [ ] **TASK 4.6 — Apple OAuth Activation:** Provision Apple Developer Services ID + `.p8` 6-month JWT rotation in Supabase and unblur the Apple OAuth button in `AuthExperience.tsx`.



# PLAN.md — Master Engineering & Product Delivery Roadmap (Full Context Ledger)

**Project:** MIDAS Autonomous Email Management System (`Golden Email Infrastructure`)  
**Current Version:** `v3.4.0-PROD` (Sprint Phase 1 Shipped)  
**Hosting & Runtime:** Vercel Serverless (`/api/index.ts`, Node 20, 30s `maxDuration`, 15s Express `requestTimeoutGuard`) + Vite React 18 SPA  
**Database & Storage:** Supabase PostgreSQL (`prisma/schema.prisma`, `@prisma/adapter-pg` + `pg.Pool` max 2; Neon backward-compatible) + Supabase Storage (`midas-uploads`) / Vercel Blob  
**Auth & Billing:** Supabase Auth (Google OAuth + MIDAS-delivered 6–8 Digit Email OTP + Password + OTP Password Set/Reset for Clerk-migrated accounts) + Legacy Clerk dual support + Dodo Payments (`SCOUT` / `CHIEF` / `SYNDICATE`)  

---

## 1. COMPLETED DEVELOPMENT ARCHIVE

### Phase 1–3, Phases A–C & Stages 1–3B (Completed)
- **Foundations & Deliverability Split:** RBAC, `CronLock`, `Domain` vs `Sender` split, RFC-8058 one-click unsubscribe, BYO Mailgun/Resend/SMTP, `EspRouterService`, DNS/DMARC/BIMI inspector, Apple MPP & sub-4s bot open filtering, `DomainHealthSnapshot`, Zero-Setup Sandbox, Knowledge Bases, Tracked Artifacts (`{{artifact:slug}}` + `MIME_ATTACHMENT`), 9-intent AI State-Graph + `OOO_FROZEN`, `ComplianceService`, `EnrichmentService`, Dodo Payments (`SCOUT`/`CHIEF`/`SYNDICATE`), Webhooks HMAC, Priority Notifications, Royal Thistle UI + Lineicons.
- **Stage 3A (Auth v2 & Onboarding):** Split Auth card with flexible 6–8 digit OTP + Magic Sign-In button, Clerk-migrated account recovery, Supabase Send Email Auth Hook (`disableTracking: true`), `isAdmin` zero-lockout Bootstrap Mode, `PersonaOnboardingModal` -> `PlanSelectorModal`.
- **Stage 3B (AEO/GEO SSR, Discovery & Remote MCP):** Crawlable SSR (`/overview`, `/pricing`, `/deliverability-benchmarks`, `/vs/*`, bot-UA `/docs`), `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/llms-full.txt`, `/docs.md`, `/openapi.json`, Remote Stateless Streamable HTTP MCP Server (`POST /api/mcp` + `npx @midas-aem/client mcp`).

### Immediate Sprint — Phase 1: Frictionless Capture, Keys, Palette Matching, Cart Recovery & Stage 3C (Completed)
- [x] **CI/CD Workflow Fix:** Replaced `npm ci` / `cache: 'npm'` (incompatible with gitignored `package-lock.json`) with `npm install --no-audit --no-fund` in `.github/workflows/npm-publish.yml` and `.github/workflows/ci.yml`.
- [x] **Consolidated Database Migration (`20261128000000_sprint4_launch_core`):** Idempotent DDL + backfills covering both Phase 1 & Phase 2 models (`Gong` publishable keys/origins/palette/branding/cart recovery, `CaptureSession`, `GongSubscription`, `UserSettings.publicHandle`/`digestEnabled`, `NewsletterBroadcast.isPublicArchive`, `Lead.timezone`/`engagedViaNewsletter`, `Campaign.pauseOnNewsletterSignup`/`useRecipientTimezone`, `EventTriggerRule`, `BehavioralEvent`, `PendingEventDispatch`).
- [x] **Gong Publishable Keys (`midas_pk_...`) + Origin Pinning:** Per-Gong write-only publishable keys (no changes to secret `midas_live_` keys), key rotation, `allowedOrigins` checking, bulk/campaign restrictions enforced on `midas_pk_`, and all browser embed snippets migrated to `midas_pk_`.
- [x] **Unified Subscription Integrations & Full Color Palette System:** `themeMode` (`custom` | `match-host` host CSS/variable sampling), 4-color palette pickers (`accentColor`, `bgColor`, `textColor`, `buttonTextColor`), fixed `data-layout="horizontal"` flex inputs, `data-tags`, `utm_*` + `referrer` + `x-vercel-ip-country` + `deviceType` enrichment, `redirectUrl`, JS lifecycle callbacks, and **"Powered by MIDAS"** badge (toggleable on paid tiers).
- [x] **Partial Capture & Cart Recovery Engine (`CaptureSession`):** Email-first anchoring, 2-step & `blur`/`keepalive` partial capture (`POST /capture-partial`), default/custom recovery templates, 1-click completion/resume (`/recover/:token`), anti-abuse 14-day cooldown + suppression checks, bounded `LIMIT 5` processing via `/api/cron/newsletter`, and recovery funnel metrics.
- [x] **Complete Stage 3C (`@midas-aem/client` v1.3.0):** Fixed `<MidasModal />` double-open bug, full `schema` + palette + callback prop parity, Zero-CLI `@midas-aem/client/next` server proxy export (`POST`), browser-safe lazy `crypto`, and updated `npx @midas-aem/client init` scaffolding.
- [x] **Launch UX & Deliverability "Little Things" (Phase 1 Batch):**
  - Inline email typo catcher (`gmial.com` -> `gmail.com`) & disposable domain guard inside `widget.js`.
  - Embeddable live reader counter (`GET /api/public/town-crier/gongs/:key/count` + `data-town-crier-count`).
  - Cross-engine collision protection (`Lead.engagedViaNewsletter` + automatic cold-outreach pause when a lead subscribes to a Gong).
  - 1-Click **"Send Preview to Me"** (`POST /api/town-crier/test-preview`) & inline **`{{` token autocomplete** (`TokenTextarea`) inside Gong Autoresponder, Cart Recovery, and Broadcast editors.
  - Copy-paste **Stack Recipes** (HTML, Inline Horizontal, React/Next.js Proxy, Astro, SvelteKit, Webflow/Framer, WordPress, Node SDK) in `TownCrierEmbedDrawer.tsx`.

---

## 2. IMMEDIATE SPRINT — PHASE 2 *(NEXT UP)*
*Goal: Public web publications, RSS, self-serve subscriber retention, full platform API parity, behavioral triggers, and campaign polish.*

- [ ] **TASK 4B.1 — Hosted Public Gong Landing Pages, Broadcast Archives & Auto-Generated RSS 2.0 Feed:**
  - Zero-JS SSR pages at `/g/:handle/:gongSlug`, `/g/:handle`, `/g/:gongId`, `/g/:slug`, `/g/.../issues/:broadcastId`, and **`/g/.../rss.xml`** (auto-generated RSS 2.0 feed + OpenGraph social link cards + `sitemap.xml` registration).
- [ ] **TASK 4B.2 — Public Check-Subscriber API & Self-Serve Preference Center:**
  - `GET /api/public/town-crier/subscribers/status` & `PATCH /api/public/town-crier/subscribers/preferences` (`midas_live_` only).
  - Tokenized Preference Center (`/p/:token`) leveraging `GongSubscription` for per-Gong cadence & channel toggles, linked alongside Unsubscribe in Town Crier footers.
- [ ] **TASK 4B.3 — Open `requireAuthOrApiKey` on Domains, Knowledge Base & Inbox:**
  - Enable `domains:*`, `knowledge:*`, and `inbox:*` API-key scopes in `server/app.ts`, `domain.routes.ts`, `knowledge.routes.ts`, `inbox.routes.ts`, and `ApiKeySettings.tsx`.
- [ ] **TASK 4B.4 — Event-Driven Transactional & Behavioral API (`POST /api/events/track`):**
  - `eventTrigger.service.ts` + `event.routes.ts` executing immediate transactional emails (`safeWaitUntil`), delayed queue dispatches (`PendingEventDispatch`), `ENROLL_CAMPAIGN`, and `SUBSCRIBE_GONG` + rules management UI + `trackEvent()` SDK verification.
- [ ] **TASK 4B.5 — Sprint Phase 2 "Little Things" & Campaign Polish:**
  - **Recipient Local Timezone Inference** (`Lead.timezone` inferred from domain TLD / enriched HQ + `Campaign.useRecipientTimezone` morning window routing in `emailQueueService` + `CampaignAutomationTab`).
  - **Link Health Check** inside `ComplianceService::gradeEmail` (verifies `{{artifact:slug}}` / CTA URLs do not return 404).
  - **Monday Morning Owner Deliverability & Growth Digest** (weekly `card` email dispatched via `/api/cron/snapshots` honoring `UserSettings.digestEnabled` & `lastDigestSentAt`).
  - Wire `<TokenTextarea />`, 1-Click **"Send Preview to Me"**, and `"Engaged via Newsletter"` collision badge into Campaign Drafts & `LeadDrawer.tsx`.
  - Final `DeveloperDocs.tsx` & `seoRenderer.service.ts` (`/docs.md`, `/openapi.json`, `/llms*.txt`) sync including Environment Variable Matrix (`MIDAS_API_KEY`, `MIDAS_PUBLISHABLE_KEY`, `MIDAS_BASE_URL`, `MIDAS_WEBHOOK_SECRET`).

---

## 3. UPDATED ONGOING DEVELOPMENT PLAN *(Post-Sprint Roadmap)*

### A. Audience Compliance, CRM & Sequence Intelligence
1. **Double Opt-In (DOI) Toggle per Gong:** Stage public signups as `PENDING_CONFIRMATION` and dispatch tokenized verification before activating `SUBSCRIBED`.
2. **Expanded Outbound CRM Webhook Events & Delivery Replay:** Emit `lead.bounced`, `lead.unsubscribed`, `campaign.completed`, `gong.unsubscribed`, and `gong.abandoned`, plus 1-click **"Replay Delivery"** in `WebhookSettings.tsx`.
3. **Global Cross-Campaign Lead Suppression & CSV DNC Sync:** Auto-suppress leads across *all* workspace campaigns on any unsubscribe, bounce, or complaint, plus bulk DNC CSV imports.
4. **Campaign A/B Variant Winner Auto-Promotion:** Shift 70%+ of remaining queue volume toward the `Draft` variation achieving the highest human reply/open rate after 50+ sends.

### B. Stage 3D — Smart AI Router, Perplexity Research & Town Crier 3-Draft Studio
1. **Cost-Optimized Multi-Provider AI Router:** Route `gemini-*` directly via `GeminiProvider`, keep Vercel AI Gateway for fast workhorse models (`gpt-4o-mini`, `deepseek-chat`, `llama-3.3-70b`), and fail over self-critique / `402` / `429` calls to `OpenRouterProvider`.
2. **Perplexity `perplexity/sonar` Lead Ultra-Personalization:** Grounded company web research writing `{{recent_achievement}}` and `{{company_specialization}}` interpolation variables.
3. **Town Crier Brand & Goal-Aware 3-Sample Content & Hero Image Studio:** Synthesize 3 tonal variants from Gong context, `KnowledgeBase`, `Artifact`s, and favorited historical broadcasts -> OpenRouter self-critique -> lock/regenerate workflow + AI hero image uploaded to `BlobService` as an `Artifact`.
4. **Interactive First-3-Minutes Onboarding Checklist Drawer:** Persona-tailored progress tracker inside `AppShell`.

### C. Stage 4 — Scale Infrastructure & Ecosystem Multipliers
1. **Peer-to-Peer Warmup Exchange Pool (`WarmupPool`):** Opt-in cross-tenant real mailbox reply threads + spam-folder rescue.
2. **Paid Town Crier Newsletters:** Dodo Payments subscription gating per `Gong` (`paid_only` tiers).
3. **Signal-Based Outbound Webhook Triggers:** Dynamic Clay/Stripe intent enrollment with `{{signal_context}}`.
4. **2026 Copy & 7am Recipient-Local Send Optimization:** `<50–80` word first-touch scoring in `ComplianceService` + automated recipient timezone inference.
5. **Seed-List Inbox Placement Diagnostics:** Automated Primary vs. Promotions vs. Spam reporting across Gmail, Outlook, and Yahoo seeds.
6. **Apple OAuth Activation, Native Cal.com/Calendly Sync & Audit Logs:** Provision Apple `.p8` OAuth, auto-pause sequences on booked calendar meetings, and add workspace audit logging.

# PLAN.md — Master Engineering & Product Delivery Roadmap

**Project:** MIDAS Autonomous Email Management System (`Golden Email Infrastructure`)  
**Current Version:** `v3.6.0-PROD` (Sprints 1–3 Complete, Sprint 4A Active · `@midas-aem/client@3.0.0`)  
**Primary Repo:** `github.com/Pyrex611/Midas` · **3 Mirrors (`github.com/Pyrexx-AI`):** `midas-mcp`, `midas-client`, `midas-python`  

---

## 1. COMPLETED SPRINTS (SPRINTS 1–3)

### Sprint 1 (A & B): Foundation Hardening, `Pyrexx-AI` 3-Repo Pipeline & UI Polish — **COMPLETE**
- Standardized `github.com/Pyrexx-AI` 3-repo sync (`midas-client`, `midas-python`, `midas-mcp`), unified `seoRenderer.service.ts`, fixed `tc_*` bounce/complaint suppression & circuit breaker math, collaborator `ownerId` attribution, Next.js `GET`/`POST` proxy, `/g/` origin exemption, MIME SSRF guard, atomic `Subscription` upsert, UTC quotas + retries, Python SDK parity, and UI fixes.

### Sprint 2: Multi-Agent OAuth 2.1, GitHub Auth, Homepage AI Hero & Gemini Voice — **COMPLETE**
- Native MIDAS OAuth 2.1 + CIMD + DCR Authorization Server (`McpOAuthClient`, `McpOAuthAuthorizationCode`, `McpOAuthGrant`), `/dashboard/oauth/consent`, Connected AI Agents manager, and dual-mode `/mcp` (`2026-07-28` & `2025-06-18`) supporting **Claude, ChatGPT, Gemini, Cursor & Codex** with zero Google Console dependency.
- GitHub Social Login (`Continue with GitHub`) + blurred tag-free Google/Apple buttons on Auth UI.
- Centered Homepage AI Agent Command Bar with **Gemini Voice ("Swipe Left to Review Input")**, **GitHub Auto-Integration** spotlight, AI Connector launchers, **8-Tile Operations KPI Grid**, `UploadArea` relocated to `Leads.tsx`, and 90-Second First-Win Checklist onboarding.

### Sprint 3 (A & B): Skills Engine, Centralized Ultra-Personalization, Personal Newsletters, Signal API, `ECR %` & MCP v2 (`3.0.0`) — **COMPLETE**
- **Centralized `ContextResolverService` & Adaptive `PersonalisationService`:** Unifies CSV, Enrichment, Town Crier, Behavioral Events & 3rd-party signals (`Clay`, `Stripe`, `GitHub`, `PostHog`, `n8n` via `POST /api/signals/ingest`) with `{{#if ...}}` conditionals and per-lead richness routing (`RICH` -> `ULTRA`, `STANDARD`, `MINIMAL`).
- **Server-Side Skills Engine (`skills.service.ts`):** Adaptive multi-tier Outbound Portfolio generator (`3 ULTRA + 1 STANDARD + 1 MINIMAL` when rich signals exist), Personal Newsletter 3-variant Anti-Slop Studio (Anti-Slop enabled by default), Voice Persona extraction, `<85`-word compliance warnings, and cost-optimized Gemini/OpenRouter AI routing.
- **Personal Newsletters/Essays & Embed Analytics:** `WEB_ONLY` vs `EMAIL_AND_WEB`, friendly slugs (`/g/:handle/:gongSlug/issues/:slug` + `/blog/...` 301 canonicals), cover images, scheduled sends, and zero-PII `GongMetricDaily` `ECR %` beacon in `widget.js`.
- **Full 30-Tool MCP v2 + `TownCrierTriggersTab` + Sales/ISP Analytics:** Confirmation-gated live email publishing (`confirmSend: true`), Triggers & Events UI tab, Positive Reply / Step Attribution / Target ISP Health Matrix, and `@midas-aem/client@3.0.0`.

---

## 2. ACTIVE HIGHER-PRIORITY DEVELOPMENT SPRINTS (SPRINTS 4–5)

### SPRINT 4 (4A Backend Active / 4B UI Next): GitHub PR Auto-Integration, Refugee Migrators, Creator Affiliate Ledger & Deliverability Multipliers
1. **Zero-Sandbox GitHub App & PAT 1-Click PR Integration (`CHIEF` & `SYNDICATE` Exclusive):**
   - `GitHubConnection` model + `githubApp.service.ts` supporting both GitHub App Installations and encrypted PAT fallback, framework detection, `blog_with_newsletter` preset (for auto-integrating `/blog` + Shadow-DOM signup onto `midas.pyrexxai.com`), and Git Database API PR opening.
2. **1-Click Competitor Refugee Migrators & Registrar DNS Guides:**
   - Dedicated CSV + read-only API mappers (`refugeeMigrator.service.ts`) for **Mailchimp**, **Beehiiv**, **Kit**, and **Instantly** preserving tags and mandatory `unsubscribed`/`bounced` suppression flags, plus Cloudflare/Namecheap/GoDaddy DNS setup guides.
3. **Creator Partner & Affiliate Program (`CREATOR_PARTNER` 30% Recurring Default):**
   - `ReferralProfile`, `ReferralConversion`, and `PartnerPayoutLedger` wired directly into `dodo.service.ts` webhooks (14-day refund clearing + refund reversal + optional viral Scout `+500` sends).
4. **SMTP + IMAP Reply Sync, Double Opt-In (`DOI`), Paid Newsletters & Webhook Replay:**
   - Pure-JS `imapflow` IMAP polling cron (`/api/cron/imap`), provider-safe SMTP presets (Microsoft `8/day`, Google `20/day`), Gong `doubleOptInEnabled` + Dodo `isPaidOnly` checkouts, and `lead.bounced`/`lead.unsubscribed`/`gong.unsubscribed` + 1-click Webhook Delivery Replay.

### SPRINT 5: Immediate Launch Lead Sourcing, Social Distribution, Zero-Signup Free Tools & External Agent Skills
1. **Fast-Launch B2B Prospect & Signal Sourcing Pipelines (`sourcing.service.ts`):**
   - **Embed Detection:** Fingerprint Mailchimp/Beehiiv/Kit embed sites (`Serper` + `safePublicFetch`) into `Lead.signalData`.
   - **GitHub Tech-Stack Triggers:** Query GitHub API for `Next.js + Resend/Nodemailer` repos missing newsletter capture.
   - **Hiring & Agency Pipelines:** Greenhouse/Lever/Ashby public boards (`GTM Engineer`, `SDR`) + agency finder feeding Syndicate campaigns.
2. **Multi-Channel Social Teaser Repurposing & GTM Blueprints:**
   - 1-click LinkedIn/X post synthesis from Town Crier broadcasts + official **`n8n-nodes-midas`** & **Clay HTTP Action** templates.
3. **Zero-Signup Free Tools Hub (`midas-web`):**
   - Ship 2026 Bulk-Sender DNS Inspector, Cold Email & Anti-Slop Grader, Shadow-DOM Modal Builder, and Bill-Shock Savings Calculator + Meta Pixel warm retargeting.
4. **External Open-Source Agent Skills (`Pyrexx-AI/midas-agent-skills` — Final Distribution Phase):**
   - Publish `agentskills.io` `SKILL.md` skills (`midas-outbound-pro`, `midas-newsletter-writer`, `midas-gtm-events`) for Claude Code, Codex, Cursor, Copilot, Gemini CLI, and Windsurf.

---

## 3. PRESERVED INITIAL HANDOVER CONTINUATION PLAN (STAGE 6 — QUEUED AFTER SPRINT 5)
*Preserved verbatim from original repository handover roadmap so all planned infrastructure & UX multipliers are executed cleanly after Sprints 4–5:*

1. **Perplexity `perplexity/sonar` Web-Grounded Lead Enrichment (`enrichment.service.ts`):**
   - Route live company research through Vercel AI Gateway using **`perplexity/sonar`** (`low` search context—avoiding expensive `sonar-deep-research` loops), persisting live citations, recent company achievements, and hiring hooks into `Lead.enrichedData` (`{{recent_achievement}}`, `{{company_specialization}}`).
2. **AI Hero Image Generation inside Town Crier 3-Draft Studio:**
   - Generate tailored hero image prompt $\rightarrow$ synthesize image (`gpt-image-1` / `imagen-3`) $\rightarrow$ upload permanently via `BlobService` $\rightarrow$ auto-register as `Artifact` (`type: 'IMAGE'`) embedded inside `EmailTemplateService` (`card` / `editorial`).
3. **Peer-to-Peer Warmup Exchange Pool (`WarmupPool`):**
   - Opt-in cross-tenant real mailbox reply threads + automated spam-folder rescue loop + scheduled warmup cron.
4. **Seed-List Inbox Placement Tester:**
   - Automated Primary vs. Promotions vs. Spam diagnostic reporting across seeded Gmail, Outlook, and Yahoo accounts.
5. **Google Workspace & Microsoft 365 Direct OAuth Mailboxes + Apple OAuth Activation:**
   - Provision Google Cloud Console OAuth (`Gmail API`), Microsoft Entra OAuth (`Graph API`), and Apple Developer Services ID + `.p8` 6-month JWT rotation in Supabase, and unblur the Google & Apple buttons in `AuthExperience.tsx`.
6. **Global Cross-Campaign Lead Suppression, A/B Auto-Winner, Calendar Sync & Audit Logs:**
   - Auto-suppress leads across *all* workspace campaigns on any unsubscribe/bounce/complaint + bulk DNC CSV sync.
   - Campaign A/B Variant Winner Auto-Promotion (shift `70%+` of remaining queue volume toward the highest human-reply/open `Draft` after `50+` sends).
   - Native **Cal.com / Calendly** booking sync (auto-pause outreach sequences when a prospect books a meeting) + workspace security audit log table.