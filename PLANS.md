# MIDAS Development Plan (PLANS.md)

Last updated: 26 December 2026. This file supersedes the sequencing in `PLAN.md`. `PLAN.md` stays as the product history. Phase 0, Phase 1.5 (integration workflow and settings IA), Phase 1 (first-hour activation, A1–A7), and Phase 2 (Artifacts v1, R1–R6) are complete; the former one-week green-monitor coding pause is superseded so delivery proceeds continuously.

**How to use this file.** Work top to bottom, starting with the next open task. Every task has an ID, the files it touches (**new** means the file does not exist yet), tests, and an acceptance check. Update the status column in the same pull request that does the work.

Status: `OPEN` not started, `WIP` in progress, `DONE` merged and verified. Priority: `P0` next, `P1` soon, `P2` later. Effort: `S` under 3 days, `M` about a week, `L` two weeks or more.

---

## 0. Status snapshot (2026-12-26, branch `vercel`)

| Item | Status | Notes |
|---|---|---|
| F1 Registry + generator | `DONE` | `server/registry/mcp.json` + `index.ts`; `docs:generate`/`docs:check`; `docs/REGISTRY.md` and `src/generated/registry.ts`; route manifest `server/registry/routes.json` (283 routes) with generator and missing-route test; MCP routes, `.well-known/mcp.json`, OpenAPI, `/docs.md`, `/llms.txt`, `/llms-full.txt`, and DeveloperDocs read from it. |
| F2 MCP contract hardening | `DONE` | Protocol list adds `2024-11-05`; negotiation clamps newer→newest and older→oldest; `/mcp` requires OAuth/Bearer on `initialize`; every 401/403 carries the mount-specific `WWW-Authenticate` challenge for invalid_token/insufficient_scope; auth infrastructure failures return 503 + Retry-After; tool scope pre-checks return 403 insufficient_scope. Fixtures: `tests/fixtures/mcp/` + `tests/mcpContract.test.ts`. |
| F3 Single version source | `DONE` | Root `package.json` `3.4.0`; `version:sync`/`version:check` over `server.json`, `packages/client`, `packages/python`. |
| F4 Docs/UI drift guards | `DONE` | PR template, `scripts/check-changelog.js` + CI job, `src/lib/labels.ts` + `tests/labels.test.ts`, `scripts/scan-ui-jargon.mjs`, `docs/ui-inventory.md`, and 67 legacy-jargon replacements across existing screens; generated docs and UI copy drift are gated. |
| F5 CI completion | `DONE` | CI jobs for Postgres-backed integration tests (campaign tenancy, inbound webhooks, approvals, concurrent queue claiming) and Playwright browser tests (sign in, home chat, campaigns, domains, inbox). Browser suite passes locally 5/5; DB-backed tests run in the CI Postgres service. |
| F6 Cold-send gate | `DONE` | Campaign and queue launch paths enforce the cold-send pre-flight: cold campaigns require an SMTP/connected mailbox sender, a postal address, and an opt-out, refusing Resend/Mailgun with an actionable message. |
| F7 `midas-web` claim cleanup | `DONE` | Pushed to `midas-web` `main` at `664893b`: removed unsupported `99.4%`, guarantee, and time-bound claims across pages, metadata, OG images, FAQ and components; replaced home/ROI-calculator copy with documented queue thresholds; rewrote `public/llms.txt` for v3.4.0 (34 tools, all supported protocol versions, `Pyrexx-AI` links); deleted the tracked Repomix dump and ignored it; added OAuth/OIDC discovery rewrites and canonical `https://midas.pyrexxai.com` backend fallback in `next.config.js` and sitemap. |
| F8 Uptime MCP check | `DONE` | `frequent-scheduler.yml` verifies `initialize` on oldest/newest protocol versions and `tools/list` count/names against `server/registry/mcp.json`. |
| F9–F12 | `DONE` | F9: unified error envelope, GitHub plan generation as a background job, create-action idempotency guards. F10: OAuth refresh expiry/replay, registration limiter, audience binding, server-side pending consent, least-privilege scopes, redirect-host display; dependency upgrades/overrides leave `npm audit --omit=dev` at 0 critical / 1 high (`xlsx`, no fixed npm release) / 0 moderate. F11: `scripts/check-migrations.mjs` snapshot replay, idempotency replay, and empty-database rebuild wired into CI. F12: `midas_list_suppression` split; 35 MCP tools (15 read-only, 20 write/destructive) with split tests. Also landed newsletter dispatch guard, cart-recovery consent/idempotency, reply cold-flag, tenant ownership, personalisation order, 4 MB upload cap, and image charge-on-success fixes. CI now uses Node 22 because Vite 8, Vitest 5, and `@vercel/blob` 3 require it. |
| I1–I6 Phase 1.5 workflow & settings IA | `DONE` | Scout limited to newsletter signup; Chief/Syndicate unlock blog + custom. Bounded repo reading (≤10 files, 20 KB/file, 60 KB total), existing MIDAS detection, authorized updates with signed 30-minute plan tokens and stale-SHA 409s, required tests when a runner exists, validation panel, isolated preview, and grouped account/settings navigation. Verified: `npm run verify` (55 files / 295 tests passed, 4 DB tests skipped), `build`, `test:smoke`, `test:e2e` (7/7). |
| A1–A7 Phase 1 first-hour activation | `DONE` | Live first-email checklist; Gmail App Password / SMTP+IMAP mailbox wizard with encrypted storage and test send; per-record DNS Doctor with copy/fix text; paste/upload lead intake preview and import summary; agent chat loop grounded in tool results (≤3 steps) with create-campaign outcomes and next steps; `ProductEvent` tracking and admin activation funnel. Verified: `npm run verify` (60 files / 324 tests passed, 4 DB tests skipped), `build`, `test:smoke`, `migrations:check -- --static-only` (30 folders), `scan-ui-jargon` (0 hits), `test:e2e` (12/12). |
| R1–R6 Phase 2 Artifacts v1 | `DONE` | Artifact limits 1/10/50 per entity and 10/50/100 MB by plan with usage meter; signed direct-to-storage upload and finalize with staging cleanup; magic-byte type checks, filename cleaning, JPEG/PNG metadata strip and fail-closed external scanning (only CLEAN sendable); link-only cold campaigns, ≤5 MB MIME attachments for newsletters/broadcasts, video link-only; `/r/<token>` reader/click/download pages with VIEW/CLICK/DOWNLOAD events mirrored to lead activity and friendly 410 pages; Insert artifact picker in drafts and newsletter composer; registry/docs/MCP updated (35 tools, 296 routes). Verified: `npm run verify` (61 files / 343 tests passed, 4 DB tests skipped), `build`, `test:smoke`, `migrations:check -- --static-only` (30 folders), `scan-ui-jargon` (0 hits), `test:e2e` (14/14). |
| Phase 0 monitor pause | `SUPERSEDED` | The one-week green-monitor coding restraint is replaced by continuous delivery with monitor checks live in production. |

