# Changelog

All notable changes to MIDAS are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow the root `package.json` (single source of truth).

## [3.4.0] — 2026-12-25

### Domain purchase UI, mailing setup checklist and USD markup confirmation

#### Added
- **Buy-domain UI**: `DomainPurchaseDrawer` launched from Sending Domains header/empty state — live Vercel search, availability/premium badges, USD base price + platform fee + total today + renewal total, checkout with term/auto-renew/registrant contact, server-revalidated `expectedPrice` (base) and idempotency key, 5s order status polling, recent order recovery, and a post-purchase **"Mail not set up yet"** checklist (provider connected, SPF/DKIM verified, mailbox, send-test) with buttons to open the pre-filled Connect Domain drawer or mailbox wizard. `ConnectDomainDrawer` accepts `initialDomainName`; `DomainCard` shows a "Mail not set up yet" badge for `pending_setup`.
- **Currency/markup confirmation**: USD is Vercel Registrar's pricing currency; search responses carry `currency: 'USD'` + `markup` config; `domainOrderPrice()`/`src/lib/domainPricing.ts` compute one platform fee per order (15%, $2 min, $50 max, env-overridable, `DOMAIN_MARKUP_PERCENT=0` disables). Buy response includes registrant verification/`clientHold` guidance.
- **Order sync**: `/api/cron/jobs` now also advances `ORDERED` registrar orders (`syncPendingRegistrarOrders`) so completed purchases create their MIDAS Domain without user polling.
- Tests: `tests/domainPricing.test.ts`, updated `tests/registrar.test.ts`.

### MIDAS-CAMPAIGN-COPY-001 + domain purchase markup/review

#### Added
- **Campaign draft copy API & MCP/CLI**: `POST /api/campaigns/:campaignId/drafts/custom` and `PUT …/drafts/:draftId` now accept/validate `useCase` (`initial|followup`) and `stepNumber`; `GET …/drafts?includeInactive=true` supported; `POST …/followup-steps` accepts optional `draftId` validated against the campaign; draft create/update/delete audited (`campaign.draft.*`). Five MCP tools added (registry now 47): `midas_list_campaign_drafts`, `midas_update_campaign_draft`, `midas_create_campaign_draft`, `midas_delete_campaign_draft`, `midas_refresh_campaign_queue`. CLI adds `campaigns drafts list|update|create` (with `--body-file`, `--use-case`, `--step`). Health heuristic no longer flags valid `{{senderName}}` merge tags as stale placeholder copy.
- **Domain pricing markup**: `POST /api/registrar/search` now returns `platformFee`, `totalPrice`, `renewalPlatformFee`, `renewalTotalPrice` using configurable 15% (min $2 / max $50) platform fee (`DOMAIN_MARKUP_PERCENT`/`DOMAIN_MARKUP_MIN_USD`/`DOMAIN_MARKUP_MAX_USD`); Vercel `expectedPrice` remains base price.
- **Docs**: `docs/DOMAIN_PURCHASE_REVIEW.md` scrutinizes the purchase flow, mailing-setup lifecycle brainstorm and markup rationale; `SPEC.md` §9 updated.
- Tests: `tests/campaignDraftCopy.test.ts`, updated `tests/registrar.test.ts`.

### Vercel domain purchase integration (phase 1) and MIDAS-NEWS-001 catalog sync (phase 0)

