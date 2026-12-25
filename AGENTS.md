# AGENTS.md — Master Architecture Blueprint & Engineering Protocol

This document establishes the non-negotiable operational directives, architectural invariants, past incident postmortems, and module ownership maps for human engineers and AI agents contributing to the **MIDAS Autonomous Email Management System** (`v3.4.0-PROD`).

---

## 1. MANDATORY CODE GENERATION & WORKFLOW LAWS

### Law 1: Deterministic Delivery Format (Full Files + Transactional Node Patcher)
- **New / Heavily Rewritten Files:** Delivered **in full from line 1 to EOF** with zero `// ... rest unchanged` placeholders.
- **Surgical Edits on Existing Large Files:** May be delivered via a transactional Node.js `apply-*.mjs` exact-match script alongside full files (never fragile raw `.patch` unified diffs).

### Law 2: Strict Client (`src/`) vs. Server (`server/`) Boundary Isolation
- **`server/` (Node.js Runtime):** Compiled under `tsconfig.server.json`. Must never import React, JSX, or DOM packages.
- **`src/` (Browser Vite SPA):** Compiled under `tsconfig.client.json` (`"types": ["vite/client"]`).
  - **CRITICAL:** Never import `prisma`, `pg`, `fs`, `crypto`, `server/`, and **never reference `NodeJS` types (`NodeJS.Timeout`) or the global `process` identifier** in `src/`. Use `ReturnType<typeof setTimeout>` / `ReturnType<typeof setInterval>` and `import.meta.env` (or `globalThis` safe accessors if isomorphic).
- **`packages/client` (Published SDK):** Root entry (`src/index.ts`) must remain browser-safe (lazy-load Node `crypto` strictly at runtime when verifying webhooks on Node); Next.js proxy handler lives in dedicated `./next` subpath (`src/next.ts`).

### Law 3: Non-Destructive Evolutionary Migrations
- **Zero Feature Drops:** When consolidating UI modals into `Sheet` drawers or splitting controllers, verify every prior editable field remains accessible (e.g., `campaign.context`, `reference`, and `senderName` salvaged from legacy modals into `EditStrategyModal.tsx` & `CampaignSettingsTab.tsx`).

### Law 4: Strict TypeScript Set/Map Parameterization
- Whenever constructing `Set` or `Map` instances from untyped `req.body` or `any[]` rows, explicitly parameterize generics (`new Set<string>(...)`, `const uniqueEmails: string[] = ...`) so TypeScript 5.3 never infers `unknown[]`.