## 1. Principles

1. **Stable foundation before new features.** Phase 0 is complete. Continue continuously through Phase 1.5, Phase 1 and Phase 2 without a fixed monitoring pause; monitor checks stay active in production.
2. **One source of truth.** Tools, routes, versions and labels are defined once. Documentation, discovery files and UI copy are generated or checked against that definition, never hand-copied.
3. **Additive changes only on public contracts.** Public contracts are the MCP tools, REST routes, the embed script, the SDKs and webhook events. Add fields and tools. Never rename or remove without a deprecation window.
4. **Tests before features.** A feature is not done without unit tests, a boot test, and a browser check of the changed screen.
5. **Users first-hour first.** Prefer work that shortens the time from signup to a first sent email.
6. **Evidence over claims.** Marketing numbers, statistics and quotes need a source record. Unproven claims are removed.
7. **Dogfood.** Build against our own sites (`midas-web`, `pyrexxai.com`) and our own outreach, then measure.

---

## 2. Architectural decisions

Each decision lists the reason, the choice, what to watch for, and when to revisit.

### ADR-01: One registry generates every document and discovery file

- **Problem.** Today `docs.md` is 1.5 KB, `llms-full.txt` names 3 of 33 tools, `openapi.json` lists 5 paths, the server reports version 3.0.0 while packages say 1.5.x, and `midas-web/public/llms.txt` names an old organisation.
- **Decision.** Create a registry (**new** `server/registry/`) containing: tool definitions (moved from `mcp.service.ts` into data), a route manifest (path, method, auth, scopes, request and response schemas, description), the version, and the plan limits. A generator (**new** `scripts/generate-docs.ts`) writes `docs.md`, `llms.txt`, `llms-full.txt`, `openapi.json`, `.well-known/mcp.json`, `server.json`, the tool table in `README.md`, and a data file read by `src/pages/DeveloperDocs.tsx`.
- **Rules.** Generated files carry a `GENERATED. DO NOT EDIT.` header. CI runs `npm run docs:check` and fails if regenerating changes any committed file or if counts disagree (tools in registry, tools returned by `tools/list`, tools in each document).
- **Watch out.** Route manifest entries must be required when a route is added; add a test that scans mounted routes and fails on any route missing from the manifest. Keep descriptions short and written for people and AI assistants.
- **Revisit** when the number of routes makes a hand-written manifest costly; then derive schemas from validation code.

### ADR-02: MCP compatibility policy