#### Added
- **MIDAS-DOM-001 registrar backend**: new `RegistrarOrder` model/migration (`20270102000000_registrar_orders`) and `server/services/registrar.service.ts` integrating Vercel Domains Registrar (`POST /v1/registrar/domains/search` public availability/pricing, `GET /v1/registrar/domains/{domain}/contact-info/schema`, `POST /v1/registrar/domains/{domain}/buy` with `autoRenew`/`years`/server-verified `expectedPrice`/validated contact info, `GET /v1/registrar/orders/{orderId}` sync with auto-import of completed purchases into MIDAS `Domain`, `POST /v1/registrar/domains/{domain}/renew`) plus Vercel DNS record list/create/update/delete for managed domains. Routes under `/api/registrar/*` (search/orders/DNS use `domains:read|write`; buy/renew are dashboard-session only; `DOMAIN_PURCHASE_ENABLED=true` or admin required for purchases; idempotency keys prevent duplicate orders; contact PII encrypted at rest; audit logged). Verified live against Vercel's public search endpoint. SDK client helpers `registrarAPI` added.
- **MIDAS-NEWS-001 phase 0 catalog/media foundation**: new `CatalogSource`, `CatalogItem`, `MediaAsset` models/migration (`20270102010000_merchandising_catalog`), `server/services/merchandising.service.ts` JSON catalog sync (SSRF-guarded fetch, configurable field mapping, Jay's Bistro menu defaults, price/currency/availability normalization, dedupe upsert, catalog media asset ingestion) and routes `GET/POST /api/catalog/sources`, `POST /api/catalog/sources/:id/sync`, `GET /api/catalog/items`, `GET /api/catalog/media` (`town_crier:read|write`, workspace roles). SDK helper `catalogAPI` added. Planner/media quality/scene policy/structured blocks/attribution remain pending.
- Tests: `tests/registrar.test.ts` and `tests/catalogSync.test.ts`; routes/OpenAPI regenerated; docs.md updated.
- **New request captured:** `FEATURE_REQUEST_CAMPAIGN_COPY.md` (`MIDAS-CAMPAIGN-COPY-001` — MCP/CLI campaign draft copy, custom follow-up drafts, health `{{senderName}}` false-positive fix) has been added to `FEATURE_INTENT.md` (Request 4) and `FEATURE_SPEC.md` (Part C) for implementation.

### Durable background job worker beyond the 300s serverless ceiling

#### Added
- **Checkpointed GitHub integration jobs**: `githubAppService.generateIntegrationFilesStep` splits manifest planning and per-file generation into resumable steps with `IntegrationPlanCheckpoint`; `server/lib/agentJobWorker.ts` claims jobs atomically (`QUEUED` or stale `RUNNING` >300s lease), heartbeats while running, persists progress/checkpoint after every file, and requeues (`QUEUED`) when the 210s tick budget is reached. `github_plan_pr` and `github_open_pr` run through the worker instead of inline `waitUntil`; completion persists the final plan/PR result.
- **Resumption triggers**: `POST/GET /api/cron/jobs` (`verifyCronRequest`) advances due durable jobs; `.github/workflows/frequent-scheduler.yml` calls it every 5 minutes (GitHub Actions is viable with the existing `MIDAS_BASE_URL`/`MIDAS_CRON_SECRET` secrets; QStash can target the same endpoint; Vercel Hobby crons are daily-only). Job polling (`GET /api/github/jobs/:id` and `GET /api/ai/agent-jobs/:id`) opportunistically kicks queued/stale jobs, returning lightweight `result.progress` (`stage`, `completed`, `total`) while running and the final result on `DONE` (45-minute hard wall-clock guard). UI polling runs every ~1.5–4s up to 30 minutes and shows the server progress stage in the GitHub modal.
- Tests: `tests/durableJobs.test.ts` (checkpoint/requeue/resume, lease exclusion, cron filtering) and updated `tests/githubJobs.test.ts`.

### Mailgun cold-outreach waiver and Vercel domain purchase planning docs

#### Changed
- **Mailgun cold-outreach lock temporarily disabled** (requested 2027-01-02): `mailgun` removed from `COLD_BLOCKED_PROVIDERS` in `server/services/compliance.service.ts`, `isColdOutreach` guard removed from `MailgunProvider.send`, and `tests/coldSendGate.test.ts` updated (Resend remains blocked). Re-enable steps are in `INSTRUCTIONS.md`.
- **Planning docs**: added `MIDAS-DOM-001` Vercel Domain Purchase & DNS Management intent (prepended to `INTENT.md`) and full `SPEC.md` covering Vercel Registrar `/v1/registrar/*` search/pricing/buy/order/renew/nameservers, contact schemas and `expectedPrice`, `clientHold` verification, DNS record management via the existing Vercel adapter, data model, routes, permissions, UI, security, acceptance criteria and rollout. Also recorded the new feature-request check: `MIDAS-NEWS-001` (food e-commerce newsletter merchandising) is already captured in `FEATURE_INTENT.md` Request 3 / `FEATURE_SPEC.md` Part B.

### GitHub integration: allow full-file updates that keep existing placeholder secrets

#### Fixed
- Repeated `github_plan_pr` failures on `Pyrex611/Midas-web` (`The AI could not finish writing "lib/content/town-crier.ts" after retrying`) were caused by the secret scanner rejecting placeholder `midas_live_…` strings that already exist in the repository file. Update validation (`assertSafeIntegrationFiles`) now accepts an optional `baselineCode`; secrets and non-MIDAS env reads already present in the base file are tolerated, while newly introduced ones are still blocked. `generateIntegrationFiles` passes the existing snapshot as baseline for update operations.
- Tests: baseline tolerance + new-secret/env blocking in `tests/prPathPolicy.test.ts`.

### Mailgun and Resend webhooks update transactional delivery logs

#### Added
- **Transactional status from provider webhooks**: `POST /api/webhooks/mailgun` (`processDeliverabilityEvent`) and `POST /api/webhooks/resend` (`processResendWebhook`) now call `TransactionalService.handleProviderDeliveryEvent` before the outbound/newsletter flows. Messages are matched by `outbound_email_id` (`v:outbound_email_id`/Resend tag) or by provider message id (angle-bracket normalized, optional recipient match). Delivered → `DELIVERED`; Mailgun `bounced`/permanent `failed` and Resend `email.bounced` → `BOUNCED`; `complained` → `COMPLAINED`; Resend `email.failed` → `FAILED`. Bounces/complaints upsert an all-scope blocklist entry, increment domain bounce counters, and emit `transactional.delivered|bounced|complained|failed`; duplicate status events are no-ops; temporary Mailgun failures are ignored.
- Tests: `handleProviderDeliveryEvent` coverage in `tests/transactionalService.test.ts` and Mailgun/Resend wiring in `tests/webhookEvents.test.ts`.

### MIDAS managed transactional delivery and API-key access to user webhooks

#### Added
- **Zero-setup transactional email (MIDAS managed sender)**: when a workspace has no Brevo-connected sender domain for the requested `from`, `POST /api/transactional/send` and `send-test` now deliver through the server's platform Mailgun sender (`AUTH_EMAIL_DOMAIN`/`AUTH_EMAIL_MAILGUN_KEY`, `MAILGUN_API_KEY`, or `TRANSACTIONAL_EMAIL_DOMAIN`/`TRANSACTIONAL_MAILGUN_KEY` with optional `TRANSACTIONAL_FROM_EMAIL`/`TRANSACTIONAL_FROM_NAME`). The platform address is used as From, the caller's `from` becomes Reply-To, logs record `provider: "midas"`, and responses include a warning. Managed retries work via `POST /api/transactional/logs/:id/retry`; connected Brevo API/SMTP relay behavior is unchanged. `GET /api/transactional/esp/brevo` reports `managedSender: { configured, fromEmail }` and the dashboard shows "MIDAS delivery ready".
- **API keys allowed on `/api/user/webhooks`**: the route now uses `requireAuthOrApiKey` with `events:read` for list/deliveries and `events:write` for create/delete/test/replay, instead of rejecting `midas_live_` keys with 401 session-only. Dashboard sessions keep full access; `midas_pk_` remains rejected.
- Tests: managed send/retry coverage in `tests/transactionalService.test.ts`, webhook scope guard in `tests/dualAuthGithubTownCrier.test.ts`, and route manifest assertions for `/api/user/webhooks`.

### GitHub connect modal: GitHub App first, popup access window and restored install linking

#### Changed
- **Connect modal prioritizes the GitHub App**: GitHub App is now the first option with the GitHub mark on its **Select access / Update access** button and a Recommended badge; Personal access token is second. Copy is clearer ("Choose how MIDAS accesses your repositories"), and **Change access** on the connected step is a real button with the GitHub logo.
- **Popup access flow**: choosing GitHub App opens GitHub in a small window; closing it (or the `midas:github-connected` postMessage) refreshes status and repositories automatically, replacing the manual "I have updated access" step. Same-tab navigation remains the fallback when popups are blocked.
- **Restored GitHub App install linking**: the modal refactor had dropped the `installation_id` redirect handler, so fresh GitHub App installs never called `POST /api/github/connect-installation`. Returning with `?installation_id=…` now links the installation, cleans the URL, closes the popup and opens the modal at the configure step (same tab otherwise). `manageAccessUrl` points directly at `/settings/installations/:id` for app connections.
- Tests: two new Playwright flows in `e2e/app.spec.ts` (option order/logo/popup/postMessage refresh and installation_id redirect linking).

### Transactional completion: team roles, Brevo SMTP relay, attachments, nested template blocks & project-bound keys

#### Added
- **Team roles & audit trail** (`prisma/migrations/20270101000000_transactional_team_relay_attachments`): `WorkspaceMember` (`OWNER|ADMIN|DEVELOPER|VIEWER`, owner membership backfilled for existing workspaces) and `WorkspaceAuditLog`. Roles are enforced on dashboard sessions (owners/admins manage templates, projects, groups, Brevo and members; developers send and read; viewers are read-only), while API keys remain governed by their scopes. New endpoints `GET/POST /api/transactional/members`, `PATCH/DELETE /api/transactional/members/:id`, `GET /api/transactional/audit-logs`; audit entries recorded for template/group/project/Brevo/member changes and API key creation/revocation. New **Team & Audit** section in Profile → Integrations → Transactional Email.
- **Brevo SMTP relay fallback** (`TXN-ESP-02/06`): connect Brevo with `smtpLogin` + `smtpKey` (encrypted in `Domain.smtpConfigEncrypted`; `smtp-relay.brevo.com:587` STARTTLS) when no API key is available; status reports `transport`/`smtpRelayConfigured`; verification checks the relay transport via nodemailer; live sends and manual retries route through `SmtpProvider` with the same taxonomy, tracking-disabled envelope and log parity. Dashboard connect form accepts the relay credentials alongside the API key.
- **Transactional attachments** (`TXN-API-08`): opt-in per project via `attachmentsEnabled` (default `false`, toggled by `PATCH /api/transactional/projects/:slug` or **Projects & Attachments** in the dashboard). Sends accept up to 5 URL attachments (5 MB each) with filename sanitization and http(s) URL validation; URLs are downloaded through the SSRF guard (`BrevoProvider` base64-encodes them for the Brevo API, SMTP relay reuses the existing guard); attachment metadata is stored on the message and exposed without URLs in logs; MCP tool and `@midas-aem/client` payload types accept `attachments`.
- **Nested template blocks**: replaced the regex block expander with a tokenizer/AST renderer supporting `{{#if}}…{{else}}…{{/if}}` nested inside `{{#each}}` (and vice versa) with per-item scope, `../` parent paths, dotted lookups, HTML escaping, and the same safe variable/URL rules.
- **Project binding selector for API keys**: the API Keys create sheet lists workspace projects, binds the key via `projectId`, and the key list shows its bound project (`projectSlug`/`projectName` added to `GET /api/api-keys`).
- **Docs & LLM docs sync**: `/llms.txt`, `/llms-full.txt`, `/docs.md` and `/openapi.json` (`server/services/seoRenderer.service.ts`) now document the transactional API, scopes, workspace roles, attachments, Brevo relay and the operations CLI (`login`/`whoami`/`campaigns`/`newsletter`/`content draft`/`api`); DeveloperDocs gained a Transactional & Operational Email API section and updated SDK/CLI reference; README/GUIDE counts and CLI commands refreshed; `tests/publicDocs.test.ts` guards the new content.
- Tests: nested renderer cases in `tests/transactionalRender.test.ts` (including `{{#each}}` inside `{{#each}}` and `../`), relay/attachments/roles/audit in `tests/transactionalService.test.ts`, URL attachment base64 in `tests/brevoProvider.test.ts`, project-bound key + audit in `tests/apiKeyCopy.test.ts`, expanded `tests/routeManifest.test.ts` and the Playwright transactional settings flow.

#### Verified
- `npm run verify` (93 files / 538 tests passed, 4 DB tests skipped), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (36 folders), `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs` (0 hits), `cd packages/client && npm run build`, `npm run test:e2e` (19/19).

### Transactional & operational email API (MIDAS-TXN-001) and Pyro lead connection

#### Added
- **Brevo is a first-class ESP** (`server/services/esp/brevo.provider.ts`, registered as `brevo`): encrypted API key per domain (`Domain.brevoApiKeyEncrypted`), sender verification against Brevo `/v3/senders` (`POST /api/transactional/esp/brevo/connect|verify`, `GET /api/transactional/esp/brevo`), webhook token storage, and stable error taxonomy (`auth_failed`, `sender_not_verified`, `rate_limited`, `recipient_rejected`, `provider_error`, `timeout`). Tracking is disabled by default for transactional/operational sends.
- **Transactional send API** (`POST /api/transactional/send`, scope `transactional:send`): template slug or inline subject/html/text, 1–20 deduplicated recipients across `to`/`cc`/`bcc` and `@group` references, individual provider calls per recipient, `dryRun` exact preview, honest `simulate`, idempotency via `Idempotency-Key` header or body (per project, replay returns `status: "duplicate"` without resending), class-aware suppression (marketing unsubscribes do not block transactional/operational; all-scope blocks, hard bounces and complaints do), `category: "marketing"` rejection directing to Campaigns/Town Crier, bounded provider retries with error codes, and plan monthly-email quota checks (`402 monthly_email_limit`).
- **Templates** (`GET/POST/PATCH/DELETE /api/transactional/templates`, `…/:slug/preview`, `…/:slug/send-test`, `POST /api/transactional/templates/seed`): workspace-project scoped, slug unique per project, version bump + version snapshots on edit, variables schema (`string|number|boolean|url|list`), safe renderer (`{{var}}` HTML escaping, `{{#if}}`, `{{#each}}`, safe link sanitisation, auto plain-text, brand envelope layout), and seeded operational starters (`shopping-request`, `order-alert`, `feedback-notice`, `fine-notice`, `internal-alert`, `account-notice`).
- **Delivery logs, retries and webhooks**: `TransactionalMessage` persistence with per-recipient statuses (`DRY_RUN`, `SIMULATED`, `QUEUED`, `SENDING`, `SENT`, `DELIVERED`, `BOUNCED`, `COMPLAINED`, `FAILED`, `SUPPRESSED`), `GET /api/transactional/logs` (filters + status summary + cursor), `GET /api/transactional/logs/:id`, `POST /api/transactional/logs/:id/retry`, and Brevo webhook ingestion at public `POST /api/transactional/webhooks/brevo` with token verification, `ProcessedWebhookEvent` dedupe, all-scope suppression upsert on hard bounce/complaint, domain bounce counters, and new signed events `transactional.sent|delivered|bounced|complained|failed|suppressed`.
- **Workspaces, projects, recipient groups and API keys**: auto-created personal workspace + default project, project CRUD (`/api/transactional/projects`), recipient groups CRUD (`/api/transactional/groups`, addressable as `@managers`), optional API key project binding (`projectId`/`projectSlug` on `POST /api/api-keys`) with cross-project isolation, and new scopes `transactional:send|read|admin`, `templates:read|write`.
- **DX parity**: `@midas-aem/client` transactional methods and namespace (`midas.transactional.send/preview/logs/templates`), Python SDK sync/async methods, four MCP tools (`midas_send_transactional_email`, `midas_preview_transactional_template`, `midas_list_transactional_logs`, `midas_list_email_templates`; live sends require `confirmSend` and outside-agent approval), regenerated OpenAPI/ROUTES/REGISTRY/EVENTS docs, and a new **Profile → Integrations → Transactional Email** dashboard section (Brevo connect/verify/webhook URL, templates editor/preview/test-send, delivery logs with detail and retry, recipient groups). New migration: `prisma/migrations/20261236000000_transactional_email`.
- **Pyro → Midas bulk lead connection**: thin `POST /api/integrations/pyro/import` adapter maps Pyro exports (`leads[].personnel`, `decision_maker`, `email` fallback) to contact-level intake rows with campaign attachment, role-address policy (`roleAddressMode: skip|allow`), dedupe, exact skipped reasons and `customAttributes.pyro` / `externalId` pass-through; `POST /api/leads/blocklist/bulk` syncs suppressions; `/api/leads/intake/import` now returns `importedEmails` and `skipped` email lists and accepts `customAttributes` pass-through; `lead.replied`, `lead.bounced` and `lead.unsubscribed` webhooks include `externalId` and `customAttributes`.
- Tests: `tests/transactionalRender.test.ts`, `tests/transactionalService.test.ts`, `tests/brevoProvider.test.ts`, `tests/pyroImport.test.ts`, `tests/pyroConnection.test.ts`, expanded `tests/routeManifest.test.ts` and a Playwright transactional settings flow.


### Copyable API keys and CLI login/workspace commands

#### Added
- **API keys stay copyable after creation.** New keys store an encrypted copy (`ApiKey.keyEncrypted`, migration `20261235000000_api_key_copy`); `GET /api/api-keys/:id/reveal` returns the key to the owning session and the API Keys list has a Copy button. Legacy hashed-only keys explain that a new key is needed to enable copying.
- **CLI login and key procurement.** `midas login` signs in with an email OTP and creates + stores an API key (`~/.midas/config.json`, mode 0600); `login --key` saves an existing key. New commands: `whoami`, `campaigns list|create`, `newsletter list|analytics`, `content draft` (background job with progress) and `api <METHOD> <path>`; supported by `GET /api/cli/whoami` and `GET /api/content/jobs/:id`.

#### Verified
- `npm run verify`, `npm run docs:check`, `npm run changelog:check`, `npm run migrations:check -- --static-only`, `node scripts/scan-ui-jargon.mjs`, `cd packages/client && npm run build`, and `npm run test:e2e`.

### GitHub provider readiness check

#### Fixed
- `/api/config` now also reports `auth.githubOAuthProviderReady` from Supabase's public auth settings even when `GITHUB_OAUTH_ENABLED=true` is forced in the environment. The login button and `signInWithGitHub` require the provider to actually be enabled in Supabase, so a forced toggle can no longer dead-end on Supabase's 400 "provider is not enabled" response.

#### Verified
- `npm run verify`, `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs`, and `npm run test:e2e`.

### Dedicated GitHub integration modal, diff review and recent runs

#### Changed
- The GitHub integration now opens in its own modal from Settings → Integrations (launcher card with connection status and recent runs), showing a big pulsing centered GitHub logo with step progress while planning and while pushing.
- The review step summarises changes ("Edited X files, created Y files" with total +/−), lists every created/edited file with its own +/− counts, expands the actual diff on click, keeps the full viewer & signup preview behind a link, and pushes only via **Confirm and Push**.
- Recent GitHub integration runs (plan/push status and the last error) are listed in the launcher card via `GET /api/github/jobs` so failed attempts can be diagnosed in-app.

#### Verified
- `npm run verify`, `npm run docs:check`, `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs`, and `npm run test:e2e`.

### Blog-only integration preset and goal suggestions

#### Added
- **Blog-only preset (`blog`).** Publishes blog pages from the MIDAS public archive without a signup form, proxy route, `@midas-aem/client` dependency or `MIDAS_API_KEY` — the blog reads the public archive JSON API directly. Available to Chief and Syndicate alongside `blog_with_newsletter` and `custom`; Scout keeps `newsletter_modal`.
- **Likely-request suggestions** under the Custom integration preset (blog, header/footer signup form, event tracking, pricing page, waitlist, docs) so common asks are one click away until integration usage data tailors the presets.

#### Changed
- GitHub integration UI, plan guard messages, repo context selection, MCP `preset` schema and docs now include `blog`; blog-only plans report environment and client SDK checks as not required.

#### Verified
- `npm run verify`, `npm run docs:check`, `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs`, and `npm run test:e2e`.

### Sign-in fixes, structured article blocks and publish analytics

#### Fixed
- **GitHub sign-in with a disabled provider no longer dead-ends.** `GITHUB_OAUTH_ENABLED` (`auto`/`true`/`false`) mirrors Google: `/api/config` reports `auth.githubOAuthEnabled` from Supabase auth settings, the login button is disabled with a clear hint when the provider is off, and `signInWithGitHub` guards against Supabase's 400 "provider is not enabled" response.
- **OAuth hash landings render instead of a blank page.** When Supabase returns `#access_token=...` on the Site URL root (outside the `/dashboard/` base), the router falls back to the root basename and the redirect path matches the current URL, so the session is consumed and the app loads.

#### Added
- **Structured article blocks (B1).** `markdownToBlocks` / `renderBlocksToHtml` normalize article bodies into typed blocks (heading, paragraph, list, table, quote, code, image, FAQ) with HTML escaping and safe-URL checks; public archive issue details include `blocks` alongside `contentHtml`.
- Publishing a web-only essay records an `article_published` ProductEvent (`source: 'web_archive'`).

#### Verified
- `npm run verify`, `npm run docs:check`, `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs`, and `npm run test:e2e`.

### Background content jobs and audit fixes

#### Added
- **Background content jobs.** Content Studio portfolio and consolidation generation run as persisted `AgentJob`s with live stage progress ("Reading knowledge base…", "Writing drafts 3/5"), a Cancel action (`POST /api/content/jobs/:id/cancel`) and retry by generating again, instead of holding one long request open. Refine stays immediate.

#### Fixed (audit)
- Unexpected server errors from artifact, billing, domain, GitHub status, knowledge base, referral, sandbox, webhook and public Town Crier endpoints now route through the logging error handler (generic message + request ID; raw `err.message` no longer echoed).
- Removed the unused `POST /api/diagnostics/test/lead` endpoint and its client helper.
- Knowledge base list responses cap each resource preview to 400 characters instead of returning full documents.

#### Verified
- `npm run verify`, `npm run docs:check`, `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs`, and `npm run test:e2e`.

### Repository tree, GitHub access controls and persisted error logs

#### Added
- **Persisted system error logs.** 5xx responses and platform incidents are stored in `system_logs` (request ID, method/path, status, user, redacted context; 30-day retention) and shown in the admin dashboard under **System error logs** with level filters, search and a JSON download (`GET /api/admin/logs`). Console JSON logs continue to feed Vercel runtime logs.
- **GitHub repository access controls.** The repository picker is now a searchable dropdown showing private badges and default branches, with a `+` access panel to manage repositories on GitHub (all, selected, personal or organization repos), refresh the list after granting access, or replace a fine-grained token.

#### Changed
- Repository tree previews in both GitHub integration UIs render as a nested, collapsible directory tree instead of a flat list.
- Knowledge-base prompt context lookups now verify the caller owns the referenced campaign, gong, broadcast and knowledge base, preventing cross-workspace context reads.

#### Verified
- `npm run verify`, `npm run docs:check`, `npm run migrations:check -- --static-only`, `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs`, and `npm run test:e2e`.

### Blog publish webhook, PR checks panel and publish readiness

#### Added
- **`article.published` webhook event.** Publishing a web-only essay now dispatches a signed `article.published` event (issue id, slug, title, excerpt, SEO description, public path + absolute URL, rendered `contentHtml`, channel) to subscribed webhooks, so any website or headless blog can receive published essays without GitHub. Re-publishing an already completed issue does not dispatch again.
- **Pull request checks and deployment summary.** `GET /api/github/pr-status` returns PR state and check-run results. After opening an integration PR, MIDAS shows live check results (auto-refresh), the deployed files, the required `MIDAS_API_KEY` / `MIDAS_BACKEND_URL` environment variables, the target channel, and rollback steps.
- **Pre-publish readiness checklist** in Content Studio: answer-first opening, sourced numbers, table/checklist, FAQ, 3–5 links, banned phrases, with a 0–100 score.

#### Changed
- Broadcast listing now aggregates queue metrics with one grouped query instead of three count queries per broadcast.

#### Verified
- `npm run verify`, `npm run docs:check`, `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs`, and `npm run test:e2e`.

### Content Studio, GitHub repo-tree confirmation and production DB TLS fix

#### Added
- **Content Studio (`/studio`).** Take a content brief, generate a 3+1+1 draft portfolio (three angles plus an alternate opening and a condensed cut), refine drafts with quick chips or free text while keeping earlier versions, consolidate the kept drafts into one publish-ready article with flagged claims, then save it as a draft or publish it to the blog archive. New routes: `POST /api/content/portfolio`, `POST /api/content/refine`, `POST /api/content/consolidate`.
- **GitHub repository tree preview.** `GET /api/github/repo-tree` returns a bounded file list for a connected repository. Both GitHub integration UIs now show the repository tree and wait for confirmation before choosing a preset, then show the running actions with elapsed time.

#### Changed
- Web-only essays now start as drafts and are published through the explicit **Publish to Web** action in Town Crier (or **Publish to Blog** in Content Studio).
- Artifacts copy now says cold campaigns use tracked links only and clarifies that direct email attachments are offered from a newsletter channel.
- Production database TLS: `sslmode` query parameters no longer override the code-level SSL settings; set `DATABASE_SSL_CA` to Supabase's `prod-ca-2021.crt` for full verification. Supabase stays encrypted (with a warning) until that CA is configured; Neon and generic hosts keep full verification.
- The GitHub Actions scheduler now also triggers `/api/cron/sequences`, and every `vercel.json` cron runs once daily within the Vercel Hobby quota.

#### Verified
- `npm run verify`, `npm run build`, `npm run build:server`, `npm run test:smoke`, `npm run migrations:check -- --static-only`, `npm run changelog:check`, `npm run docs:check`, `node scripts/scan-ui-jargon.mjs`, and `npm run test:e2e`.

### Workspace Knowledge Bases, public archive API and blog integration fixes

#### Added
- **Public archive JSON API.** `GET /api/public/town-crier/archive/:handleOrId` (plus `/archive/:handle/:gongSlug`) lists completed public issues, and `GET /api/public/town-crier/archive/.../issues/:issueSlug` returns issue detail with cleaned `body` and safely rendered `contentHtml`. Published items only, wildcard CORS, rate limited, cache-friendly.
- **Publish web-only essays from the dashboard.** `POST /api/town-crier/broadcasts/:id/publish` marks a `WEB_ONLY` draft `COMPLETED`, and Town Crier now shows **Publish to Web** / **View live** actions. Broadcast lists include `publicPath` for completed public issues.
- **Knowledge Base workspace controls.** Knowledge Base settings show usage counts (`campaigns · channels · issues`), a workspace default badge with **Make default**, and scoped campaign/Gong views show attached state with bind/detach. AI article drafts now persist the Gong's `knowledgeBaseId`.

#### Changed
- GitHub blog integrations now generate MIDAS-powered blog pages that fetch live published issues from the public archive API instead of static starter articles, accept a target channel picker in both integration UIs (with elapsed-time progress and clearer expectations), and validate `@midas-aem/client` dependency and `MIDAS_API_KEY` setup.
- Next.js proxy snippets and docs now use `export { POST } from '@midas-aem/client/next'` so generated PRs compile with `@midas-aem/client@1.5.0` (the version pinned in `midas-web`) as well as newer releases.
- Artifacts remains under Settings → Workspace beside Knowledge Base (`/profile?tab=artifacts`).

#### Verified
- `npm run verify` (77 files / 452 tests passed, 4 PostgreSQL integration tests skipped), `npm run build:server`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (32 folders), `npm run changelog:check`, `npm run docs:check`, and `npm run test:e2e` (17/17).

### Hardening: audit fixes and send-path consolidation

#### Changed
- Public `/subscribe` returns only `{ success, status, gong }` (no subscriber row or tokens) and the id-only unsubscribe route is removed. DOI confirmation and unsubscribe `GET` render a confirm button; state changes require `POST` (RFC 8058 one-click POST retained). Public/MCP subscribe no longer revives unsubscribed or bounced contacts or downgrades active DOI subscribers.
- JSON-LD output escapes `<` to prevent script breakout on public newsletter pages.
- Queue sweeps filter to cold-eligible senders before preflight; schedule-now and direct sends claim rows/locks atomically and reserve sender quota; manual and MCP replies refuse paused mailboxes, claim quota, and mark failed outbound rows. `midas_enroll_leads` requires `confirmSend` and dashboard approval.
- Auth OTP fallback uses an admin-owned domain; Clerk fallback email uses the full Clerk id; Prisma pool verifies database TLS certificates; SSRF guard blocks IPv4-mapped/compatible IPv6, `fec0::/10`, `ff00::/8`, NAT64 and 6to4 private ranges.
- Dodo webhooks ignore unrecognized products instead of defaulting to `CHIEF`. Dodo events are deduped by `webhook-id`, acknowledged only after processing succeeds, and failures return 5xx for retry. Mailgun signatures older than 15 minutes are rejected and event signatures deduped.
- Shared helpers (`senderQuota.ts`, `queueRecovery.ts`, `newsletterSender.ts`, `webhookEvents.ts`, `outboundDispatch.ts`) consolidate sender quota, stuck-row recovery, newsletter sender selection, webhook replay claims and outbound send/failure bookkeeping. Artifacts management moved to Settings (`/profile?tab=artifacts`).

#### Security
- Added idempotent migration `prisma/migrations/20261233000000_processed_webhook_events` for webhook replay protection.

#### Verified
- `npm run verify` (76 files / 446 tests passed, 4 PostgreSQL integration tests skipped without a database), `npm run build:server`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (32 folders), `npm run changelog:check`. E2E was 15/15 after the Settings change; server-only changes since.

### Integration auth, MCP website integration and live platform harness

#### Added
- **Scope-guarded dual auth for Town Crier REST.** `/api/town-crier/*` now accepts a dashboard session or secret API key (`midas_live_`/`tc_live_`/OAuth), with per-route scopes: reads require `town_crier:read`, edits and sequence management require `town_crier:write`, and queue/test/sweep sends require `town_crier:send`. `midas_pk_` keys remain rejected.
- **API-key GitHub planning and job retrieval.** `/api/github/status`, `/api/github/repos`, `/api/github/plan-pr` and new `GET /api/github/jobs/:id` accept dashboard sessions or scoped keys (`integrations:read` / `integrations:write`). Connecting GitHub accounts, disconnecting, and REST `/api/github/open-pr` stay dashboard-session only via `requireSessionOnly`.
- **AI website integration through MCP (38 tools total).** New tools `midas_github_integration_status`, `midas_plan_website_integration` (bounded repo inspection, plan persistence, file metadata/diffs and validation) and `midas_open_website_integration_pr` (approval-gated PR opening using the saved plan). Plans are stored in the existing `AgentJob` record; no schema migration was required.
- **Live platform harness (`npm run test:live`).** Added `scripts/live-platform-check.mjs`, which refuses local/loopback and plain-HTTP targets, loads `.env.local` without printing secrets, defaults to read-only checks, and gates draft, publish, plan and real PR stages behind explicit flags. It exercises Town Crier REST, GitHub planning, MCP discovery/tools, AI campaign creation, newsletter drafts, blog article drafts, WEB_ONLY publishing, session-only rejection, and both session and MCP approval PR flows.

#### Changed
- Added `integrations:read` and `integrations:write` to OAuth/MCP supported scopes, API-key scope UI, OAuth consent labels, MCP auth challenge defaults and developer docs; generated registry/docs refreshed to 38 tools and 310 routes.
- GitHub integration hardening: PAT connection now validates `selectedRepo` as `owner/repo` before calling GitHub, App installation verification checks repository access, GitHub API errors preserve HTTP status for job reporting, and every PR open now requires a signed plan token (including create-only plans).
- Route manifest now resolves scope-prefix aliases and records session-only GitHub routes as `user` auth.

#### Security
- REST PR creation and GitHub account changes cannot be performed with API keys or OAuth tokens; MCP PR opening requires `confirmSend: true` plus a person's approval in the dashboard for the exact saved plan.
- Outbound requests from the live harness only target HTTPS non-local hosts and never print token values.

#### Verified
- `npm run verify` (69 files / 417 tests passed, 4 PostgreSQL integration tests skipped without a database), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (31 folders), `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs` (0 hits), and `npm run test:e2e` (15/15).
- Live harness safety verified locally: `npm run test:live -- --help`, localhost/plain-HTTP refusal, and `tests/liveHarness.test.ts` (9 tests). No live run was executed because no production `MIDAS_API_KEY` is present in the workspace.

### Phase 3 — Adaptive templates, sequences, scoped suppression, consent audit trail and event catalogue (S1–S5)

#### Added
- **Adaptive templates and reader pages (S1).** Adaptive artifacts support `MARKDOWN` and `HTML` templates with variable fallbacks and `{{#if}}` conditionals (including comparison operators and alias fields) reusing the email resolver. `POST /api/artifacts/adaptive`, `PUT /api/artifacts/adaptive/:id`, `POST /api/artifacts/adaptive/:id/preview`, and the `/r/<token>` reader render per-recipient pages with an LRU render cache and store the rendered snapshot, values and hash on the view event. Missing values fall back without leaving literal tags; existing static `{{artifact:slug}}` links keep working.
- **Sequence builder, due-list and bounded sweep (S2).** `GongSequenceStep` and `SequenceDelivery` power cumulative-delay subscriber sequences with a timeline builder in the channel drawer, test sends, per-step opens, clicks and unsubscribes, and a bounded `FOR UPDATE SKIP LOCKED` sweep on the cron endpoint. Enrolment is idempotent, double opt-in pending recipients are not enrolled, quiet hours respect recipient time zones, replies and unsubscribes stop pending steps, and step edits/deletes shift or skip only pending deliveries. Opens and clicks use delivery-aware tracking tokens without requiring legacy outbound email rows.
- **Scoped suppression (S3).** Blocklist rules now carry `scope` (`all`, `cold_outreach`, `newsletter`) and an optional reason. Cold outreach and newsletter sweeps, imports, public signup and unsubscribe paths apply channel-appropriate scope; existing rules default to `all`. MCP suppression tools and registry schemas expose the scope.
- **Consent audit trail (S4).** New `ConsentRecord` table and `Gong.consentText` field capture the wording shown, timestamp, hashed IP, source, phone and sanitized form fields on public subscribe, double opt-in confirmation and cart-recovery completion. The Gong drawer can edit consent text and inspect the audit trail; `GET /api/town-crier/consent-records` lists records scoped to the workspace. Wording is presented as an audit trail, not a compliance determination.
- **Webhook event catalogue (S5).** Added a single-source catalogue at `server/registry/events.json` covering 13 outbound events, including `magnet.captured`, `magnet.completed` and `email.delivered`. `npm run docs:generate` now produces `docs/EVENTS.md` and `src/generated/events.ts`, adds an event table to `docs/REGISTRY.md`, and feeds examples into `/docs.md`, `/docs/events-and-webhooks`, DeveloperDocs and Webhook settings. New dispatches fire `magnet.captured` on partial capture, `magnet.completed` on immediate subscribe, double opt-in confirmation and cart recovery, and `email.delivered` for cold, sequence, newsletter, welcome, double opt-in and recovery deliveries when the ESP reports delivery.

#### Changed
- Webhook subscription creation validates requested event names against the catalogue (wildcard `*` still accepted) and rejects unknown names with a 400 error.
- Added sequence, consent-record and adaptive artifact endpoints; generated registry/docs refreshed to 35 MCP tools, 13 webhook events and 309 routes.
- Added idempotent migration `prisma/migrations/20261232000000_phase3_adaptive_sequences_suppression` for adaptive artifact fields, sequence tables, consent records, Gong consent text and scoped suppression.

#### Security
- Adaptive templates reject script tags, inline event handlers, unsafe tags, script/data URLs and CSS expressions at save and render time; inserted values are HTML-escaped and rendered output is checked again.
- Consent IP values are hashed (HMAC-SHA256 with `CONSENT_IP_HASH_SECRET` or `ENCRYPTION_KEY`, otherwise SHA-256) and never stored in plaintext; reserved internal fields are excluded from recorded form fields.
- Sequence sends are idempotent per delivery, stop for replies/unsubscribes after enrolment, and respect quiet hours; webhook subscriptions reject unknown event names.

#### Verified
- `npm run verify` (65 files / 388 tests passed, 4 PostgreSQL integration tests skipped without a database), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (31 folders), `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs` (0 hits), `npm run docs:check`, and `npm run test:e2e` (15/15).

### Phase 2 — Artifacts v1 (R1–R6)

#### Added
- **Artifact capacity and usage (R1).** Idempotent migration `prisma/migrations/20261226000000_artifact_v1` extends `Artifact` with `kind`, `storagePath`, `mode`, `templateBody`, `defaults`, `format`, `scanStatus` and `version`, and adds the cascading `ArtifactEvent` table. `PlanGuard` enforces 1/10/50 artifacts per campaign, newsletter channel or broadcast and 10/50/100 MB file caps on Scout/Chief/Syndicate; `GET /api/artifacts/usage` returns used, remaining, plan and file-size limits.
- **Direct signed uploads and file safety (R2).** `POST /api/artifacts/upload-url` issues a 15-minute HMAC upload token bound to the staging path, user, filename, MIME type and size; the browser uploads directly to storage (Supabase or Vercel Blob) and `POST /api/artifacts/finalize` validates and promotes the file. Magic-byte inspection rejects disguised executables even on large uploads, filenames are cleaned, JPEG/PNG metadata is stripped, and every failure deletes the staging object. Optional external scanning (`ARTIFACT_SCAN_URL`/`ARTIFACT_SCAN_API_KEY`) records `CLEAN`, `PENDING`, `ERROR` or `INFECTED`; only `CLEAN` artifacts are sendable. Cold campaigns stay link-only, newsletters and broadcasts allow MIME attachments up to 5 MB, video is link-only, and deleting a hosted artifact removes its file while link artifacts leave the destination untouched.
- **Smart links and reader pages (R3).** `GET /r/<token>` serves a branded, HTML-escaped reader page with a download action and Open Graph metadata; `/r/<token>/click` and `/r/<token>/download` record `CLICK`/`DOWNLOAD` before redirecting. Tokens carry an opaque artifact and optional lead ID (never an email address or name). `VIEW`, `CLICK` and `DOWNLOAD` events mirror into `LeadActivityEvent`; `GET /api/leads/:id/activity` and the campaign lead thread expose them, and the lead drawer shows an Engagement Activity timeline. Deleted or expired links return a friendly HTTP 410 page.
- **Artifact panel and Insert artifact picker (R4/R5).** `ArtifactsPanel` now uses `artifactAPI.getUsage` and shows a plan usage meter, delivery-rule chips, a drag-and-drop dropzone with direct upload and ≤4 MB inline fallback, scan badges, an image/PDF preview dialog, and copy-token/copy-link actions. `TokenTextarea` adds an `Insert artifact` picker scoped to the campaign, newsletter channel or broadcast with search; campaign drafts pass `campaignId` and hide the attachment option, while newsletter composers keep direct attachment delivery.
- **MCP and documentation (R6).** `midas_list_artifacts` and `midas_create_artifact` accept campaign, newsletter channel and broadcast filters plus `attachmentMode`, `isOneTime` and artifact metadata; OpenAPI, `/llms.txt`, the docs markdown and DeveloperDocs list the new endpoints and limits. Generated registry artifacts refreshed to 35 tools and 296 routes.

#### Changed
- `resolveMimeAttachmentsForScope` now returns only `CLEAN`, ≤5 MB, non-video hosted files; campaign sends always convert `{{artifact:slug}}` tokens into per-recipient tracked links.
- Lead thread responses include the latest 100 activity records so existing drawer consumers see artifact engagement without a second request.

#### Security
- Upload finalization validates tokens, ownership, staging-path shape, blocked extensions, magic bytes, attachment scope/size and scan status fail-closed, and deletes staging bytes on every rejection.
- Reader and action routes send `Referrer-Policy: no-referrer` and `X-Robots-Tag: noindex, nofollow`; stored URLs are only redirected after recording the event.

#### Verified
- `npm run verify` (61 files / 343 tests passed, 4 PostgreSQL integration tests skipped without a database), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (30 folders), `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs` (0 hits), and `npm run test:e2e` (14/14).

### Phase 1 — first-hour activation (A1–A7)

#### Added
- **First-email checklist (A1).** Home reads a real five-step checklist (campaign, leads, knowledge base with a resource, connected mailbox, test or real send) from `GET /api/onboarding/checklist`, refreshed every 5 seconds and after chat commands so steps tick without a reload. Dismissal persists through `POST /api/onboarding/checklist/dismiss` on `UserSettings.first_email_checklist_dismissed_at`.
- **Connect-a-mailbox wizard (A2).** `/domains` opens a guided wizard for Gmail/Google Workspace (explains 2-Step Verification and 16-character App Passwords, strips spaces) or any SMTP/IMAP account. It verifies SMTP and IMAP before saving, sends a test email (optional recipient), encrypts credentials, and reports failures in plain language. `POST /api/domains/mailbox` returns a sanitized summary only.
- **DNS Doctor (A3).** Domain inspection reports per-record pass/fix checks with plain reasons, exact name/type/value to add, a "How to fix" line for every failure, and per-record copy buttons.
- **Lead intake review (A5).** The Leads upload studio now supports pasted or uploaded lists, previews cleanup before import (cleaned names, in-file and workspace duplicates, invalid and blocked rows, role addresses, MX checks, missing mail servers), imports trimmed rows, and shows a completion summary. `POST /api/leads/intake/preview` and `/api/leads/intake/import` accept multipart files or JSON.
- **Agent chat tool loop (A6).** Chat grounds replies in real tool results for up to three tool steps, then synthesizes without further tools. A bare "Create a campaign" creates a default-named campaign and returns real campaign details plus next steps (leads, knowledge base, mailbox, open campaign). Confirmation-required tools remain gated.
- **Activation funnel (A7).** `ProductEvent` table and `server/lib/track.ts` (`trackEvent`, `trackFirstEvent`) record signup, campaign created, leads added, mailbox connected, first email sent, first reply and plan upgrade. `GET /api/admin/funnel` computes distinct users, drop-off versus the previous step, and activation rate; the admin dashboard shows the funnel for the last 30 days.

#### Changed
- `UploadArea` review/import flow replaces the previous verification-checkbox upload step for pasted and uploaded lists; `DomainCard` renders DNS Doctor results above the raw SPF/DKIM/DMARC fallback.
- Added idempotent migration `prisma/migrations/20261231000000_phase1_activation` (`ProductEvent` + checklist dismissal column).
- Browser coverage expanded with checklist live-tick/dismiss, mailbox wizard success/failure, lead intake review/import, DNS Doctor, and admin funnel flows (12 Playwright tests total).

#### Security
- Mailbox SMTP/IMAP/App Password payloads are encrypted at rest (`v1:` envelope); API responses never echo credentials.
- Lead intake rejects malformed or empty lists before any insert and scopes previews/imports to the signed-in user's workspace, blocklist and optional campaign.

#### Verified
- `npm run verify` (60 files / 324 tests passed, 4 PostgreSQL integration tests skipped without a database), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (30 folders), `npm run changelog:check`, `node scripts/scan-ui-jargon.mjs` (0 hits), and `npm run test:e2e` (12/12).

### Phase 1.5 — GitHub integration workflow and settings IA

#### Added
- **Plan-gated integration presets.** Scout includes the newsletter signup GitHub integration only (`newsletter_modal`); Chief and Syndicate also unlock `blog_with_newsletter` and `custom`. Locked presets are disabled in the UI with an upgrade note, and server-side calls reject them with HTTP 403 (`assertIntegrationPresetAccess`).
- **Bounded repository review pipeline.** The planner indexes the repository tree and reads at most 10 relevant files (20 KB per file, 60 KB total), ignoring build output, vendor code, lockfiles and dotfiles. It extracts only `MIDAS_*` key names from `.env.example`/`.env.sample`/`.env.template`, detects existing MIDAS implementation markers, and reports the inspected context in the plan.
- **Reviewable create/update plans.** Plans can create new files or propose up to 4 updates to files that were read and eligible. Updates carry a base SHA and line diff, and opening a PR with updates requires an HMAC-signed 30-minute plan token binding the user, repository, branch, preset, file paths, operations, base SHAs and code hashes. Tampered files are rejected and stale repository SHAs return HTTP 409.
- **Test planning and validation checks.** When a test runner is detected, the plan must include at least one test file. Plans expose validation checks covering bounded context, existing implementation reuse, write scope, secret/runtime policy, test coverage and the execution boundary (repository code runs in GitHub Actions/PR checks, never inside MIDAS or Vercel serverless).
- **Integration plan viewer.** A new viewer shows the planned file tree with new/modified markers, line diff or full file code, validation results, inspected repository context, PR summary, and a stylized non-executable newsletter/blog preview. It opens from both the GitHub integration panel and modal.
- **Settings IA cleanup.** `/profile` now groups its eight tabs into Account, Workspace, Integrations and Sending with secondary tabs, preserving all existing `?tab=` deep links. Workspace settings groups six sections into AI Engine, Publication & Digest, Voice & Branding, and Sending & Compliance tabs with keyboard navigation; every field remains editable and saved together.
- **Browser coverage.** Added Playwright tests for settings grouping/deep links/mobile width and the integration viewer including Scout preset locks, file tree, validation panel and preview.

#### Security
- Integration file policy blocks `midas_live_` secrets, non-MIDAS `process.env` reads, dynamic runtime capabilities (`child_process`, `eval`, `new Function`), config/lockfile/dotfile edits, and blog files on Scout plans.
- GitHub plan/open endpoints validate repository names as `owner/repo` before calling GitHub.

#### Verified
- `npm run verify` (55 test files / 295 tests passed, 4 PostgreSQL integration tests skipped without a database), `npm run build`, `npm run test:smoke`, `npm run migrations:check -- --static-only` (29 folders), `node scripts/scan-ui-jargon.mjs` (0 hits), and `npm run test:e2e` (7/7).

### Runtime Google OAuth toggle, sync workflow hardening, and sidebar grouping

#### Fixed
- **GitHub blog integration no longer fails with "unreadable plan twice".** Multi-file blog plans now generate a small file manifest first, then write each file in its own bounded call, so one oversized JSON response cannot exceed the model output limit. AI providers accept per-call output budgets and JSON mode; Gemini 2.5 Flash disables dynamic thinking; OpenAI, OpenRouter, AI Gateway, DeepSeek and Ollama report output-limit truncation instead of returning partial code; failed or truncated calls retry and fail over across configured providers. Regression coverage: `tests/integrationGeneration.test.ts`.
- **Standalone mirror sync no longer fails with `denied to github-actions[bot]`.** `actions/checkout` runs with `persist-credentials: false`, so the checkout `GITHUB_TOKEN` cannot override `PYREXXAI_SYNC_TOKEN`. A preflight step verifies push permission on all three `Pyrexx-AI` mirrors and fails fast with an actionable message; mirror pushes authenticate through a per-command `http.https://github.com/.extraheader` header instead of a token embedded in remote URLs.
- **Google sign-in activates from runtime configuration.** The login button is no longer permanently blurred: `/api/config` exposes `auth.googleOAuthEnabled`, and the login screen enables the Google button only when the backend reports it available. GitHub and Google both preserve the `/oauth/consent` redirect across login.

#### Added
- `GOOGLE_OAUTH_ENABLED=auto|true|false` (default `auto`). `auto` reads Supabase's public `/auth/v1/settings` for `external.google` with a 60-second in-memory cache; `true`/`false` force the button on or off without probing.
- `server/services/authProviders.service.ts` and tests `tests/authProviders.test.ts`, `tests/configRoute.test.ts`, `tests/syncWorkflow.test.ts`.
- Grouped sidebar navigation (`Workspace` and `Infrastructure`) in the existing light theme on desktop and in the mobile drawer.

### Phase 0 completion — registry, gates, integrations, and dependency safety

#### Added
- **Route manifest and generator (F1):** `server/registry/routes.json` documents all 283 mounted API routes (path, method, auth, scopes, summary); `npm run docs:generate` refreshes the manifest/OpenAPI/docs artifacts, and `tests/routeManifest.test.ts` fails when a mounted route is missing.
- **UI jargon drift guard (F4):** `scripts/scan-ui-jargon.mjs` scans source copy, `docs/ui-inventory.md` lists screens, and 67 legacy terms were replaced with canonical labels from `src/lib/labels.ts`.
- **Database and browser CI (F5):** `integration-database` runs Postgres 16, replays/rebuilds migrations, and executes `tests/integration/*` (campaign tenancy, inbound webhooks, approvals, concurrent queue claiming); `browser-e2e` runs Playwright against the Vite app (sign in, home chat, campaigns, domains, inbox).
- **Migration safety checks (F11):** `scripts/check-migrations.mjs` statically validates post-legacy-cutoff idempotency guards, replays `tests/fixtures/migrations/schema-snapshot.sql`, verifies a second replay is idempotent, rebuilds an empty database via `baseline-migrations.js --auto` + `prisma migrate deploy`, and asserts every migration folder is recorded; loopback Postgres URLs omit SSL for local/CI runs.
- **Cold-send pre-flight gate (F6):** cold campaign sends require an SMTP/connected mailbox sender, postal address, and opt-out; Resend/Mailgun cold sends are refused with an actionable fix.
- **Unified error envelope, background GitHub jobs, and create idempotency (F9):** API routes return one error shape, GitHub plan generation runs as a background job, and create actions guard against duplicate submissions.
- **Read/write MCP tool split (F12):** added `midas_list_suppression` to separate read access from write/suppression operations; the registry now exposes 35 tools (15 read-only, 20 write/destructive) with `tests/mcpToolSplit.test.ts`.

#### Changed
- **Dependency remediation (F10):** upgraded to Vite 8.4.6, Vitest 5.1.2, Prisma 7.10.1, React Router 7.18.8, Zod 4.6.7, Nodemailer 11.2.0, `@vercel/blob` 3.0.1, Express 4.22.3, Tailwind 4.3.5, Axios 1.23.0, and `@vitejs/plugin-react` 6.4.0, with npm overrides for patched transitives (including `body-parser`, `proxy-addr`, `qs`, `cross-spawn`, `fast-uri`, `js-cookie`, `effect`, `mysql2`). Adapted Zod v4 error-record handling and `z.record` calls. `npm audit --omit=dev` is now 0 critical / 1 high (`xlsx`, no fixed npm release) / 0 moderate/low/info.
- **CI runtime:** GitHub Actions now uses Node 22, required by Vite 8, Vitest 5, and `@vercel/blob` 3; Playwright artifacts are gitignored.

### Sprint 1 — Correctness & repo hygiene

#### Fixed
- **Duplicate sends are now impossible across crashes and retries.** `emailQueue.service` moves a queued row through `PENDING → PROCESSING → DISPATCHING`. The recovery sweep only returns `PROCESSING` rows (never handed to a provider) to the queue; stale `DISPATCHING` rows are marked `FAILED` for review instead of being resent. Each row carries a stable `idempotencyKey`, sent as Resend's `Idempotency-Key` header, Mailgun's `v:idempotency_key` + deterministic `Message-ID`, and the nodemailer `messageId`.
- **Post-send bookkeeping is atomic.** Outbound status, campaign rotation index, lead status, activity event, draft counter, and pending-row deletion commit in one transaction after the provider accepts the message.
- **`CronLock` fails closed.** Lock acquisition is one atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING` statement; a database error skips the run instead of running unlocked.
- **Tests are hermetic.** `vitest.setup.ts` supplies default test env, `env.ts` never exits under test, and Vitest runs with `pool: 'forks'` + isolation so suites cannot pollute each other.
- **`npm start` now points at the real compiled entry** (`dist/server/server/index.js`).

#### Changed
- Repository hygiene: removed tracked build/agent artifacts (`repomix-output.xml`, `apply-sprint*.mjs`), removed duplicate stale notices (`IMMEDIATE_ACTION.md`, `IMMEDIATE-ACTION.md`), and untracked then re-enabled `package-lock.json` so CI can use `npm ci`.
- Root `package.json` version is now `3.4.0`, matching the documented product version.

### Added
- `prisma/migrations/20261225000000_send_idempotency` adding `idempotency_key` to `PendingEmail` and `OutboundEmail`.
- Tests: `tests/sendIdempotency.test.ts`, `tests/cronLock.test.ts`.

### Sprint 2 — Phase 0 foundations

#### Added
- **Single-source MCP registry** (`server/registry/mcp.json` + `server/registry/index.ts`): 33 tools, protocol versions, server identity, and app version consumed by MCP routes, `.well-known/mcp.json`, and the OpenAPI document.
- **Generated docs & client registry**: `npm run docs:generate` writes `docs/REGISTRY.md` and `src/generated/registry.ts`; `npm run docs:check` fails CI when either drifts.
- **Single version source**: `npm run version:sync` propagates the root `package.json` version to `server.json`, `packages/client`, and `packages/python`; `npm run version:check` gates drift. All packages aligned at `3.4.0`.
- **Request context middleware**: every response carries `X-Request-Id`; access logs are structured JSON and health probes are quiet; the error handler reuses the request ID.
- **Encryption keyring**: ciphertexts are written with a `v1:` envelope prefix and decrypt with `ENCRYPTION_KEYS` (comma-separated, newest first) or `ENCRYPTION_KEY_PREVIOUS` for zero-downtime rotation. Legacy unprefixed values still decrypt.
- `npm run verify` aggregate gate (typecheck, version, docs, deps, tests) wired into CI.
- Tests: `tests/registry.test.ts`, `tests/encryption.test.ts`, `tests/rateLimitFailClosed.test.ts`.

#### Changed
- **Strict TypeScript** enabled in both `tsconfig.server.json` and `tsconfig.client.json` (`resolveJsonModule` on the server).
- **Rate limiting**: auth-challenge and OAuth IP limiters are `failClosed` (503 + `Retry-After` when shared limiting is unavailable), and bucket keys prefer `x-real-ip` over the client-spoofable left-most `X-Forwarded-For` entry.
- **CORS**: localhost origins are only allowed outside production; the default `CORS_ORIGIN` no longer lists localhost.
- **CSV recipient import moved** from the wildcard-CORS public prefix to `POST /api/town-crier/recipients/import`, requiring a dashboard session or API key with `town_crier:write`. The response adds `processedRows` and `insertedCount` aliases for API-key clients. `POST /api/public/town-crier/recipients/import` is removed.
- ESP provider timeouts reduced to 8s (4s for Mailgun tracking disable) so a stalled provider cannot hold a worker past the request budget.

### Phase 0 hardening — MCP contract, OAuth refresh, DNS ownership, release gates

#### Fixed
- **MCP authentication challenges are complete and consistent.** Every 401/403 on `/mcp` and `/api/mcp` now carries `WWW-Authenticate` with `error="invalid_token"` or `error="insufficient_scope"` plus the mount-specific `resource_metadata` URL. Authentication infrastructure failures (token verification errors, database failures, missing auth configuration, unset `CRON_SECRET`) return `503` with `Retry-After` instead of `500`.
- **MCP tool scope checks happen before execution.** A credential without the tool's required scope gets HTTP `403` with an `insufficient_scope` challenge naming the required scope.
- **OAuth access tokens are bound to their resource.** Tokens presented to `/mcp` or `/api/mcp` must match the grant's `resource` audience (trailing-slash/case normalized).
- **Refresh tokens now expire and rotation is single-use.** Grants receive a 30-day refresh expiry; `rotateRefreshToken` uses an atomic compare-and-swap, records retired refresh hashes, and revokes the grant when a retired token is replayed or a concurrent rotation loses the claim.
- **Dynamic client registration is rate limited** to 15 attempts per 10 minutes per IP, failing closed when shared storage is unreachable.
- **Automated DNS writes require proof of domain ownership.** Provisioning and tracking-hostname attachment require the deterministic `_midas-verify.<domain>` TXT record, constrain tracking hostnames to the domain, reject apex or protected DMARC/DKIM/verification custom records, and leave existing apex SPF records untouched (Resend SPF lives on the send subdomain).
- **Artifact smart links require an explicit signing secret in production** and support zero-downtime rotation with `ARTIFACT_LINK_SECRETS`; `/r/*` is rewritten to the Express function in `vercel.json`.
- Long-running request timeout guard now includes `/api/domains` provisioning paths.

#### Added
- Idempotent migration `prisma/migrations/20261228000000_oauth_refresh_hardening` adding `refresh_expires_at` and `rotated_refresh_token_hashes`.
- MCP protocol and auth fixture suites (`tests/fixtures/mcp/`, `tests/mcpContract.test.ts`), OAuth refresh/replay tests (`tests/oauthRefreshReplay.test.ts`), registration limiter test (`tests/oauthRegistrationLimit.test.ts`), cron auth tests (`tests/cronAuth.test.ts`), and canonical UI labels (`src/lib/labels.ts`, `tests/labels.test.ts`).
- Pull-request template, `scripts/check-changelog.js` + `npm run changelog:check` wired into CI, and CI checkout now fetches full history for changelog comparisons.

### Phase 0 hardening — delivery safety, consent, privacy, and consistency

#### Fixed
- **Newsletter double-sends are blocked.** Publishing atomically claims `DRAFT`/`SCHEDULED → QUEUED` inside a transaction with the queue rows; each item moves `PROCESSING → DISPATCHING` with a provider idempotency key, pre-provider `PROCESSING` rows are safely requeued, stale `DISPATCHING` rows are marked `FAILED` for review, orphaned broadcasts are finalized, sender slots are released exactly once, and newsletter sweeps run under `withCronLock('newsletter', …)`.
- **Cart recovery cannot bypass consent or double-complete.** Blocklisted, unsubscribed, bounced, and prior-unsubscribe addresses are suppressed; double opt-in stores `PENDING_CONFIRMATION` and sends the confirmation link; the recovery page `GET` only renders while completion is `POST /recover/:resumeToken/complete`; completion claims the session atomically (`COMPLETING`) so repeated or concurrent requests cannot resend DOI/welcome mail.
- **Replies are never classified as cold outreach.** `sendEmailNow` skips cold classification when `trackingContext.isReply` is set, and every campaign/inbox/sequence/MCP reply path marks replies accordingly.
- **OAuth consent requests are server-side and least-privilege.** `/client-info` persists the validated request (10-minute TTL) and `/approve` reads redirect URI, PKCE challenge, resource, and scopes from that row; a missing scope defaults to `campaigns:read`, unsupported scopes are rejected instead of widening to `*`, and the consent UI cannot submit scopes the client did not request.
- **Tenant ownership checks were closed across secondary paths.** Event rules/trigger targets, skill portfolios, campaign queue reconciliation, and event-trigger lookups now scope by `userId`.
- **Personalisation resolves variables before Spintax.** Single-brace variables are interpolated before pipe-delimited Spintax so generated braces cannot corrupt template order.
- **Billing and quotas behave predictably at limits.** Image credits are charged only after generation and storage succeed; article image suggestions only call AI image generation when `generateImage === true`; artifact uploads are capped at 4 MB to fit the Vercel body limit, with the UI surfacing the limit error.
- **Queue drains use `withCronLock`** in campaign controllers and the MCP queue tool, and shared Upstash rate limiting uses one atomic `INCR`+`PEXPIRE` EVAL script with failure backoff and prefers `x-vercel-forwarded-for`/right-most `X-Forwarded-For`.
- Removed dead `error.middleware.ts` and unused `bcryptjs`, `jsonwebtoken`, and `serverless-http` dependencies; added shared `safeWaitUntil`.

#### Added
- Idempotent migrations `prisma/migrations/20261229000000_newsletter_dispatch_guard` (`idempotency_key`, `updated_at`, index) and `prisma/migrations/20261230000000_oauth_pending_consent` (`McpOAuthConsentRequest`).
- Tests: `tests/cartRecovery.test.ts`, `tests/newsletterDoubleSend.test.ts`, `tests/ownership.test.ts`, `tests/replyColdFlag.test.ts`, `tests/oauthConsentScopes.test.ts`, `tests/oauthStrictScopes.test.ts`, plus expanded coverage in `tests/sendIdempotency.test.ts`, `tests/safePersonalisation.test.ts`, `tests/domainProvisioning.test.ts`, `tests/artifacts.test.ts`, and `tests/rateLimitFailClosed.test.ts`.