### Law 5: Windows CMD (`cmd.exe`) CLI Compatibility
- Deliver operator shell commands formatted for **Windows CMD** (`\` path separators, `del /f /q`, `^` line continuations) unless Unix bash is explicitly requested.

---

## 2. NON-NEGOTIABLE ARCHITECTURAL INVARIANTS

1. **Zero Bulk Loops on Outbound Sends:** Every campaign, newsletter, or cart recovery send must insert queue/session items (`PendingEmail`, `NewsletterQueueItem`, or `CaptureSession`) and drain through bounded sweeper ticks (`SEND_SWEEP_BATCH_SIZE = 5`, `SENDER_COOLDOWN_SECONDS = 20`) locked via `CronLock` (`withCronLock`) and interactive `prisma.$transaction` `FOR UPDATE SKIP LOCKED`.
2. **Delimiter Separation & Raw Queue Templates:** Variable interpolation (`{{name}}`, `{{artifact:slug}}`) executes **FIRST**; pipe-delimited Spintax (`{Option A|Option B}`) executes **SECOND** (never stripping braces without `|`). `PendingEmail` rows (`createCampaign`, `queueReconciliationService`, `followUpService`, `repersonalizeCampaignQueue`) MUST store **raw templates** so `emailQueueService` resolves artifacts, dynamic spintax, and unsubscribe links cleanly at dispatch time.
3. **Public CORS Isolation:** External drop-in widget & tracking routes (`/api/public/town-crier*`, `/api/track*`, `/api/unsubscribe*`) must execute `publicWildcardCors` (`origin: '*'`) in `server/app.ts` **ahead** of rate limiters and restrictive dashboard CORS so third-party `OPTIONS` preflights and `429`/`413` responses never fail CORS.
4. **Publishable (`midas_pk_`) vs Secret (`midas_live_`) Key Isolation:** `midas_pk_` keys are strictly write-only, Gong-pinned tokens valid ONLY on single-contact `/api/public/town-crier/subscribe`, `/capture-partial`, and zero-PII `/gongs/:key/count`. `requireApiKey` and `requireAuthOrApiKey` must always reject `midas_pk_` keys, and `midas_pk_` must never allow bulk `subscribers[]` arrays or `campaignId` cold enrollment.
5. **Auth/OTP Delivery Guard:** Supabase Send Email Hook & `/api/auth/send-challenge` dispatches (`authEmailHook.service.ts`) MUST set `disableTracking: true` so corporate scanners cannot pre-consume 6–8 digit OTPs or confirmation links.
6. **`isAdmin` Zero-Lockout & PlanGuard Bypass:** `requireAdmin.middleware.ts` checks `User.isAdmin` fresh against PostgreSQL, unlocks `/admin` in Bootstrap Mode when `adminCount === 0`, blocks revoking the final admin, and `PlanGuardService` bypasses all caps for `isAdmin` accounts.
7. **OOO Freeze Without Cadence Termination:** `SequenceAgentService` marks `OUT_OF_OFFICE` replies as `status: 'FOLLOW_UP', outreachStatus: 'OOO_FROZEN'` with `LeadActivityEvent` `frozenUntil`. `FollowUpService` treats incoming OOO records (`intent === 'OUT_OF_OFFICE'`) as non-terminal and resumes sequential steps once `now >= frozenUntil`.
8. **Prisma Migration Safety (`vercel-build`):** Production builds run `prisma generate && node scripts/baseline-migrations.js --auto && prisma migrate deploy && tsc -p tsconfig.server.json && vite build` (never `prisma db push --accept-data-loss`). New schema additions must include idempotent SQL migration folders under `prisma/migrations/`.

---

## 3. MODULE OWNERSHIP & INTERCONNECTION MAP

| Subsystem | Authoritative Backend Modules | Authoritative Frontend / SDK Modules |
| :--- | :--- | :--- |
| **Auth, OTP Hook & Admin RBAC** | `auth.middleware.ts`, `requireAdmin.middleware.ts`, `dualAuth.middleware.ts`, `authEmailHook.service.ts`, `operatorAuth.ts`, `admin.controller.ts` | `AuthContext.tsx`, `supabaseAuth.ts`, `AuthExperience.tsx`, `Login.tsx`, `SignUp.tsx`, `AdminDashboard.tsx` |
| **Billing & Quotas (Dodo)** | `services/billing/plans.ts`, `dodo.service.ts`, `planGuard.service.ts`, `routes/billing.routes.ts` | `PlanSelectorModal.tsx`, `PersonaOnboardingModal.tsx`, `BillingSettings.tsx`, `AppShell.tsx` |
| **Cold Campaigns & Queues** | `controllers/campaign/*`, `emailQueue.service.ts`, `followUp.service.ts`, `queueReconciliation.service.ts`, `sequenceAgent.service.ts` | `Campaigns.tsx`, `CampaignDetail.tsx`, `CampaignHeader.tsx`, `SequenceCanvas.tsx`, `EditStrategyModal.tsx`, `DeliverabilityGrader.tsx`, `SpintaxSimulator.tsx` |
| **Leads & Ingestion** | `lead.controller.ts`, `leadQueue.service.ts`, `enrichment.service.ts`, `services/verification/*` | `Home.tsx`, `Leads.tsx`, `UploadArea.tsx`, `LeadDrawer.tsx` |
| **Town Crier, Cart Recovery & Embeds** | `townCrier.controller.ts`, `routes/public/townCrier.public.routes.ts` (`widget.js`), `newsletterQueue.service.ts`, `captureRecovery.service.ts` | `TownCrier.tsx`, `TownCrierComposerDrawer.tsx`, `TownCrierGongDrawer.tsx`, `TownCrierEmbedDrawer.tsx`, `GongQuickstartModal.tsx`, `TokenTextarea.tsx`, `packages/client` |
| **Domains, Multi-ESP & Telemetry** | `domain.service.ts`, `sender.service.ts`, `dns.service.ts`, `services/esp/*`, `sandbox.service.ts`, `snapshot.service.ts`, `track.controller.ts`, `webhooks.service.ts` | `Domains.tsx`, `DomainCard.tsx`, `ConnectDomainDrawer.tsx`, `BimiAvatarDrawer.tsx`, `SandboxCard.tsx`, `Inbox.tsx` |
| **AI Studio, KB, Artifacts & Webhooks** | `ai.service.ts`, `promptManager.service.ts`, `knowledgeBase.service.ts`, `artifact.service.ts`, `webhookDispatch.service.ts`, `notification.service.ts` | `UserSettings.tsx`, `KnowledgeBasePanel.tsx`, `ArtifactsPanel.tsx`, `ApiKeySettings.tsx`, `WebhookSettings.tsx`, `DeveloperDocs.tsx` |
| **Discovery, SEO & Remote MCP** | `seoRenderer.service.ts`, `routes/seo.routes.ts`, `mcp.service.ts`, `routes/mcp.routes.ts` | `index.html`, `vercel.json`, `packages/client/src/cli.ts` |

---

## 4. HISTORICAL INCIDENTS, BUGS & TRAPS (DO NOT REINTRODUCE)

1. **Prisma `P3005` on DB-Push Databases:** Historical migrations 1–8 referenced `"User"` instead of `"users"`. Solved via idempotent `20261117000000_enterprise_schema_sync` + `scripts/baseline-migrations.js --auto`.
2. **Stale Neon `DATABASE_URL_POOLED` Hijack:** `server/lib/prisma.ts` prefers Supabase URLs over leftover Neon env vars and strips `supa` query params.
3. **GitHub Actions `npm ci` Failure (`package-lock.json` was gitignored):** `package-lock.json` is now tracked and CI uses `npm ci --no-audit --no-fund` with `cache: 'npm'`. Keep the lockfile committed and in sync (`npm install --package-lock-only` after dependency edits); never re-add it to `.gitignore`.
4. **React `<MidasModal />` Double-Open:** `<MidasModal />` must NOT attach `data-town-crier-modal` when React `onClick` handles `open()`, or `widget.js`'s document listener opens a second modal overlay.
5. **Top-Level Node `crypto` in `@midas-aem/client`:** Breaks client bundlers if imported in browser code; lazy-load `crypto` dynamically only inside `verifyWebhookSignature`.
6. **Stale `campaign.lastDomainIndex` in 5-Send Sweep:** Track per-campaign rotation index and sender cooldown timestamps in-memory across the batch in `emailQueue.service.ts`.
7. **Un-Awaited `sequenceAgentService` on Serverless:** Always `await` `processInboundTransition` inside `processInboundEmail` before `waitUntil` finishes.
8. **Auth OTP Length & Method Drift:** `AuthExperience.tsx` must use `sendAuthChallenge` and accept `6–10` digit numeric OTPs.

### Registry, version and docs invariants

- **MCP registry is the single source:** edit `server/registry/mcp.json` (tools, protocol versions, server identity), then run `npm run docs:generate` to refresh `docs/REGISTRY.md` and `src/generated/registry.ts`. `npm run docs:check` gates drift in CI.
- **One version source:** bump the root `package.json` version and run `npm run version:sync`; `npm run version:check` gates drift across `server.json`, `packages/client`, and `packages/python`.
- **Never remove a supported MCP protocol version** without a deprecation window; clients cache the negotiated version and disconnect on mismatch. New versions are prepended (newest first); unknown requests clamp to newest or oldest.
- **Pre-merge gate:** `npm run verify` (typecheck, version check, docs check, CJS dependency guard, tests) plus `npm run build:server && npm run test:smoke` for server changes.

---

## 5. COMPLETE AGENT CONTRIBUTION LOG

| Date | Engineer / Agent | Milestone / Files Modified | Notes & Verification |
|---|---|---|---|
| 2026-10-29 | Staff Principal | Milestone 1 Hardening | Decoupled AI draft loops, interactive Prisma queue claims. |
| 2026-11-04 | Staff Principal | Phases A & B | Town Crier, BIMI/DMARC, Lineicons, Knowledge Base, Artifacts, Dodo Billing. |
| 2026-11-17 | Staff Principal | Stage 1 & 2 | Fixed widget CORS, KB grounding, OOO freeze, salvaged `EditCampaignModal`/`EditSenderModal`, purged 17 dead files, locked down `operatorAuth.ts`, switched `vercel-build` to `prisma migrate deploy`, removed `react-dropzone`. |
| 2026-11-18 | Staff Principal | Stage 3A | Auth UI v2, Supabase Send Email Hook OTPs, `isAdmin` bootstrap & PlanGuard bypass, Persona Onboarding -> Plan Selector Modal. |
| 2026-11-19 | Staff Principal | Auth UX & Supabase Consolidation | Progressive email-first Auth UX, 6–8 digit OTP fix, Supabase DB precedence guard, Mailgun key reuse for `AUTH_EMAIL_DOMAIN`, Stage 3B SSR/AEO/`llms.txt`/`openapi.json`/Remote MCP. |
| 2026-11-27 | Staff Principal | Sprint Phase 1 & Stage 3C | Fixed GH Actions `npm ci`, added consolidated schema migration, `midas_pk_` Gong Publishable Keys, `CaptureSession` Cart Recovery, `match-host` + 4-color Palette System, Typo Catcher, Geo/Device/UTM, Cross-Engine Collision Guard, Powered-by-MIDAS badge, Embeddable Reader Counter, 1-Click Send Preview, Inline `{{` Autocomplete, Stack Recipes, and `@midas-aem/client` v1.3.0 (`./next` Zero-CLI Proxy). |
| 2026-12-08 | Staff Principal | Sprint 1A & 1B | Standardized `Pyrexx-AI` 3-repo pipeline, consolidated `seoExtensions` into `seoRenderer.service.ts`, fixed `tc_*` bounce/complaint handling, collaborator `ownerId` attribution, Next.js `GET/POST` proxy, MIME SSRF guard, atomic `Subscription` upsert, UTC quotas + retries, Python SDK parity, UI fixes (`Home`, `TownCrier`, `UploadArea`, `Inbox`, `Domains`, `CampaignDetail`, `AuthExperience`), and `sprint1Hardening.test.ts`. |
| 2026-12-08 | Staff Principal | Sprint 2 | Resolved `seo.routes.ts` missing module build error; launched MIDAS OAuth 2.1 + CIMD + DCR (`/mcp` `2026-07-28` + `2025-06-18`, `/oauth/consent`); added GitHub Login + blurred Google/Apple; built Homepage Hero AI Command Bar + Gemini Voice (`Swipe Left to Review`) + GitHub Auto-Integration spotlight; moved `UploadArea` to `Leads.tsx`; added 8-tile telemetry + First-Win checklist; bumped `@midas-aem/client@2.9.0`. |
| 2026-12-09 | Staff Principal | Sprint 3A & 3B | Delivered full `seoRenderer.service.ts`, `ContextResolverService`, adaptive `{{#if}}` personalisation, `SkillsService` (adaptive 3+1+1 draft portfolio, Anti-Slop default ON, Voice Persona, Personal Newsletter variants), `POST /api/signals/ingest`, `GongMetricDaily` `ECR %` beacon, 30-tool MCP v2 with `confirmSend` safety gates, `TownCrierTriggersTab`, `CampaignOverviewTab` step/ISP metrics, and `@midas-aem/client@3.0.0`. |
| 2026-12-09 | Staff Principal | Sprint 4A & 4B | Fixed `mcp.service.ts` `getInfraOrigin` import, `github.routes.ts` placement, `sync-pyrexxai-repos.yml` job-level `secrets` expression, CI `DATABASE_URL` & `sprint1Hardening` mocks; launched GitHub App/PAT PR auto-integration (`CHIEF`/`SYNDICATE`), Mailchimp/Beehiiv/Kit/Instantly Refugee Migrators, 30% Creator Partner Affiliate Ledger, `imapflow` IMAP reply sync, DOI, Paid Gongs, DNS registrar guides, and Webhook Replay. |
| 2026-12-25 | Qoder (branch `qoder`) | Sprint 1: send idempotency, fail-closed CronLock, hermetic Vitest, repo hygiene | `PendingEmail`/`OutboundEmail` `idempotency_key` migration; `PENDING → PROCESSING → DISPATCHING` send state machine; stable idempotency keys forwarded to Resend/Mailgun/SMTP; atomic post-send bookkeeping; `CronLock` single-statement claim; removed tracked artifacts. Verified: `npm run verify` (27 files / 117 tests), build + smoke. |
| 2026-12-25 | Qoder (branch `qoder`) | Sprint 2: Phase 0 foundations | Single-source MCP registry + `docs:generate`/`docs:check`; `version:sync`/`version:check`; strict TS on server & client; request context + `X-Request-Id`; keyring encryption (`v1:` envelope, `ENCRYPTION_KEYS`); fail-closed auth/OAuth rate limiters + `x-real-ip`; production-only localhost CORS; CSV recipient import moved to `POST /api/town-crier/recipients/import` (dual auth, `town_crier:write`). Verified: `npm run verify` (30 files / 130 tests), `build:server` + `test:smoke`. |
| 2026-12-25 | Qoder (branch `qoder`) | Sprint 3: veteran's touch UI/UX + docs/AEO sync | Calm neutral hairline borders (829 replacements, gold reserved for brand/focus/emphasis), accessible royal focus ring, reduced-motion support, `src/components/ui` primitives; DeveloperDocs renders generated registry (33 tools, protocol versions, version); `/docs.md`, `/llms.txt`, `/llms-full.txt`, `/openapi.json` derive from registry; `tests/publicDocs.test.ts`. Screenshots verified for `/docs` and `/login`. |
| 2026-12-25 | Qoder (branch `qoder`) | Sprint 4: uptime MCP contract + docs sync | Uptime workflow verifies MCP `initialize` for oldest/newest protocol versions and `tools/list` equality with `server/registry/mcp.json`; `PLANS.md` Phase 0 status snapshot; this contribution log. |
| 2026-12-25 | Qoder (branch `qoder`) | Sprint 5: Artifacts v1 + AI image generation + contract review | Artifact limits 1/10/50 per entity and 10/50/100 MB; `ArtifactEvent` click log; HMAC `/r/:token` smart links with per-recipient lead/recipient tracking and branded 410; magic-byte upload inspection, JPEG/PNG metadata strip, 5MB attachment rules; `POST /api/images/generate` + `midas_generate_image` (34 tools) with context-aware prompt builder, Gemini/OpenAI providers, 5-credit charge, and article-draft integration; `docs/mockups/*` static mockups; `docs/BLOG_TARGET_CONTRACT.md` RepGet audit + v1.1 contract. Verified: `npm run verify` (32 files / 149 tests), `build:server` + `test:smoke`, `vite build`. |
| 2026-12-25 | Qoder (branch `qoder`) | Sprint 6: automated mailing setup (DNS + ESP + tracking hostname) | `POST /api/domains/:id/dns/provision` + `POST /api/domains/:id/verify`; idempotent Cloudflare/Vercel DNS adapters (SPF single-record merge, DMARC create-only-if-missing, DKIM/MX/CNAME upserts); Resend/Mailgun ESP domain creation + verification (`esp_domain_id`, `dns_provider`, `dns_provisioned_at`, `dns_last_checked_at` migration); tracking CNAME automation with Cloudflare SaaS/Vercel edge attach + TLS probe; `connectEspDomain` no longer fakes `active`/send-test; `tests/domainProvisioning.test.ts` (16 tests). UI/mockups intentionally untouched pending joint review. |
| 2026-12-25 | Qoder (branch `qoder`) | Fix: auth 503 when shared rate limiter is unconfigured | Fail-closed auth/OAuth rate limiters now return 503 only when Upstash/KV credentials are configured but unreachable; unconfigured deployments degrade to per-instance memory buckets instead of locking out sign-in (production `vercel` returned 503 on `POST /api/auth/send-challenge`). Added `KV_REST_API_URL`/`KV_REST_API_TOKEN` aliases and regression tests. Verified: `npm run verify` (33 files / 167 tests), `build:server` + `test:smoke`. |
| 2026-12-25 | Qoder (branch `vercel`) | Phase 0 hardening: MCP contract, OAuth refresh, DNS ownership, release gates | Central MCP `WWW-Authenticate` challenge helper (`invalid_token`/`insufficient_scope`, per-mount `resource_metadata`), 503 + `Retry-After` for auth infra failures (including missing `CRON_SECRET`), OAuth audience binding, 30-day refresh expiry + atomic rotation/replay revocation (migration `20261228000000_oauth_refresh_hardening`), server-side pending consent + least-privilege default scopes (migration `20261230000000_oauth_pending_consent`), registration rate limit, atomic newsletter dispatch guard (migration `20261229000000_newsletter_dispatch_guard`), idempotent cart-recovery completion, reply cold-flag propagation, tenant ownership scoping, personalisation ordering, 4 MB artifact upload cap, image charge-on-success, atomic Upstash rate limiting, DNS ownership TXT proof + protected custom-record/tracking-hostname validation, explicit production `ARTIFACT_LINK_SECRET` with rotation, PR template + changelog CI guard + `labels.ts`. Tests: `mcpContract`, `oauthRefreshReplay`, `oauthRegistrationLimit`, `oauthConsentScopes`, `oauthStrictScopes`, `cronAuth`, `labels`, `newsletterDoubleSend`, `cartRecovery`, `ownership`, `replyColdFlag`, `domainProvisioning`, `artifacts`, `sendIdempotency`, `safePersonalisation`, `rateLimitFailClosed`. Verified: `npm run verify` (43 files / 232 tests), `prisma validate` + `generate`, `build:server` + `test:smoke`, `vite build`, `changelog:check`. UI/mockups still untouched pending joint review. |
| 2026-12-25 | Qoder (branch `vercel`) | Sync workflow hardening, Google OAuth runtime toggle, grouped sidebar | Sync workflow: `persist-credentials: false` on checkout, push-permission preflight for all three Pyrexx-AI mirrors, auth-header pushes via `http.https://github.com/.extraheader`. Google OAuth: `GOOGLE_OAUTH_ENABLED=auto|true|false` resolved from Supabase `/auth/v1/settings` with 60s cache, `/api/config` `auth.googleOAuthEnabled`, login button enabled at runtime, consent redirect preserved for Google. Sidebar: `Workspace`/`Infrastructure` groups in the existing light theme (ADR-13, mockup dark sidebar rejected). Tests: `authProviders`, `configRoute`, `syncWorkflow`. |