- **Problem (verified).** A revoked or expired token returns 401 with no `WWW-Authenticate` header, so clients cannot start sign-in again and show "cannot connect". A database error during sign-in returns 500. A client asking for an older or unknown protocol version is answered with `2026-07-28`.
- **Decision.**
  1. Every 401 on `/mcp` and `/api/mcp` sends `WWW-Authenticate: Bearer error="invalid_token", resource_metadata="<url>"` (use `error="insufficient_scope"` for 403 scope failures).
  2. Authentication infrastructure failures return 503 with `Retry-After`, never 500.
  3. Support `2024-11-05`, `2025-03-26`, `2025-06-18` and `2026-07-28`. Answer with the client's version if supported; if the client asks for a newer one than we know, answer with our newest; if older than our oldest, answer with our oldest.
  4. Tools are additive: never rename a tool, remove a field, or tighten a schema. Add a new tool for a breaking change and mark the old one deprecated in its description for at least 90 days.
  5. `serverInfo.version` comes from `package.json` (single source), identical in `.well-known/mcp.json` and the SDKs.
  6. Old addresses (`/api/mcp`) keep working until a published retirement date.
- **Tests.** Recorded handshake fixtures in **new** `tests/fixtures/mcp/` for each protocol version and each auth state (none, valid, revoked, expired, wrong audience). A test replays each fixture against the compiled server and checks status, headers and negotiated version.
- **Watch out.** Clients cache tool lists. Send `notifications/tools/list_changed` when the list changes. Do not make `tools/list` depend on slow database work.

### ADR-03: Artifacts are stored by us and reached through signed smart links

- **Decision.** Files go directly to storage with a short-lived signed upload address (browser to storage), then the server confirms. Requests through our functions are limited (about 4.5 MB on Vercel; confirm for your plan), so large uploads must not pass through the server. Each artifact has a public smart link `/r/<token>`. The token maps to the artifact and, when known, the recipient. It never contains an email address or name. The link records the event, then forwards to a reader page or a short-lived signed file address.
- **Data (additive migration).** Extend `Artifact` with `kind`, `storagePath`, `sizeBytes`, `contentType`, `mode` (`STATIC` default or `ADAPTIVE`), `templateBody`, `defaults`, `scanStatus`. New table `ArtifactEvent` (artifact, recipient or lead, type `VIEW`, `DOWNLOAD`, `CLICK`, hashed IP, user agent, time).
- **Limits (proposal, confirm).** Scout 1 artifact up to 10 MB; Chief 10 artifacts up to 50 MB each; Syndicate 50 artifacts up to 100 MB each. Enforce in `planGuard.service.ts` and show a usage meter.
- **Attachment policy.** Link by default. Never attach files to cold outreach. For people who subscribed, attaching is allowed up to 5 MB. Video is link-only.
- **File safety.** Allow PDF, Office files, images, video. Check the real type from the file bytes, not the name. Clean file names. Strip photo location data. Scan with an external scanning service and keep `scanStatus`; a file is not sendable until `CLEAN`.
- **Watch out.** Storage quota on your Supabase plan; deleting an artifact must delete the file and keep events; links in sent emails must keep working or show a clear "no longer available" page.

### ADR-04: Adaptive artifacts reuse the email context resolver

- **Decision.** A template (Markdown or HTML) is rendered per recipient with the same `contextResolverService` and `personalisationService` used for emails, so `{{name | "there"}}`, `{{company}}`, `{{niche}}` and `{{#if niche == "Dental"}}` behave identically. Output is a reader page first, and a PDF second made with a library that runs in serverless functions (avoid a full headless browser). Plain uploaded PDFs cannot be reliably edited; support Word templates and PDFs with form fields later.
- **Security.** Escape every value; reject script content in templates; token per recipient with expiry; rate limit; cache by hash of (artifact version + values); record what each person saw.
- **Watch out.** Missing values must fall back, never show a blank or a literal tag; large PDFs must render within the function limit (render in the background and cache).

### ADR-05: Newsletter sequences are data plus a due-list

- **Decision.** New tables `GongSequenceStep` (channel, order, delay in hours, subject, body, optional artifact, enabled) and `SequenceDelivery` (subscription, step, due time, sent time) with a unique key on (subscription, step). Enrolment creates deliveries when someone subscribes. The existing sweep claims due rows with `FOR UPDATE SKIP LOCKED`, sends, and marks them. Stop on unsubscribe or reply; respect quiet hours in the subscriber's time zone.
- **Watch out.** Editing delays must not resend; deleting a step skips its deliveries; very large lists must be processed in bounded batches; the welcome email stays step zero.

### ADR-06: Content is structured blocks, rendered per target

- **Decision.** The content engine stores articles as structured blocks (headings, paragraphs, lists, tables, quotes, images, callouts) with metadata (title, slug, excerpt, tags, sources). Renderers produce Markdown, safe HTML, or the target's format. Never store raw HTML from a model.
- **Watch out.** Allow only a fixed set of HTML tags in the HTML renderer; reject scripts, styles, frames, forms and event attributes.

### ADR-07: Images are sourced or generated, stored by us, and always have a record

- **Decision.** An `ImageProvider` interface with two kinds: search (stock libraries, free, credit line required) and generate (paid per image). Every image is downloaded to our storage, resized, given alt text, and stored with its source, licence and cost. Generated images use credits or the customer's own key. Gemini image generation needs a paid API tier; list prices are about $0.04 to $0.07 per image (check current pricing).
- **Watch out.** No real people, brands or logos in generated images; check licence terms and credit text for each library; never hotlink.

### ADR-08: Cold outreach policy is enforced in code

- **Decision.** A campaign that is cold outreach may only send from mailboxes connected by SMTP or from a connected mail provider account, never through Resend or Mailgun (both prohibit unsolicited outreach). Launch is refused unless the account has a postal address and every email has an opt-out. Inbox one-to-one messages require a confirmation tick and are blocked on Resend (done).
- **Watch out.** Show the reason in plain words and the fix; do not silently change the provider.

### ADR-09: Domain purchase and DNS are separate features

- **Decision.** Build the DNS Doctor and mailbox wizard first. Domain purchase comes later through the Vercel Domains Registrar API (search with price, buy, order status, renew, nameservers). Register in the customer's name. Use the provider APIs to fetch required records and write them through DNS record APIs; confirm the DNS endpoint when building.
- **Watch out.** Payment risk (we pay first), refund and transfer-out policy, abuse checks (lookalike domains), registrant contact accuracy, and a limit per account.

### ADR-10: UI copy and structure have one home

- **Decision.** All product names and user-facing terms live in **new** `src/lib/labels.ts` (for example "Newsletter channel" for Gong). A test fails if banned jargon appears in `src/` strings. A route inventory (**new** `docs/ui-inventory.md`, generated) lists every screen, its purpose and its test.
- **Watch out.** Icons must not depend on a network request; keep icon names in one file.

### ADR-11: Measure with our own data first

- **Decision.** A small `ProductEvent` table and one `track()` helper for: signup, campaign created, leads added, mailbox connected, first send, first reply, upgrade. An admin funnel page reads it. No new vendor until needed.

### ADR-12: Release gates and migrations

- **Decision.** One command `npm run verify` runs typecheck, unit tests, docs check, dependency guard, server build, boot test and front-end build. CI runs the same plus database integration tests and browser tests. Migrations are additive, idempotent and tested by running them twice. Risky features sit behind a flag.

### ADR-13: The current dashboard is the UI baseline

- **Decision.** The current dashboard design (light royal/thistle/gold palette, white sidebar, `#F3EBF6` canvas) is the source of truth for future UI work. Static mockups are reference material only; do not port their dark sidebar or alternate visual language. Small UX upgrades that fit the current theme are allowed; sidebar grouping (`Workspace` / `Infrastructure`) was adopted as such an upgrade.

---

## 3. Phase 0: Foundation lock (finish first)

**Goal.** Nothing public can drift, break silently, or go out of date. **Exit criteria** are at the end of this phase.

| ID | Task | Files | Tests and acceptance | Eff | Pri |
|---|---|---|---|---|---|
| F1 | Create the registry and generator (ADR-01). Move tool definitions to data; write the route manifest; generate all discovery and documentation files; render `DeveloperDocs` from generated data | **new** `server/registry/*`, **new** `scripts/generate-docs.ts`, `server/services/mcp.service.ts`, `server/routes/seo.routes.ts`, `server/services/seoRenderer.service.ts`, `src/pages/DeveloperDocs.tsx`, `package.json` | `docs:check` passes; counts agree everywhere; adding a tool without a description fails the build | M | P0 |
| F2 | MCP contract hardening (ADR-02) | `server/routes/mcp.routes.ts`, `server/middleware/dualAuth.middleware.ts`, **new** `tests/fixtures/mcp/*`, **new** `tests/mcpContract.test.ts` | Revoked token returns 401 with the header; database failure returns 503; every protocol version negotiates; old address still works | M | P0 |
| F3 | Single version source | `package.json`, `server.json`, `packages/*/package.json`, `pyproject.toml`, **new** `scripts/sync-version.js` | Test asserts one version everywhere | S | P0 |
| F4 | Docs and UI drift guards | **new** `.github/pull_request_template.md`, **new** `scripts/check-changelog.js`, **new** `CHANGELOG.md`, **new** `src/lib/labels.ts`, **new** `tests/labels.test.ts` | PR template asks: docs generated, screenshots, changelog; script fails if routes or tools changed without a changelog line; jargon test passes | S | P0 |
| F5 | CI completion: apply the workflow patch, add a database service and integration tests, add browser tests | `.github/workflows/ci.yml`, **new** `tests/integration/*`, **new** `e2e/*` | Integration: campaign create, send claiming, webhooks, tenancy, approvals. Browser: sign in, home chat, campaigns, domains, inbox | M | P0 |
| F6 | Cold-send gate and send pre-flight (ADR-08) | `server/services/emailQueue.service.ts`, `server/controllers/campaign/*`, `server/services/compliance.service.ts` | Launch refused on Resend or Mailgun for cold campaigns; message explains the fix | S | P0 |
| F7 | Unproven claims removed from `midas-web` (images, deliverability page, booking page) and `llms.txt` corrected | `midas-web` repo | Search finds no "99.4%" | S | P0 |
| F8 | Uptime monitor extended: also checks the MCP handshake and that the live tool count equals the documented count | `.github/workflows/frequent-scheduler.yml` | Monitor fails when they differ | S | P0 |
| F9 | One error shape everywhere; long actions run as background jobs; duplicate protection for create actions | controllers, `src/services/api.ts` | Same error body from every route; GitHub plan step uses a job | M | P1 |
| F10 | Security: OAuth refresh expiry and replay detection; registration rate limit; show redirect host on consent; dependency fixes | `server/services/oauth.service.ts`, `src/pages/OAuthConsent.tsx`, `package.json` | Replay test fails closed; no critical findings in audit | M | P1 |
| F11 | Migration safety: replay test from a saved snapshot; idempotency check | `scripts/*`, CI | Empty database rebuilds in CI | M | P1 |
| F12 | Read and write tool split | registry, `mcp.service.ts` | Review criteria checklist passes | S | P2 |

**Progress note (2026-12-25).** Phase 0 is complete on branch `vercel`: F1–F12 are implemented with tests, including the 283-route/35-tool registry generator, UI jargon scanner with 67 copy replacements, cold-send pre-flight gate, unified error envelope and background GitHub jobs, dependency upgrades/overrides (`npm audit --omit=dev`: 0 critical, 1 high `xlsx` with no fixed npm release, 0 moderate/low/info; CI moved to Node 22), migration snapshot/idempotency/empty-rebuild checks, read/write MCP tool split, Postgres integration tests, and Playwright browser tests. Locally verified: `npm run verify`, `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only`, `npm run changelog:check`, and `npm run test:e2e` (5/5). Database-backed migration replay and integration tests require PostgreSQL and are exercised by the `integration-database` CI job; they skip locally when no database is present. F7 is complete in `midas-web` at `664893b`.

**Exit criteria.** `npm run verify` and CI pass; regenerating docs changes nothing; a recorded old-client handshake succeeds; monitor checks are live and passing (the former one-week coding pause is superseded); no unproven number on the site.

**Watch out in Phase 0.** Do not change tool names or response shapes while moving them into the registry. Take a snapshot of today's `tools/list` first and assert it is a subset of the new output.

---

## Phase 1.5: Integration workflow and settings IA

**Goal.** Make GitHub integration plan-first, bounded, and safely reviewable; simplify the settings navigation. This workstream sits before Phase 1 A1–A7.

| ID | Task | Files | Acceptance | Status |
|---|---|---|---|---|
| I1 | Plan-gate integration presets: Scout gets `newsletter_modal` only; Chief and Syndicate get `newsletter_modal`, `blog_with_newsletter`, and `custom` | `server/services/billing/plans.ts`, `server/services/billing/planGuard.service.ts`, `server/controllers/github.controller.ts`, UI plan selectors | Scout blog/custom returns 403 with the upgrade message; Chief/Syndicate resolve; locked presets are disabled in the UI | `DONE` |
| I2 | Bounded repository context: inspect the tree, select only integration-relevant files, detect existing MIDAS implementation, and never read secrets | **new** `server/lib/repoContext.ts`, `server/services/githubApp.service.ts` | At most 10 files, 20 KB per file and 60 KB total; ignored build/vendor/lock/dotfiles; `.env.example` key names only; existing references reported in the plan | `DONE` |
| I3 | Structured create/update plan with safe updates | **new** `server/lib/integrationPlanToken.ts`, `server/lib/prPathPolicy.ts`, `server/services/githubApp.service.ts`, `server/lib/textDiff.ts` | Updates only target read/eligible files (max 4), require a signed 30-minute plan token, reject tampered files and stale base SHAs (409), and keep create-only defaults | `DONE` |
| I4 | Test generation and validation boundary | `server/services/githubApp.service.ts`, `tests/integrationGeneration.test.ts` | A test file is required when a runner is detected; plans list validation checks; repository code is never executed inside MIDAS and runs via GitHub Actions/PR checks | `DONE` |
| I5 | Integration review viewer | **new** `src/components/integrations/IntegrationPlanViewer.tsx`, **new** `src/lib/integrationTypes.ts`, `GitHubPrPanel.tsx`, `GitHubIntegrateModal.tsx`, `src/services/api.ts` | Viewer shows file tree, diff/full code, validation panel, inspected context, and a non-executable stylized signup/blog preview; tests cover tree and preview | `DONE` |
| I6 | Settings information architecture | `src/pages/Profile.tsx`, `src/components/UserSettings.tsx` | Eight flat profile tabs become four categories with secondary tabs; six internal settings sections become four tabs; all fields stay accessible; existing `?tab=` deep links work on desktop and mobile | `DONE` |

**Verified (2026-12-25).** `npm run verify` (55 files / 295 tests passed, 4 PostgreSQL integration tests skipped without a DB), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (29 folders), `node scripts/scan-ui-jargon.mjs` (0 hits), and `npm run test:e2e` (7/7, including settings IA, integration viewer, and mobile-width checks).

---

## 4. Phase 1: First-hour activation (about 1.5 weeks)

Goal: shorten time from signup to a first real email.

| ID | Task | Files | Acceptance | Eff | Pri | Status |
|---|---|---|---|---|---|---|
| A1 | First-email checklist on the home page driven by real data (campaign, leads, knowledge base, mailbox, test sent) | **new** `server/routes/onboarding.routes.ts`, `src/pages/Home.tsx` | Each step ticks without reload; progress persists | S | P0 | `DONE` |
| A2 | Connect-a-mailbox wizard (Gmail app password or any SMTP and IMAP) with a test send | **new** `src/components/domains/MailboxWizard.tsx`, mailbox services | New user connects and receives a test in under 3 minutes | M | P0 | `DONE` |
| A3 | DNS Doctor: per-record pass or fail, copy buttons, plain reason | `src/components/domains/*`, domain services | Every failure shows the exact record to add | M | P0 | `DONE` |
| A4 | Plain labels everywhere (ADR-10) | `src/lib/labels.ts` and screens | Jargon test passes | S | P1 | `DONE` |
| A5 | Lead intake: paste or upload, clean names, remove duplicates, flag role addresses, check mail servers, review before import | `src/components/UploadArea.tsx`, lead services | A messy 500-row file imports with a summary | M | P1 | `DONE` |
| A6 | Chat reads tool results, up to three steps, asks for knowledge base details, offers lead import | `agentChat.service.ts`, `Home.tsx` | "Create a campaign" ends with the real result and next steps | M | P1 | `DONE` |
| A7 | Funnel events and admin funnel page (ADR-11) | **new** `ProductEvent` migration, `server/lib/track.ts` | Activation rate readable from our data | S | P1 | `DONE` |

**Watch out.** Gmail app passwords need two-step verification on the account; explain this in the wizard. Do not store mailbox passwords unencrypted. Show every error in plain words.

**Progress note (2026-12-26).** Phase 1 is complete: A1–A7 implemented and covered by unit tests (`phase1OnboardingMailbox`, `phase1DnsDoctor`, `phase1LeadIntake` including a messy 500-row import, `agentChatLoop`, `phase1Funnel`) and Playwright flows (checklist tick/dismiss, mailbox wizard, intake review/import, DNS Doctor, admin funnel). Verified on branch `vercel`: `npm run verify` (60 files / 324 tests passed, 4 PostgreSQL integration tests skipped without a database), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (30 folders), `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs` (0 hits), and `npm run test:e2e` (12/12).

---

## 5. Phase 2: Artifacts v1 (about 1 week, immediate feature)

| ID | Task | Files | Tests and acceptance | Status |
|---|---|---|---|---|
| R1 | Migration: extend `Artifact`, add `ArtifactEvent`; plan limits | `prisma/schema.prisma`, new migration, `planGuard.service.ts` | Migration runs twice; second free artifact is blocked with an upgrade message | `DONE` |
| R2 | Signed direct upload and finalize endpoints; type check from file bytes; name cleaning; metadata strip; external scan | `server/routes/artifact.routes.ts`, `server/services/artifact.service.ts`, **new** `server/services/fileSafety.service.ts` | 20 MB file uploads; disguised executable rejected; unscanned file cannot be sent | `DONE` |
| R3 | Smart link `/r/<token>` and reader page; events recorded; no personal data in addresses | **new** `server/routes/artifactLink.routes.ts` | View, download and click appear in lead activity | `DONE` |
| R4 | UI: upload dropzone, usage meter, preview, delete | `src/components/artifacts/ArtifactsPanel.tsx` | Usage meter matches limits | `DONE` |
| R5 | "Insert artifact" picker in campaign drafts and newsletter composer; attachment option for newsletters only | draft and composer components, email providers | Cold campaign hides attachment option | `DONE` |
| R6 | Registry, docs and MCP tool updated for new fields | registry | `docs:check` passes | `DONE` |

**Watch out.** Existing `{{artifact:slug}}` links must keep working; old artifacts default to `STATIC`. Deleting files must not break past emails: show a friendly "no longer available" page.

**Progress note (2026-12-26).** Phase 2 is complete: R1–R6 implemented and covered by `tests/artifactsV1.test.ts` (19 tests: plan limits/usage, upload tokens, 20 MB direct upload on Chief vs Scout block, staging cleanup on every validation/scan failure, disguised executable rejection, path traversal, attachment policy, scanner verdict fail-closed behavior, smart-link reader/actions/410, delete semantics) and two Playwright flows (artifact usage/preview/cold link-only/insert picker, lead engagement activity). Registry/docs/MCP refreshed for 35 tools and 296 routes. Verified on branch `vercel`: `npm run verify` (61 files / 343 tests passed, 4 PostgreSQL integration tests skipped without a database), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (30 folders), `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs` (0 hits), and `npm run test:e2e` (14/14).

---

## 6. Phase 3: Adaptive artifacts, sequences, suppression (about 2 weeks)

| ID | Task | Notes |
|---|---|---|
| S1 | Adaptive template mode and reader page (ADR-04) | Fallback syntax and conditionals reuse the email resolver; cache; PDF export second |
| S2 | Sequence builder, due-list, sweep, analytics (ADR-05) | Timeline UI in the channel drawer; test send; per-step opens, clicks, unsubscribes |
| S3 | Scoped suppression: scopes `cold_outreach`, `newsletter`, `all`, with a reason | Additive column on the blocklist with default `all`; sweeps and imports respect scope |
| S4 | Consent record: text shown, time, hashed IP, source, for phone and form fields | Counsel reviews wording; claim "audit trail", not "compliance" |
| S5 | Event catalogue (`magnet.captured`, `magnet.completed`, `email.delivered`, and so on) with example payloads in docs | Signing already exists |

**Watch out.** Idempotency on every sequence send; time zones; never send a step to someone who unsubscribed after enrolment.

**Progress note (2026-12-26).** Phase 3 is complete: S1–S5 implemented and covered by `tests/phase3Adaptive.test.ts` (15 tests: resolver conditionals/fallbacks, HTML escaping, unsafe markup/URL rejection, safe Markdown rendering, adaptive create/update/preview/cache, smart-link resolution, reader snapshots), `tests/phase3Sequences.test.ts` (14 tests: idempotent enrolment, cumulative due dates, edit/delete shifts, quiet hours/time zones, bounded sweep, reply/unsubscribe stops, tracking), `tests/phase3Consent.test.ts` (9 tests: IP hashing, wording resolution, sanitized fields, audit records, list pagination, subscribe/confirm/recovery capture), and `tests/webhookEvents.test.ts` (7 tests: catalogue integrity/generated drift, subscription validation, `magnet.captured` and `email.delivered` payloads). Added the event catalogue to generated docs and Webhook settings/DeveloperDocs, with a Playwright catalogue check. Verified on branch `vercel`: `npm run verify` (65 files / 388 tests passed, 4 PostgreSQL integration tests skipped without a database), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (31 folders), `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs` (0 hits), `npm run docs:check`, and `npm run test:e2e` (15/15).

**Progress note (2026-12-26) — integration auth, MCP website integration & live harness.** Added scope-guarded dual auth for Town Crier REST (`town_crier:read|write|send`) and GitHub planning/job reads (`integrations:read|write`), while keeping GitHub connection changes and REST PR opening dashboard-session only (`requireSessionOnly`). Added MCP tools `midas_github_integration_status`, `midas_plan_website_integration` and approval-gated `midas_open_website_integration_pr` (plans saved in `AgentJob`; 38 tools, 310 routes). Hardened GitHub PAT repo validation, app verification, HTTP-status preservation and mandatory signed plan tokens for every PR. Added live-only `npm run test:live` harness (refuses localhost/plain HTTP; read-only default; opt-in draft/publish/plan/pr stages; cleanup of temporary records). Verified on branch `vercel`: `npm run verify` (69 files / 417 tests passed, 4 PostgreSQL integration tests skipped), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (31 folders), `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs` (0 hits), `npm run test:e2e` (15/15); harness safety covered by `tests/liveHarness.test.ts` and a localhost-refusal command check. Live production run remains pending credentials.

---

## 7. Phase 4: Content Studio and images (about 2 weeks)

| ID | Task | Notes |
|---|---|---|
| C1 | Brief form in the newsletter and blog composer: goal, audience, tone, length, examples, do and do-not lists, facts to use | Examples can be pasted text or links |
| C2 | Generate 3 to 5 samples in parallel, each with a different angle, using a cheaper model | Reuse resilient generation and credit rules |
| C3 | Select and refine: tick keepers, quick chips, free-text note, version history | Each round stored |
| C4 | Consolidate and lock: merge selected parts; save a style preset | Preset used by later pieces |
| C5 | Image step (ADR-07): stock search, paid generation, storage, alt text, licence record | Credits and optional own key |
| C6 | Fact records in the knowledge base: statement, source link, year, sample size; writer uses only these | Replaces pattern-based claim flags |

**Watch out.** Cost control (cheap models for samples, strong model for the final); never let a failed image step block saving text; show costs before generating images.

---

## 8. Phase 5: Blog Integration Engine and dogfooding (about 2 weeks)

| ID | Task | Notes |
|---|---|---|
| B1 | Structured block model and renderers (ADR-06) | Markdown and safe HTML first |
| B2 | Publishing targets: signed webhook (HMAC), GitHub pull request, MIDAS-hosted page; WordPress later | Webhook payload documented; signature header `X-Webhook-Signature: sha256=<hex>` |
| B3 | Tag map per site: tag to page, demo and category | Drives filters and internal links |
| B4 | Article profile and pre-publish checks: answer first, table, three sourced numbers, FAQ, three to five links, safe HTML, banned phrases | Score and fix suggestions |
| B5 | Approval and scheduling; draft preview link | Nothing publishes without approval by default |
| B6 | Dogfood: publish to `midas-web` by pull request and to `pyrexxai.com` by webhook; track the results | Success: under 30 minutes brief to approved draft; zero unverified numbers; pages indexed within a week; monthly check of whether AI assistants cite them |

**Watch out.** Verify every statistic and quote before it enters the fact bank; healthcare and legal statements need professional review; keep Pyrexx-specific pricing and clinic rules in the site's guardrails, not in product code.

---

## 9. Phase 6: Developer experience and website (about 3 weeks)

| ID | Task | Notes |
|---|---|---|
| D1 | "Integrate in 3 lines" tab per channel with live endpoint, key and copy-paste snippets | Generated from the registry |
| D2 | Request inspector with replay; test keys | Show payload, validation errors, provider message IDs |
| D3 | Unified `capture` and `complete` calls over the existing subscribe and recovery routes | Thin, documented layer; additive |
| D4 | `midas-web` rebuild: one audience per page, proof section, pricing, comparisons, integration guides, blog, structured data, generated `llms.txt` | See section 11 |
| D5 | Free tools: email authentication checker, compliance checker, wording grader | Reuse DNS Doctor code |

---

## 10. Phase 7 and later

Domain purchase (ADR-09); Google and Microsoft mailbox sign-in; warmup and inbox-placement test; healthcare safeguards (forbid patient data; filter obvious patterns; no claim of medical compliance); social repurposing; agent skills repository.

---

## 11. Website strategy (`midas-web`)

1. Remove unproven claims first (F7).
2. Lead with one audience: technical founders adding newsletter capture by pull request. A second page serves outbound teams.
3. Add proof: demo video, the pull-request flow, customer quotes as they arrive, and our own measured results.
4. Build pages that win search and AI answers: pricing, comparisons, integration guides and a blog from the new engine, each answer-first with a table, sources and FAQ markup.
5. Generate `llms.txt` and the sitemap from the same registry as the app so they cannot drift.
6. Add structured data (Organization, Product, FAQ, Article).
7. Track visits to signup and signup to first sent email.

---

## 12. Definition of Done (every pull request)

- [ ] Typecheck, unit tests, docs check, dependency guard, server build and boot test pass (`npm run verify`).
- [ ] New or changed behaviour has tests, including failure cases.
- [ ] Browser check of each changed screen at desktop and phone widths.
- [ ] Routes and tools added to the registry; generated docs committed.
- [ ] Labels come from `src/lib/labels.ts`; no new jargon.
- [ ] `CHANGELOG.md` has a line for any public change.
- [ ] Migration is additive and was run twice.
- [ ] Risky change is behind a flag and has a rollback note.
- [ ] Errors shown to users are plain and actionable.

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Docs and UI drift again | Registry and generator, CI checks, labels file, PR template, changelog check, monitor comparing live and documented counts |
| Connector breakage after an update | Additive-only policy, handshake fixtures, deprecation windows, version negotiation |
| Cold email reputation damage | Cold-send gate, separate sending domains, ramped limits, bounce and complaint breakers |
| Provider policy violations | Enforce provider rules in code (ADR-08) |
| File abuse | Type checks, scanning, size and plan limits, no attachments on cold mail |
| Cost overruns from generation | Credits, previews of cost, cheaper models for samples, per-account caps |
| Large uploads failing | Direct-to-storage uploads |
| Scope creep | Phase 0 gate; one phase at a time; sizes above are budgets, not estimates to stretch |

## 14. Settings only the owner can change

Apply and push the CI workflow patch; set `SUPPORT_EMAIL`; create VAPID keys and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`; confirm Vercel plan and function time limit; set `UNSPLASH_ACCESS_KEY` for stock photos; use a Gemini paid tier if generated images are wanted; keep the repository token limited to this repository.

## 15. Metrics

Time from signup to first sent email; share of signups who connect a mailbox; share who send a real email in week one; positive reply rate (positive replies divided by delivered emails); bounce and complaint rates; documentation freshness (generated files match live); connector reconnect success rate; support questions by topic.
