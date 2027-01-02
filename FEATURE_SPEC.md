# FEATURE_SPEC.md — `MIDAS-TXN-001`: Transactional & Operational Email API (Brevo-ready, workspace-scoped)

> **Spec tag:** `MIDAS-TXN-001`
> **Status:** Proposed — requested via `FEATURE_INTENT.md` (Request 2)
> **Requester:** Jay's Bistro platform (React + Vercel Functions ordering platform)
> **Intended consumers:** Jay's Bistro now; Pyro, other PyrexxAI products, and client apps/teams later
> **Platform audited:** Midas `v3.4` (`server/`, `prisma/schema.prisma`, `server/registry/*`, `docs/EVENTS.md`)

---

## 1. Summary

Midas today is a strong **outbound marketing engine** (cold campaigns, Town Crier newsletters, sequences,
event-trigger rules, domain/ESP routing, deliverability guardrails) with a small, internal-only transactional path
used for auth OTPs and platform notifications. It does **not** yet offer a first-class, reusable **transactional /
operational email API** that any product or team can call to send low-latency, template-driven notifications
(order alerts, internal approvals, customer feedback routing, account notices) through its own verified domain and
provider — and it does not support **Brevo** as an ESP.

This spec requests an additive capability — **Midas Transactional Email** — that:

1. adds **Brevo** as a first-class ESP (HTTP API + SMTP relay + webhook events), and
2. exposes a small, safe, idempotent **transactional send/template/log API** (REST + SDK + MCP), and
3. models **workspaces/projects/API keys/teams** so multiple apps and teams can share one Midas account safely.

The design is generalized for reuse (any product needing alerts, receipts, approvals, or notifications) while
explicitly satisfying Jay's Bistro's concrete needs.

---

## 2. Why — Jay's Bistro's concrete needs

Jay's Bistro runs a bistro storefront + team console on Vercel + Supabase, with server-side notifications:

| Event | Recipients | Current behaviour / need |
| --- | --- | --- |
| Shopping request created | Active **managers** + **Jay** | In-app notification + Brevo email (urgent flagged) with item, quantity, unit, note, requester and console link |
| Paid order / payment mismatch | Kitchen alert recipients (configured list) | In-app + email; "Send test alert" renders the exact message for preview without sending |
| Customer feedback (rating / complaint) from a staff QR | That staff member's **supervisor** (fallback: all supervisors → managers + Jay) | In-app notification + email with staff name, kind, rating, message, optional customer contact, console link |
| Staff fine recorded | The staff member | In-app notification + email with fine amount, reason, and link to their Profile/pay summary |
| Staff account created / closed | Staff member (optional) | Future welcome/closure notices |

Constraints today:

- Email is sent from a single server helper (`api/_lib/email.js`) directly to **Brevo's HTTP API**
  (`POST https://api.brevo.com/v3/smtp/email`) using `BREVO_API_KEY` + verified `BREVO_FROM_EMAIL`.
- Brevo SMTP relay settings are also available (`smtp-relay.brevo.com:587`, STARTTLS, SMTP login + SMTP key) for
  environments that prefer SMTP; the app does not implement SMTP itself (serverless-friendly HTTP API preferred).
- The app needs: multiple recipients per alert, branded HTML + plain-text fallback, preview/dry-run + honest
  "simulated" mode, per-message logs/status, retries/idempotency, no unsubscribe footer on operational mail, and
  a sender domain that is isolated from cold-outreach reputation.
- Today each product would re-implement provider keys, templates, retries, logging and bounce handling separately.
  Routing all operational mail through Midas would centralise deliverability, DNS/domain health, provider failover
  (Mailgun/Resend/SMTP/**Brevo**), logs and webhooks — and gives every other project/team the same capability.

### Current Midas capabilities that this builds on (audited)

| Area | What exists today | Reusable? |
| --- | --- | --- |
| Event engine | `POST /api/events/track` + `EventTriggerRule` (`SEND_TRANSACTIONAL`, `ENROLL_CAMPAIGN`, `SUBSCRIBE_GONG`) with conditions, delay (`PendingEventDispatch`), `{{event.x}}` interpolation, brand envelope styles | Partially — single recipient, rule-bound template, no log/retry/preview |
| Email sending | `emailService.sendEmailNow` + `espRouter` (Mailgun, Resend, Custom SMTP via encrypted nodemailer config); tracking pixel/click instrumentation; `disableTracking` for auth OTP | Missing Brevo; internal APIs tied to user/domain models |
| Sending identity | `Domain` (DNS/DKIM/SPF/MX/BIMI/bounce/complaint circuit breaker, ESP config encrypted) + `Sender` (localPart, display name, daily limit, quota) | Good foundation; needs Brevo fields + explicit sender selection per request |
| Templates | `emailTemplate.service` brand envelope (`card`/`editorial`/`minimal`/`plain`), personalisation/spintax, artifacts; no saved transactional templates/versions/preview API | Extend with persisted templates |
| Delivery records | `OutboundEmail` (campaign/lead-centric), `PendingEmail`/`NewsletterQueueItem`, `BehavioralEvent`, `PendingEventDispatch`; no generic transactional message log with status/provider id | New `TransactionalMessage` (or generalized message log) |
| Webhooks / events | Signed webhook subscriptions + `docs/EVENTS.md` (14 events, incl. `email.delivered` keyed to outbound/sequence/newsletter). No `transactional.*` or generic bounce/complaint/failed events | Extend event catalogue + emitter |
| Teams / tenancy | Resources are owned per `User`; campaign collaborators (`CampaignMember`, roles); API keys have scopes (`campaigns:*`, `leads:*`, `events:*`, `town_crier:*`, `inbox:*`, `domains:*`, integrations, etc.); plan tiers (SCOUT 2,000 / CHIEF 15,000 / SYNDICATE 100,000 emails per month) | Needs workspace/project scoping for cross-app teams |
| Auth/platform mail | Internal `authEmailHook.service` / `sendPlatformEmail` (Mailgun env only, plain wrapper, no logs) | Internal only; not exposed or provider-agnostic |
| Plans/quotas | `planGuardService.recordEmailSent` / `isOverMonthlyEmailLimit`; sender daily limits; fail-closed cron locks, bounded 5-send sweep | Reuse metering; add per-class visibility |

### Gaps this spec closes

| # | Gap | Impact |
| --- | --- | --- |
| 1 | No Brevo provider (API or SMTP relay) with webhook ingestion | Jay's Bistro's Brevo account cannot be used as a Midas ESP; no bounce/complaint telemetry |
| 2 | No first-class transactional send endpoint with per-message subject/body or template, multiple recipients, reply-to, metadata | Alerts require pre-creating rules and single-recipient calls; no preview/dry-run |
| 3 | No transactional message log/status/provider id/retry | "Send test alert" cannot show honest simulated/live status; failures invisible; no audit |
| 4 | Suppression policy treats all mail alike (`isEmailBlocked(..., 'all')` + marketing unsubscribes block event sends) | Operational alerts to staff can be wrongly blocked by a marketing unsubscribe; bounce/complaint rules differ by class |
| 5 | No persisted templates/preview/versioning for operational copy | Each consumer hard-codes HTML/subjects; hard to keep branding consistent |
| 6 | No workspace/project/team layer for shared domains, templates, keys and logs | Multiple apps/teams cannot share one Midas account without sharing a user login/API key |
| 7 | Transactional traffic is mixed into campaign/outbound metrics and monthly quota with no breakdown | Cold-outreach pause/circuit breaker could block alerts; usage is opaque |
| 8 | API key scopes have no `transactional:*`; MCP/SDK have no transactional tools | Apps cannot use least-privilege keys; agent workflows cannot send/read transactional mail |
| 9 | No recipient groups/aliases | Every app must resolve "managers/supervisors/kitchen" recipients itself (fine initially, reusable win later) |

---

## 3. Goals & non-goals

### Goals

- **G1 — Brevo as a first-class ESP:** BYO Brevo API key and/or SMTP relay per workspace/domain, sender verification,
  send-test, provider message-id capture, and webhook ingestion for delivered/bounce/complaint events.
- **G2 — One-call transactional send:** immediate or queued send with template slug + variables or inline content,
  multiple explicit recipients, reply-to, metadata, idempotency, dry-run/preview, and an honest simulated mode.
- **G3 — Reusable templates:** workspace-owned templates with variables, branding/layout, versioning, preview,
  test-send; seeded examples for common app alerts.
- **G4 — Observable delivery:** persisted message log with statuses, provider id, errors, retries/backoff, webhooks
  (`transactional.*` or existing `email.*` with `messageType: "transactional"`), queryable via API/dashboard/MCP/SDK.
- **G5 — Safe multi-team reuse:** workspaces + projects + scoped API keys + team roles; domains, senders, templates,
  recipient groups, logs and quotas are workspace-scoped; nothing leaks across workspaces/projects.
- **G6 — Deliverability isolation:** transactional/operational mail is classified separately from cold/nurture/
  marketing, has its own reputation view/quotas, can run on a dedicated sending subdomain/sender, and is not blocked
  by cold-outreach circuit breakers (unless the domain itself is hard-failed).
- **G7 — Developer experience & parity:** REST (documented in OpenAPI), `@midas-aem/client` + Python SDK methods,
  MCP tools in `server/registry/mcp.json`, generated docs/route manifest, tests.

### Non-goals

- Replacing campaigns, Town Crier newsletters, sequences, AI reply agents or the existing event automation.
- A general CDP/CRM, billing system, push/SMS gateway, or customer-support inbox.
- Bulk marketing through the transactional endpoint (hard-capped; bulk remains Campaigns/Town Crier).
- Full visual drag-and-drop email builder (simple template editor + layout styles + variables is enough).
- Storing attachments forever or building a file CDN (existing Artifacts cover links; attachments optional P2).

---

## 4. Consumers & personas

| Persona | Needs |
| --- | --- |
| **App backend developer** (Jay's Bistro, Pyro, future products) | Server-only API key; `POST /api/transactional/send` with template or inline HTML; idempotency; dry-run; logs; webhook events; typed SDK/MCP |
| **Workspace owner / operator** | Connect domain + Brevo/Mailgun/Resend/SMTP, verify sender, manage templates, invite team, view logs/delivery rates, rotate keys |
| **Team member (developer/viewer)** | Scoped key with `transactional:send` / `transactional:read`; can't alter domains or delete templates unless admin |
| **Agent (MCP)** | List/preview templates and send dry-run; send live only with an explicit scope + approval safety consistent with existing MCP write-tool rules |
| **End recipient** | Clear, branded, plain-text-friendly email; no marketing unsubscribe on transactional notices; replies go to a real reply-to |

---

## 5. Requirements

Priorities: **P0 = required for launch**, **P1 = strongly desired/next**, **P2 = later**. Every requirement has an ID
for traceability.

### A. Brevo ESP provider (`TXN-ESP-*`)

- **TXN-ESP-01 (P0) — Brevo API provider.** Add `espProvider: "brevo"` to the ESP router with an HTTP implementation
  against `POST https://api.brevo.com/v3/smtp/email` (`api-key` header, JSON body with `sender`, `to`, `cc`/`bcc`
  where allowed, `replyTo`, `subject`, `htmlContent`, `textContent`, optional `headers`/`tags`/`params`). Map the
  returned `messageId` into `providerMessageId`.
- **TXN-ESP-02 (P0) — Encrypted credentials.** Store Brevo credentials encrypted with the existing keyring envelope
  (`v1:`/`ENCRYPTION_KEYS`): API key, optional SMTP relay config (host `smtp-relay.brevo.com`, port `587` STARTTLS,
  login, SMTP key). Never log/return secrets; never expose to browser keys (`midas_pk_` rejected).
- **TXN-ESP-03 (P0) — Sender/domain verification.** Allow choosing a Brevo sender / verifying the sending domain via
  Brevo (`/v3/senders`, domain authentication), storing verification state; block sends from unverified from-addresses
  with an actionable error; expose `send-test` to the caller/owner address.
- **TXN-ESP-04 (P0) — Brevo webhooks.** Ingest Brevo transactional webhook events (`delivered`, `hard_bounce`,
  `soft_bounce`, `blocked`, `invalid_email`, `complaint`, `opened`/`clicked` only when tracking is enabled) with
  signature/token verification; update message statuses, domain bounce/complaint counters and circuit-breaker stats;
  dedupe via existing `ProcessedWebhookEvent` mechanism.
- **TXN-ESP-05 (P1) — Provider parity.** Keep Mailgun/Resend/Custom SMTP working; Brevo can be used for any message
  class (transactional, sequence, newsletter) with the same domain/sender model; normalise provider errors into a
  stable error taxonomy (`auth_failed`, `sender_not_verified`, `rate_limited`, `recipient_rejected`, `provider_error`,
  `timeout`).
- **TXN-ESP-06 (P2) — Brevo SMTP relay fallback.** If only SMTP credentials are configured, the SMTP provider can
  send through Brevo relay (STARTTLS 587) with the same template/envelope/tracking rules and log parity.

### B. Transactional send API (`TXN-API-*`)

- **TXN-API-01 (P0) — Endpoint.** `POST /api/transactional/send` authenticated with `Authorization: Bearer
  midas_live_…` (server-side only; browser publishable keys rejected) and scope `transactional:send`. Accepts:

  ```jsonc
  {
    "to": ["ops@example.com", "owner@example.com"],   // 1–20 explicit recipients; also accepts a single string
    "cc": ["…"], "bcc": ["…"],                         // optional, total <= 20
    "template": "shopping-request",                     // slug (workspace-scoped) — OR inline subject/html/text
    "variables": { "item": "Fresh tomatoes", "quantity": 5, "unit": "kg", "urgent": true,
                   "requestedBy": "Bala Musa", "note": "Ripe, for stew",
                   "link": "https://jays-bistro.vercel.app/merchant?tab=shopping" },
    "subject": "…", "html": "…", "text": "…",           // only when no template is used
    "from": { "email": "alerts@jaysbistro.example", "name": "Jay's Bistro" }, // optional; else project default sender
    "replyTo": "kitchen@jaysbistro.example",
    "category": "operational",                          // transactional | operational | marketing (default operational)
    "correlationId": "shopping/req_123",                // optional caller idempotency/dedupe aid
    "metadata": { "source": "jays-bistro", "refType": "shopping_request" },
    "idempotencyKey": "shopping.req_123.created",      // optional; same as Idempotency-Key header
    "dryRun": false,                                    // true = render + validate only, no provider call
    "simulate": false                                   // true = record as simulated (no provider call) when unconfigured/test mode
  }
  ```

  Response `200`/`201`/`202`:

  ```jsonc
  {
    "id": "txm_…",
    "status": "sent",                     // queued | sent | simulated | dry_run | duplicate | failed | suppressed
    "idempotencyKey": "shopping.req_123.created",
    "provider": "brevo",
    "providerMessageId": "<2026…@smtp-relay.brevo.com>",
    "recipients": ["ops@example.com", "owner@example.com"],
    "template": { "slug": "shopping-request", "version": 3 },
    "correlationId": "shopping/req_123",
    "dryRun": { "subject": "…", "html": "…", "text": "…" }   // only when dryRun=true
  }
  ```

- **TXN-API-02 (P0) — Validation.** Reject invalid/role-injection emails, CR/LF in headers/subjects/addresses,
  oversized bodies (≤ 256 KB per request), missing template variables, unknown template/sender, unverified domain,
  > 20 total recipients, or `category: "marketing"` payloads that bypass unsubscribe/compliance. Return field-level
  422 errors using the unified error envelope.
- **TXN-API-03 (P0) — Idempotency.** Support `Idempotency-Key` header (or body `idempotencyKey`), unique per
  workspace + key, retained ≥ 24h. Replaying returns the original message id/result (HTTP 200 with
  `status: "duplicate"` or original) and never double-sends — including under concurrent retries.
- **TXN-API-04 (P0) — Honest dry-run / simulated mode.** `dryRun: true` renders the exact subject/HTML/text, runs
  suppression/domain checks, returns warnings and `status: "dry_run"`, and makes **no** provider call. When the
  workspace has no active provider/domain, `simulate: true` records a `simulated` message with the rendered preview
  and returns it (so apps like Jay's Bistro can render "what would be sent" previews and test alerts before connecting
  Brevo). Never pretend a simulated send was delivered.
- **TXN-API-05 (P0) — Recipient semantics.** All recipients receive individual messages (no shared To header unless
  `bcc`/`cc` explicitly requested) so internal alerts don't expose staff addresses; auto-dedupe by lowercase email.
  Return per-recipient status in the message log.
- **TXN-API-06 (P1) — Direct vs queued delivery.** Attempt immediate provider send for latency (target p95 < 2 s
  when provider is healthy); if the provider times out/5xx, persist/queue with bounded retries instead of losing the
  alert. Honor Midas invariants: no unbounded bulk loops; queue claims via `FOR UPDATE SKIP LOCKED`/CronLock; never
  block the API on a long retry. API returns `202 { status: "queued" }` when deferred.
- **TXN-API-07 (P1) — Convenience single-shot test endpoint.** `POST /api/transactional/send-test` (scope
  `transactional:send`) that sends a template/sample to the caller's own verified account email (or an explicitly
  allowed test recipient), mirroring the safety of the existing Sandbox guardrail.
- **TXN-API-08 (P2) — Attachments.** Optional `attachments` using existing Artifacts/signed URLs + SSRF guard + size
  caps (transactional attachments off by default; marketing restrictions unchanged).

### C. Templates & preview (`TXN-TPL-*`)

- **TXN-TPL-01 (P0) — Persisted templates.** CRUD at `GET/POST/PATCH/DELETE /api/transactional/templates`
  (scopes `transactional:read` / `templates:write` or `transactional:write`). Fields: `slug` (workspace-unique),
  `name`, `description`, `subject`, `htmlBody`, `textBody?`, `layout` (`card|editorial|minimal|plain` or `inherit`),
  `variables` schema (`[{ key, type: string|number|boolean|url|list, required, sample, description }]`),
  `fromName?`, `replyTo?`, `category`, `isActive`, `version` (increment on edit; keep previous versions or immutable
  version snapshots so in-flight/retried sends remain reproducible).
- **TXN-TPL-02 (P0) — Safe rendering.** HTML-escape variables by default; support URL-only variables with safe
  `http(s)` validation; support simple list rendering (`{{#each items}}…{{/each}}`) and conditionals
  (`{{#if urgent}}…{{/if}}`) OR explicitly document a safe subset. Never allow untrusted variables to inject HTML.
  Reuse existing brand envelope for header/logo/color/footer (company name, physical address for marketing only).
- **TXN-TPL-03 (P0) — Preview & test-send.** `POST /api/transactional/templates/:slug/preview` renders subject,
  HTML and plain text (auto-generated from HTML when `textBody` absent) with sample or caller variables + warnings
  for unresolved variables/links; `POST …/send-test` sends to the caller account email. Dashboard shows desktop/mobile
  preview. This powers Jay's Bistro's "Send test alert" preview and staff-feedback previews.
- **TXN-TPL-04 (P1) — Seed/example templates.** Provide starter templates (editable copies per workspace) for common
  app notifications: `internal-alert` (key/value details + CTA), `feedback-notice`, `fine-notice`,
  `account-notice`/`welcome`, `daily-summary`; seeded only on request/onboarding, not forced.
- **TXN-TPL-05 (P1) — Branding profiles.** Workspace/project-level brand identity (`name`, `logoUrl`, `brandColorHex`,
  `brandInitials`, `footerText`, optional `address`) shared by templates; per-template layout override. Reuse
  `emailTemplate.service` styles, ensure light/dark client compatibility and plain-text parity.

### D. Delivery log, statuses, retries, webhooks (`TXN-DEL-*`)

- **TXN-DEL-01 (P0) — Message log.** Persist every transactional attempt (including dry-run/simulated/duplicate
  where useful) with: id, workspaceId, projectId?, API key id, template slug/version, category, recipients (to/cc/bcc),
  subject, status (`QUEUED|SENDING|SENT|DELIVERED|DELIVERED?`, `BOUNCED`, `COMPLAINED`, `FAILED`, `SUPPRESSED`,
  `DRY_RUN`, `SIMULATED`), provider, providerMessageId, attempts, lastError (sanitised), idempotencyKey, correlationId,
  metadata, timestamps (createdAt, sentAt, deliveredAt, failedAt). Do not store full sensitive message bodies beyond
  a configurable retention window unless a workspace opts in;
  allow listing/querying via API/dashboard.
- **TXN-DEL-02 (P0) — Query API.** `GET /api/transactional/logs?status=&to=&template=&correlationId=&from=&to=&limit=&cursor=`
  (scope `transactional:read`, workspace-scoped) and `GET /api/transactional/logs/:id` with safe redaction of other
  workspaces; include summary counts (sent/delivered/bounced/complained/failed/suppressed/simulated).
- **TXN-DEL-03 (P0) — Retry policy.** Transient errors (network timeout, 429, 5xx) retried with bounded exponential
  backoff (e.g., 3 attempts) using durable queue + idempotency; permanent errors (4xx validation/auth/sender) fail
  immediately with taxonomy code; retries must not duplicate delivered messages where provider idempotency is
  unavailable — persist attempt/providerMessageId before retrying when possible and document semantics.
  Manual `POST /api/transactional/logs/:id/retry` (scope `transactional:send`) for failed messages, respecting
  suppression checks.
- **TXN-DEL-04 (P0) — Webhook events.** Extend the event catalogue (generated docs/registry) with:
  `transactional.sent`, `transactional.delivered`, `transactional.bounced`, `transactional.complained`,
  `transactional.failed`, `transactional.suppressed`. Payload includes `messageId`, `recipient`, `templateSlug`,
  `category`, `provider`, `providerMessageId`, `correlationId`, `metadata`, `occurredAt`, `error?`. Reuse signed
  webhook subscriptions, retries and delivery logs. (Alternatively extend `email.delivered` etc. with
  `messageType: "transactional"`, but dedicated events must be unambiguous and documented.)
- **TXN-DEL-05 (P1) — Dashboard telemetry.** Separate transactional metrics (volume, delivered/bounced/complained,
  failure reasons, retries) from cold/newsletter metrics on the deliverability/domain pages; alert workspace owners
  on failure spikes.
- **TXN-DEL-06 (P2) — Inbound replies.** Optional forwarding/parsing of replies for a template/workspace into the
  existing Inbox or a webhook (`transactional.replied`), with the same IMAP/reply infrastructure if configured.

### E. Workspaces, projects, API keys & teams (`TXN-WS-*`)

- **TXN-WS-01 (P0) — Workspace + project model.** Introduce (or minimally expose) a workspace/team layer that owns
  domains, senders, brand settings, templates, recipient groups, transactional logs and API keys; a workspace can
  contain multiple projects/apps (e.g., `jays-bistro`, `pyro`) so each app gets isolated keys, default sender,
  template namespace, logs and usage. Existing single-user accounts auto-map to a personal workspace with a default
  project (backward-compatible migration).
- **TXN-WS-02 (P0) — Scoped API keys.** New scopes: `transactional:read`, `transactional:send`,
  `templates:read`, `templates:write`, `transactional:admin` (domains/senders/groups maybe reuse `domains:write`).
  Keys are server-only `midas_live_…` (reject `midas_pk_`), hashed at rest as today, optional per-key
  `allowedFromDomains`/default sender/project binding, last-used metadata and rotation/revocation. A key in project A
  cannot read/send/log with project B's templates/domains/messages.
- **TXN-WS-03 (P0) — Team roles.** Workspace owners/admins manage domains, senders, templates, keys and members;
  developers can send and read logs; viewers read logs/templates. Keep campaign collaborators intact. Audit-log
  administrative actions (domain/key/template/role changes).
- **TXN-WS-04 (P1) — Environment separation.** Optional `environment: "development" | "production"` or separate test
  keys; test keys can only dry-run/test-send to the caller's own address (similar to Sandbox guardrail) and never
  email real recipients.
- **TXN-WS-05 (P1) — Workspace-level recipient groups.** CRUD `GET/POST/PATCH/DELETE /api/transactional/groups`
  (`slug`, `name`, `emails[]`/members with optional labels, `active`); send API accepts `to: ["@managers"]` or
  `groups: ["managers"]`, resolved server-side with dedupe and validation (never leaks group members in responses to
  senders without `transactional:read`). Jay's Bistro could later move its "managers", "supervisors", "kitchen"
  routing lists here.

### F. Suppression, compliance & security (`TXN-SEC-*`)

- **TXN-SEC-01 (P0) — Class-aware suppression.** Define message classes:
  - `transactional` (user-triggered/account-critical, e.g., OTP, fine notice) and `operational` (internal alerts,
    customer-service notices): **not** marketing; no unsubscribe link/footer required; do not suppress solely because
    the address unsubscribed from marketing; **must** honor hard-bounce/complaint/invalid-address suppression and
    workspace blocklist entries flagged `all`.
  - `marketing`/`newsletter`/cold: existing unsubscribe + full suppression rules remain unchanged.
  `POST /api/transactional/send` with `category: "marketing"` must require compliance fields/templates or return a
  clear error directing to Campaigns/Town Crier. Default category = `operational`.
- **TXN-SEC-02 (P0) — Header/input injection & XSS.** Reject CR/LF in header fields; validate `from` against verified
  domains/senders; sanitize template HTML or restrict raw HTML to template authors; escape variables; validate URLs
  as http(s); do not auto-link untrusted text in a way that bypasses tracking/escaping (transactional should default
  **off** open/click tracking — see TXN-SEC-03).
- **TXN-SEC-03 (P0) — Privacy defaults for transactional.** Default `disableTracking: true` (no open pixel/link
  rewriting) for transactional/operational mail; optional workspace opt-in for click tracking with documented
  privacy note. Never wrap OTP/auth/operational CTA links in tracking redirects unless explicitly enabled.
- **TXN-SEC-04 (P0) — Rate limits & abuse guards.** Per-workspace and per-key burst/rate limits (e.g., configurable,
  fail-closed where infra configured), max 20 recipients/message, max body size, no bulk sends through the
  transactional endpoint; `midas_pk_` keys cannot call it; API keys can be restricted to sender domains; log/alert
  on anomalies; respect plan quotas (`planGuardService.recordEmailSent` with class breakdown, admin bypass).
- **TXN-SEC-05 (P0) — Secret handling & SSRF.** Encrypt Brevo keys/SMTP passwords with the keyring; redact secrets
  in logs/errors; validate any remote logo/attachment URL with SSRF guard; never return credentials in GET responses.
- **TXN-SEC-06 (P1) — Data retention & deletion.** Workspace-configurable retention for message logs/bodies
  (default conservative), delete/anonymise endpoint for compliance; redact recipient addresses in logs for
  non-admin roles if required.

### G. Plans, quotas & deliverability isolation (`TXN-PLAN-*`)

- **TXN-PLAN-01 (P0) — Usage breakdown.** Meter transactional/operational sends separately in usage responses and
  dashboard; transactional sends still count toward plan monthly emails (or a clearly documented sub-allowance) with
  visible counters and near-limit warnings. Do not silently drop an alert: near/over limit returns a clear 402/429
  error code (`monthly_email_limit`) that callers can log/surface.
- **TXN-PLAN-02 (P1) — Reputation isolation.** Do not let a cold-outreach circuit breaker pause transactional sends
  on the same domain unless the domain itself is hard-failed (auth/DNS/bounce-critical); conversely, pause cold
  sends if the shared domain's bounce/complaint rate crosses thresholds, with separate metrics per class. Recommend
  a dedicated transactional subdomain/sender in docs and allow per-class domain/sender selection.
- **TXN-PLAN-03 (P2) — Plan entitlements.** Define limits for transactional templates, recipient groups, log
  retention and log query pagination per tier (SCOUT/CHIEF/SYNDICATE), with admin bypass.

### H. Dashboard, MCP, SDK, docs (`TXN-DX-*`)

- **TXN-DX-01 (P0) — REST + OpenAPI.** Document all endpoints in `docs/openapi.json` / Developer Docs, include
  scopes, examples, error codes, idempotency and dry-run semantics; update `server/registry/routes.json` via existing
  route manifest tooling.
- **TXN-DX-02 (P0) — SDK parity.** `@midas-aem/client`: `midas.transactional.send/preview/logs/templates` methods;
  Python SDK `midas-aem` parity; typed responses; server-only key usage documented.
- **TXN-DX-03 (P0) — MCP tools.** Add to `server/registry/mcp.json` and regenerate docs:
  `midas_send_transactional_email` (write; `transactional:send`; dry-run friendly / approval-consistent with MCP
  write-tool safety), `midas_preview_transactional_template`, `midas_list_transactional_logs`,
  `midas_list_email_templates` (read). Keep least-privilege scopes and no publishable-key access.
- **TXN-DX-04 (P1) — Dashboard UI.** Add Settings/Deliverability section: Transactional (Templates list + editor +
  preview/test-send; Logs table with status filters/detail/retry; Recipient groups; Brevo/ESP connect + sender
  verification + webhook URL/test). Follow Midas design system, 44px targets, accessible states, jargon scan.
- **TXN-DX-05 (P1) — Generated docs & changelog.** `npm run docs:generate`, version/route manifest checks,
  `CHANGELOG.md` entry; keep existing pre-merge gates green (`verify`, `build`, `test:smoke`, `migrations:check`,
  `changelog:check`, `docs:check`).

---

## 6. Data model proposal (additive)

```prisma
// Workspace/team layer (new; existing users map to a personal workspace + default project)
model Workspace { id, name, ownerId, createdAt, updatedAt, members WorkspaceMember[], projects Project[], ... }
model WorkspaceMember { id, workspaceId, userId, role ('OWNER'|'ADMIN'|'DEVELOPER'|'VIEWER'), createdAt }
model Project { id, workspaceId, name, slug, defaultSenderId?, defaultBrandJson?, allowedFromDomains String[], ... }

// Brevo additions on Domain (encrypted like mailgun/resend/smtp fields)
// brevoApiKeyEncrypted String? @db.Text
// brevoWebhookTokenEncrypted String? @db.Text
// brevoSenderEmail String?, brevoSenderId String?, brevoVerifiedAt DateTime?
// (smtpConfigEncrypted already holds host/port/user/pass for smtp relay)

model TransactionalTemplate {
  id, workspaceId, projectId?, slug, name, description?, category,
  subject, htmlBody, textBody?, layout, fromName?, replyTo?,
  variablesJson Json, version Int @default(1), isActive Boolean @default(true),
  createdBy?, createdAt, updatedAt
  @@unique([workspaceId, slug])
}

model TransactionalMessage {
  id, workspaceId, projectId?, apiKeyId?, templateId?, templateSlug?, templateVersion?,
  category, toEmails String[], ccEmails String[], bccEmails String[],
  subject, status, provider?, providerMessageId?,
  idempotencyKey?, correlationId?, metadata Json?,
  attempts Int @default(0), lastError?, lastErrorCode?,
  createdAt, sentAt?, deliveredAt?, failedAt?, updatedAt
  @@unique([workspaceId, idempotencyKey])
  @@index([workspaceId, createdAt])
  @@index([status, createdAt])
  @@index([correlationId])
}

model RecipientGroup { id, workspaceId, slug, name, emails String[], active Boolean @default(true), ... @@unique([workspaceId, slug]) }
// optional: BrevoWebhookEvent / reuse ProcessedWebhookEvent; EventTriggerRule preserved for automation
```

Add idempotent SQL migration under `prisma/migrations/…` per Law 8; keep all existing tables untouched.

---

## 7. Jay's Bistro integration examples (acceptance-shaped)

### 7.1 Shopping request alert → managers + Jay (template `shopping-request`)

```json
{
  "to": ["manager@jaysbistro.example", "jay@jaysbistro.example"],
  "template": "shopping-request",
  "category": "operational",
  "idempotencyKey": "shopping.req_8f2.created",
  "correlationId": "shopping/req_8f2",
  "variables": {
    "urgent": true,
    "item": "Cooking gas refill",
    "quantity": 1,
    "unit": "bottle",
    "requestedBy": "Bala Musa",
    "note": "Kitchen 15kg cylinder",
    "link": "https://jays-bistro.vercel.app/merchant?tab=shopping"
  }
}
```

Subject example: `[Urgent] Shopping request: Cooking gas refill`. Rendered body: item/qty/note/requester + CTA
"Open the shopping list"; plain-text equivalent auto-generated.

### 7.2 Staff feedback notice → supervisor (template `feedback-notice`)

```json
{
  "to": ["grace@jaysbistro.example"],
  "template": "feedback-notice",
  "category": "operational",
  "idempotencyKey": "staff_feedback.fb_123",
  "variables": {
    "staffName": "Bala Musa",
    "kind": "complaint",
    "rating": 2,
    "message": "Waited 20 minutes at the counter…",
    "customerName": "Ada Obi",
    "customerContact": "0803 000 1111",
    "link": "https://jays-bistro.vercel.app/merchant?tab=team"
  }
}
```

### 7.3 Staff fine notice → staff member (template `fine-notice`)

```json
{
  "to": ["bala@jaysbistro.example"],
  "template": "fine-notice",
  "category": "transactional",
  "idempotencyKey": "staff_fine.fine_123",
  "variables": { "name": "Bala Musa", "amount": 5000, "reason": "Late resumption", "date": "2026-12-31", "link": "https://jays-bistro.vercel.app/merchant?tab=profile" }
}
```

### 7.4 Paid order / test alert → kitchen recipients (template `order-alert`)

```json
{
  "to": ["kitchen@jaysbistro.example"],
  "template": "order-alert",
  "category": "operational",
  "dryRun": false,
  "simulate": false,
  "idempotencyKey": "order.JB-ABC12.paid",
  "variables": { "orderCode": "JB-ABC12", "customer": "Ada Obi", "items": "2× Party Jollof Rice, 1× Chicken Wings", "total": "₦4,000", "link": "https://jays-bistro.vercel.app/merchant?tab=orders" }
}
```

Dry-run response returns the rendered `subject/html/text` for the "Send test alert" preview UI and creates no
provider call; when Brevo is not configured yet, `simulate: true` returns `status: "simulated"` with
`emailStatus: "skipped"` semantics matching Jay's Bistro's current honest preview behaviour.

---

## 8. Non-functional requirements

- **Latency:** healthy-provider synchronous send response p95 ≤ 2 s; dry-run/preview p95 ≤ 300 ms. Slow provider →
  durable queue + `202`; no request hangs past existing timeout guards.
- **Reliability:** idempotent writes; bounded retries; durable logs; webhook delivery retries via existing dispatcher;
  no lost alerts on serverless cold starts; atomic claims (`FOR UPDATE SKIP LOCKED`/CronLock) for queued work.
- **Isolation:** strict workspace/project scoping on every query/mutation; cross-tenant access returns 404 (not 403
  leak); API keys scoped and revocable; `midas_pk_` rejected for all transactional/template/log routes.
- **Compatibility:** existing `events`, campaigns, Town Crier, inbox, domain/sender, billing and auth flows unchanged;
  existing single-user deployments continue working with auto-created personal workspace/default project.
- **Observability:** structured logs with `requestId`, workspace/message ids, provider error codes; metrics per class;
  no secrets/PII in logs; admin audit trail for domain/key/template/member changes.
- **Testing:** unit (rendering, validation, suppression, idempotency), integration with mocked Brevo API/webhooks,
  Postgres integration for races, SQL migration replay checks, Playwright dashboard flows, and a live harness stage
  (`test:live`) that performs a dry-run and (opt-in) Brevo send-test to the owner address only.
- **Security review:** injection/XSS/SSRF, header injection, cross-tenant isolation, rate-limit fail-closed behavior,
  secret encryption, no open redirects via tracked links, replay protection for webhooks.

---

## 9. Acceptance criteria

- [ ] A workspace can connect Brevo (API key and/or SMTP relay), verify a sender/domain, and pass `send-test`.
- [ ] `POST /api/transactional/send` with a template + variables sends to 1–20 recipients (deduped, individual
  messages), returns message id/status/provider id, and is reproducible via dry-run.
- [ ] Template CRUD, versioning, preview (subject/HTML/text), and send-test work through API, dashboard, SDK and MCP.
- [ ] Retrying the same `Idempotency-Key` (sequential or concurrent) never duplicates a send and returns the same
  message reference.
- [ ] Suppression: hard bounce/complaint blocks all classes; marketing unsubscribe/blocklist does **not** block
  `transactional`/`operational` mail; `category: "marketing"` is rejected or routed through compliance.
- [ ] Delivery log records dry-run, simulated, queued, sent, delivered, bounced, complained, failed and suppressed
  states with filterable query API and webhook events (`transactional.*`).
- [ ] Transient failures retry with backoff; permanent failures surface stable error codes; manual retry works.
- [ ] A key in Project A cannot read/send using Project B's templates, domains, logs or recipient groups; keys can be
  limited to `transactional:send` without read/template-write access; `midas_pk_` keys are rejected.
- [ ] Jay's Bistro can route all four example alerts (shopping, feedback, fine, paid-order/test alert) through one
  workspace/project using Brevo with branded templates, previews and logs; switching from direct Brevo requires only
  env/config + template setup, not app rewrites.
- [ ] Pyro (or a second project/team) can use the same Midas account with an isolated project/key, separate sender
  and templates, and cannot see Jay's Bistro's logs or templates.
- [ ] Documentation/openapi/registry/SDK/Python/MCP updated; Midas pre-merge gates (`verify`, `build`, `test:smoke`,
  `migrations:check`, `docs:check`, `changelog:check`) pass; no regression to campaigns/newsletters/events.

---

## 10. Open questions / decisions for Midas team

1. **Brevo credential ownership:** per-workspace BYO Brevo key (preferred for Jay's Bistro) vs platform-managed Brevo
   account with shared sender? Spec supports BYO; confirm whether platform-level env fallback is desired.
2. **Workspace migration:** is a full `Workspace` model acceptable, or should transactional email initially be scoped
   per `User` with a lightweight `Project`/API-key label? (Requirement TXN-WS-01 prefers workspace; migration must
   auto-map existing users.)
3. **Transactional bypass of marketing suppression:** confirm policy in TXN-SEC-01 (hard bounce/complaint still
   blocked, marketing unsubscribe does not block operational alerts).
4. **Tracking defaults:** confirm transactional defaults to `disableTracking: true` (recommended for privacy/OTP and
   preserves direct links; click/open analytics optional opt-in).
5. **Quota model:** transactional emails share monthly email quota with campaigns or get a separate sub-allowance?
   (Spec requires visibility and explicit over-limit errors either way.)
6. **Template engine scope:** whether to support structured blocks/loops or keep a safe variable + `{{#each}}` /
   `{{#if}}` subset (Jay's Bistro needs variables, CTA links and optional list of items only).
7. **Provider idempotency semantics:** Brevo API does not advertise a client idempotency header; confirm we persist
   our own idempotency + attempt log and avoid retrying once a provider message id is known (at-most-once after
   acceptance; at-least-once before) — document semantics for callers.
8. **Reply handling:** is inbound reply capture needed for V1, or can replies go to a configured `replyTo` mailbox
   (Jay's Bistro uses a monitored kitchen/supervisor address today)?

---

## 11. Rollout plan (additive, non-breaking)

1. Schema migration (workspace/project + templates/messages/groups + Brevo columns) with idempotent SQL and baseline
   checks; existing rows untouched.
2. Brevo provider + domain/sender verification + webhooks behind workspace flag; existing ESP providers unchanged.
3. Transactional send/template/log/group APIs + scopes + MCP/SDK/docs; default off for keys without new scopes.
4. Dashboard section + seed templates; usage breakdown + class-aware suppression/circuit breaker.
5. Jay's Bistro switches its `api/_lib/email.js` client to Midas transactional API with Brevo connected; keeps
   direct Brevo fallback until Midas is verified live, then removes duplication.

---

*This document is the authoritative requirements breakdown for `MIDAS-TXN-001`; the request summary lives in
`FEATURE_INTENT.md` (Request 2).*


---

# FEATURE_SPEC.md (Part B) — `MIDAS-NEWS-001`: Food E-Commerce Newsletter Merchandising, Media Library & AI Content Engine

> **Spec tag:** `MIDAS-NEWS-001`
> **Status:** Proposed — requested via `FEATURE_INTENT.md` (Request 3)
> **Requester:** Jay's Bistro platform (React + Vercel Functions ordering platform, live Midas Gong `jays-bistro-insider`)
> **Intended consumers:** Jay's Bistro now; other food, hospitality, grocery, bakery, CPG and catalog-driven teams later
> **Platform audited:** Midas `v3.4` (`prisma/schema.prisma`, `server/routes/public/townCrier.public.routes.ts`, `server/services/imageGeneration.service.ts`, `server/services/skills.service.ts`, `server/services/contentStudio.service.ts`, `server/services/artifact.service.ts`, `server/registry/mcp.json`)

---

## 1. Summary

Midas already manages **Gong** newsletter channels, subscriber consent, welcome emails, broadcasts, public archives,
artifacts and AI text/image generation. What it lacks is the **merchandising layer for catalog businesses**: knowing
the menu/products and their photos, choosing what to promote, picking or generating the right images, assembling a
structured conversion-optimized issue, and learning from clicks/orders.

This spec requests an additive capability — **Midas Merchandising Newsletters** — that:

1. syncs a **product catalog** (Jay's Bistro menu; generic products later) and a **media library** of approved
   photos/artifacts,
2. adds an **AI merchandising planner** that decides featured items, content form, section order, subject/preheader
   and image strategy from business signals,
3. extends image generation to **food lifestyle scenes** (including models/hands interacting with dishes) under a
   safe-people, brand-style and consent policy, with deterministic provenance/alt text,
4. renders newsletters from a **structured block schema** with multiple inline images/attachments, dish cards,
   prices, offer banners and tracked CTAs, and
5. closes the loop with **tracked links and conversion attribution** so future plans promote what converts.

The Gong and app-side opt-in are already live for Jay's Bistro; this spec is only the content/merchandising engine.

---

## 2. Why — Jay's Bistro's concrete needs and current state

| Area | Today | Needed |
| --- | --- | --- |
| Gong | `jays-bistro-insider` created via API; welcome email, weekly cadence, brand accent set | Promotion-ready issues with pictures and ordering CTAs |
| Opt-in | Checkbox on customer sign-in (Google/OTP) and online checkout; server calls Midas subscribe with source tags | Already done; planner issues target this Gong |
| Catalog | 64 dishes in S3 `data/menu.json` (`/api/menu`), prices/availability/free images | Catalog sync so Midas knows dishes, prices, availability, links and images |
| Images | Menu photos in public `jays-bistro-images` bucket; some dishes lack strong shots | Reuse best menu photo; generate hero/lifestyle/model images where needed |
| Content | Midas newsletter drafts are text/Markdown with one cover image | Structured blocks: hero, dish cards, offer banner, social proof, multiple images, CTA |
| Decisioning | Author picks topic manually | Planner chooses meals to promote, offer, layout, subject and image per slot |
| Learning | No click→order feedback for newsletters | UTM/deep links + order events; winning dishes/variants feed the next plan |

Constraints and context:

- Jay's Bistro storefront URLs: dish page `https://jays-bistro.vercel.app/dish/:id`, menu
  `https://jays-bistro.vercel.app/menu`; order checkout is on the same site (Paystack/WhatsApp). Prices are NGN.
- Menu JSON is public at `GET https://jays-bistro.vercel.app/api/menu` (items: id, category, name, description,
  price, image, isAvailable/isActive, tags); images resolve to the public Supabase bucket.
- Existing image generation explicitly forbids identifiable people (distant silhouettes or hands only) and brands —
  the requested lifestyle/model scenes need a new safe-people policy and consent/approval path, not a relaxation
  of the existing rule for unrelated posters.
- Subscriber emails must remain compliant (consent text recorded, unsubscribe/manage-preferences preserved,
  no promotional mail to unsubscribed/bounced recipients).

### Current Midas capabilities this builds on (audited)

| Area | Exists today | Reusable / gap |
| --- | --- | --- |
| Gong + broadcasts | `NewsletterBroadcast` (subject, slug, excerpt, SEO description, `coverImageUrl`, Markdown `body`, template styles, archive, queue, tag filter), public archive, daily metrics | Reuse; add structured blocks/media references/inline images |
| Artifacts | Smart links, adaptive templates, hosted uploads, MIME attachments for Gongs/newsletters, click events, per-entity caps | Reuse storage/security; add image roles/crops/tags and higher per-newsletter media allowance |
| Image generation | `POST /api/images/generate` — context-aware poster images (Gemini/OpenAI), styles, 5 AI credits | Reuse provider plumbing; add food lifestyle/model policy, menu-photo-aware prompts, variants, provenance |
| Content generation | Content Studio / PersonalNewsletterSkill variants (3+1+1), KB + artifacts context, voice persona, anti-slop | Reuse copy engine; add merchandising brief, catalog grounding, block-aware generation |
| Catalog | None | New: catalog source + product snapshot + availability sync |
| Attribution | Artifact clicks, Gong metrics, webhooks | Extend with tracked dish/CTA links + order conversion ingestion |

---

## 3. Goals & non-goals

### Goals

- Let a workspace connect a catalog (menu/products) and media library, then generate and send picture-rich,
  conversion-optimized newsletters from the dashboard, API, SDK or MCP with human approval.
- Make image decisions explicit and auditable: which image was chosen, whether it was reused or generated, from
  which source, why, and under what rights/style/consent.
- Support multiple content forms and channels (email, public archive page, social/WhatsApp crops) from one plan.
- Close the attribution loop so reports rank featured items, images, subject lines and CTAs by clicks and orders.
- Keep everything workspace/project-scoped and least-privilege, additive to existing Midas tables and APIs.

### Non-goals

- Replacing the Jay's Bistro storefront, checkout or menu editor; no direct price/order mutation by Midas.
- Building a full DAM (digital asset manager) with studio editing beyond crops/variants/alt-text and generation.
- Sending marketing mail to users who did not opt in; breaking transactional/operational email rules.
- Real-person likeness generation or cloning without verified consent and a release record.

---

## 4. Consumers & personas

- **Restaurant owner / marketer (Jay's Bistro):** connects menu + photos, approves a generated weekly issue,
  schedules/sends it, reads which dishes drove orders.
- **Content operator / agency:** manages several catalogs and brands in one Midas workspace with scoped keys.
- **Developer:** integrates catalog sync, subscribe (already live for Jay's Bistro), order-conversion events,
  and pulls plans/reports via REST/SDK/MCP.
- **Platform admin:** configures image providers, quotas, policy defaults and audit visibility per workspace.

---

## 5. Requirements

### A. Catalog ingestion & merchandising data (`NWS-CAT-*`)

- **NWS-CAT-01** Workspace can register a **CatalogSource** (type: `json_url` | `api` | `csv_upload` | `manual`)
  with field mapping (external id, name, category, description, price + currency, image URL/ref, availability,
  tags/dietary, deep link, optional cost/margin, optional order stats, updated_at). Sync can be scheduled or
  triggered by API/MCP; store a normalized snapshot with version/hash and `lastSyncedAt`.
- **NWS-CAT-02** For Jay's Bistro, document and support the exact mapping for `GET /api/menu` items and image URL
  resolution from the public bucket; include item id → `/dish/:id` deep link and `/menu` fallback.
- **NWS-CAT-03** Catalog snapshot exposes availability/price freshness; when generating or sending an issue,
  Midas re-checks/uses the latest snapshot and flags items unavailable or price-changed since planning (blocks
  send or requires approval, configurable).
- **NWS-CAT-04** Workspace can attach optional **MerchandisingSignals** per item/period: sales count/revenue,
  margin band, new-item flag, seasonal/weather/event tag, stock level, manual boost/suppress, promo eligibility.
  Missing signals are allowed; planner falls back to curated heuristics and history.
- **NWS-CAT-05** Support multi-catalog per workspace/project, category grouping, currency formatting per issue,
  and RTL/UTF-8 item names; invalid rows are rejected with actionable errors, never silently dropped without a
  report.

### B. Media library, artifacts & attachment model (`NWS-MED-*`)

- **NWS-MED-01** Catalog/media sync ingests approved image URLs (or uploaded files) into a workspace **MediaAsset**
  library with: source (`catalog_sync` | `upload` | `generated`), storage URL/key, MIME/size, width/height,
  checksum (dedupe), tags (dish id/category/season/campaign), alt text, caption, focal point, crops (1:1, 4:5,
  16:9, 9:16) and rights fields (`owner`, `license`, `consentRequired`, `consentStatus`, `modelReleaseId`).
- **NWS-MED-02** Newsletters can reference **multiple media/blocks inline** via a structured block schema or
  media refs (`mediaAssetId` + role: hero/inline/card/og/social) — not limited to one cover image or one MIME
  artifact per entity. Per-newsletter image count follows plan limits; plan table must expose an explicit
  newsletter media allowance higher than artifact caps (e.g. Scout supports a small multi-image issue).
- **NWS-MED-03** Existing Artifacts remain supported: an image can still be exposed as a smart link / MIME
  attachment when a workflow needs it; generated images record provider/model/prompt/credits and are saved as
  MediaAssets with provenance. External URLs are imported/validated (magic bytes/remote checks) and never hotlinked
  blindly if the source forbids it.
- **NWS-MED-04** A **quality gate** evaluates each candidate image for a slot: resolution/aspect, blur/contrast,
  subject prominence, text/watermark detection, brand-safety, stale seasonality; returns scores + reasons visible
  to the planner and human reviewer.
- **NWS-MED-05** Ops: dedupe by checksum, orphan cleanup policy, CDN-friendly URLs, responsive derivatives and
  alt-text lint; deleting/unpublishing an asset must not break already-sent archive links silently (retain or
  tombstone with policy).

### C. AI merchandising planner (`NWS-PLAN-*`)

- **NWS-PLAN-01** Given a Gong, catalog source, goal/form, audience segment, date range, offer constraints and
  optional brief, return a **NewsletterPlan**: chosen content form, featured items (with rationale, role e.g.
  hero/side/upsell/combo, price snapshot, deep link/UTM), section order, subject + preheader variants, tone/voice
  constraints, proposed CTAs, and budget/credit estimate — before generating final copy.
- **NWS-PLAN-02** Decisioning uses configurable signals with explainable reasons: sales velocity/revenue, margin
  band, new/menu-drop freshness, seasonality/events, availability, image quality availability, prior click/order
  performance, manual boosts/suppresses, and diversity rules (no repeated hero; include category mix; avoid
  promoting suppressed/sold-out items).
- **NWS-PLAN-03** Provide curated food-commerce content forms with deterministic schemas:
  `weekly_deal_digest`, `single_dish_spotlight`, `new_menu_drop`, `combo_offer`, `seasonal_campaign`,
  `win_back`, `cart_reminder`, `post_order_thank_you` (plus custom block templates). Each form defines required
  blocks, allowed image slots, offer/price rules, CTA defaults and subject patterns.
- **NWS-PLAN-04** Planner selects an **image strategy per slot**: reuse catalog photo, reuse with crop/retouch,
  reuse another approved library image, or generate new (style/aspect/model-scene intent). It outputs prompts and
  rationale; generation only runs within an approved plan/budget or on explicit request.
- **NWS-PLAN-05** Whole-plan preview/regeneration: operator can swap a featured dish, pin/replace an image, change
  form/tone/offer, or lock items; re-planning preserves locked decisions and records version history. Determinism:
  same plan inputs + seed produce reproducible previews.
- **NWS-PLAN-06** Grounding: copy must only claim real menu items, prices, availability and offers from the
  catalog/brief (anti-hallucination checks block invented dishes/prices/discounts); respect voice persona,
  anti-slop lexicon, brand style and legal/consent text.

### D. Image generation & lifestyle/model policy (`NWS-IMG-*`)

- **NWS-IMG-01** Extend the image pipeline with a **food lifestyle** generation mode separate from poster/editorial
  defaults: scenes of dishes/drinks served in context (table, restaurant, kitchen pass, hands pouring tea, steam,
  garnishing, diner cutting/portioning, model enjoying/interacting with the dish). Aspect ratios per slot;
  original menu photo used as visual reference when provided (image-to-image/reference conditioning where provider
  supports it) so the generated dish matches the real food; never misrepresent portion/content.
- **NWS-IMG-02** **Safe-people policy**: by default prefer non-identifiable framing (hands, over-the-shoulder,
  cropped faces, shallow depth); identifiable faces/models are allowed only when policy is enabled for the
  workspace and the asset carries a model-release/consent record (operator attestation or uploaded release, stored
  in MediaAsset rights fields). Never generate real person likenesses/celebrities; block minors/uniformed
  identifiable persons by default; regional/cultural sensitivity and brand-diversity controls are configurable.
- **NWS-IMG-03** **Brand style guide** per workspace/Gong: palette, photography mood, lighting, props, cuisine
  authenticity notes, forbidden elements (text/logos/watermarks as before), aspect crops. Prompt builder combines
  style guide + dish description + slot intent + aspect; outputs deterministic prompt, negative prompt, seed/
  variant metadata; provider/model selection and fallback (Gemini/OpenAI/others) with retries and honest errors.
- **NWS-IMG-04** Generation costs use AI credits (existing model; configurable per-campaign budget), never charge
  for failed/blocked generations, return hosted responsive derivatives + alt text + provenance, and support human
  approve/reject/regenerate per slot with audit trail.
- **NWS-IMG-05** Existing general image generation behavior/rules remain unchanged for non-food/lifestyle callers
  unless they opt into the new mode/policy; abuse/safety checks apply (prompt filters, provider safety errors,
  no text/logos, no medical/restricted content).

### E. Newsletter formats, block schema & rendering (`NWS-TPL-*`)

- **NWS-TPL-01** Add an additive structured **block model** for newsletter drafts: `hero`, `paragraph`, `heading`,
  `dishCard` (image, name, description, price, tags, deep link, CTA), `dishGrid` (2–6 cards), `offerBanner`
  (badge/title/terms/expiry), `ctaButton`, `imageRow`, `quote/socialProof`, `divider`, `footer/compliance`.
  Broadcasts remain backward compatible: existing Markdown `body` renders as today; structured issues can be
  serialized/previewed as Markdown/HTML and stored alongside blocks.
- **NWS-TPL-02** Renderers: email HTML (brand envelope, responsive, dark-mode safe, image alt/caption, tracked
  CTAs, unsubscribe/preferences/footer), public archive page, plain-text fallback, and social/WhatsApp crops or
  OG image from the same assets. Previews are exact and test-sendable; plain-text and HTML must never misstate
  prices/availability (rendered from the same snapshot).
- **NWS-TPL-03** Content forms in NWS-PLAN-03 map to block compositions with conversion best practices (single
  primary CTA per section, dish cards lead with photo + saving, sticky order CTA, urgency/scarcity only when
  backed by real data, deep links to `/dish/:id` and `/menu` with `utm_campaign`/item params, subject/preheader
  character budgets, spam-safe copy checks).
- **NWS-TPL-04** Scheduling, tag/segment filters and send go through the existing Gong queue/broadcast pipeline
  with consent/unsubscribe preserved; custom archive/SEO fields supported. No regression for plain-text issues.

### F. Experiments, tracking & conversion attribution (`NWS-ATTR-*`)

- **NWS-ATTR-01** Every CTA/dish link is tracked (redirect or parameterized with `utm_source=midas`,
  `utm_medium=email`, `utm_campaign`, `utm_content`/variant, item id) and mapped to the issue/variant/recipient
  without breaking the storefront URL or leaking PII; offer per-newsletter click/conversion reporting endpoints.
- **NWS-ATTR-02** **Conversion ingestion**: workspace can report order/payment events (order id, value, currency,
  items, click/attribution ref or email hash) to Midas via API/event engine/webhook; Midas attributes revenue per
  issue, dish, CTA, image variant and subject variant, with dedupe/idempotency and privacy-safe identifiers.
- **NWS-ATTR-03** Built-in experiments: subject/preheader A/B, hero image variant, featured dish, layout/CTA
  variant with deterministic split, held-out control support, and winner reporting; results feed the planner's
  performance signals for future issues (with minimum-sample safeguards, no peeking abuse).
- **NWS-ATTR-04** Jay's Bistro integration: issue links point to storefront with UTM params; the app/server
  reports paid orders back to Midas (or Midas pulls via a configurable webhook/reporting endpoint) so revenue can
  be attributed to the campaign; docs include the exact request examples.

### G. Approval, quotas, security & compliance (`NWS-OPS-*`)

- **NWS-OPS-01** Draft → reviewed/approved → scheduled/sent workflow with role permissions (planner/editor/
  approver), change history, and a hard block on sending unapproved generated images or stale/price-conflicting
  catalog items. Drafts are never auto-sent.
- **NWS-OPS-02** Plan limits & credits: explicit caps for catalogs, media assets/items per entity, generated
  images per issue/month, AI credits, and issue size; failing over budget returns clear errors and doesn't send.
- **NWS-OPS-03** Workspace/project isolation for catalogs, media, plans, experiments and analytics; scoped API keys
  (`newsletter.read`, `newsletter.plan`, `newsletter.write`, `media.write`, `catalog.sync` — exact names aligned
  with Midas scope conventions); `midas_pk_` keys cannot read workspace data; all events audited.
- **NWS-OPS-04** Compliance: opt-in still required for promotional sends; consent text/source stored; unsubscribe/
  manage-preferences every issue; suppressed/bounced/unsubscribed addresses excluded and never revived by planner
  or imports; price/offer claims traceable to catalog/brief; image rights/consent and generation provenance
  retained; privacy-safe analytics; no secrets in logs/prompts/HTML.
- **NWS-OPS-05** Reliability/performance: catalog sync/media ingestion idempotent and resumable; image generation
  async with progress/status; preview under a few seconds for cached assets; send pipeline unchanged/isolated from
  cold outreach; graceful degradation if image provider fails (use approved catalog photo or placeholder, report
  honestly, never send broken images).

### H. API, MCP, SDK, dashboard & docs (`NWS-DX-*`)

- **NWS-DX-01** REST endpoints (OpenAPI + routes registry) for catalog sources/sync, media assets/upload/generate/
  approve, plans (create/revise/preview), blocks/broadcasts create/update/preview/test-send, attribution events/
  reports, experiments; idempotency on writes; consistent error envelopes.
- **NWS-DX-02** MCP tools + SDK/Python methods for the core flows (connect catalog, sync, plan issue, generate/
  approve image, preview/send, report conversion, read performance); CLI niceties where practical.
- **NWS-DX-03** Dashboard UI: catalog connection/health, media library grid with filters/rights/alt text/crops,
  plan review screen (featured items, image slots with reasons, subject variants, previews, approval), reports;
  accessible (labels, focus, contrast) and responsive; docs/registry updated per repo laws.
- **NWS-DX-04** Tests + migrations + changelog per Midas gates; no regression to existing campaigns, transactional
  email, Town Crier subscribe/welcome/archive behavior, or campaign/artifact limits.

---

## 6. Data model proposal (additive, workspace-scoped)

Illustrative — exact naming follows Midas conventions; existing tables stay compatible.

- `CatalogSource` — id, userId/workspaceId/projectId, type (`json_url|api|csv|manual`), config (encrypted secrets
  where needed), fieldMap JSON, schedule, lastSyncedAt, status/lastError.
- `CatalogItem` — id, sourceId, externalId, name, category, description, price int, currency, imageUrl/assetId,
  deepLink, available bool, tags [], signals JSON (sales/margin/season/new/stock/manualBoost), snapshotVersion,
  updatedAt; unique (sourceId, externalId).
- `MediaAsset` — id, userId/workspaceId/projectId, gongId?, catalogItemId?, source (`catalog_sync|upload|
  generated`), url/storageKey, mime/bytes/width/height, checksum, tags [], altText, caption, focalPoint, crops JSON,
  rights JSON (`owner`, `license`, `consentRequired`, `consentStatus`, `modelReleaseId`), generation JSON
  (provider/model/prompt/seed/credits/style), status (`approved|pending|rejected`), createdBy/approvedBy/timestamps.
- `NewsletterPlan` — id, gongId, catalogSourceId?, formType, goal/audience/brief JSON, selectedItems JSON
  (itemId + role + rationale + price snapshot + link/utm), blockPlan/blockDrafts JSON, subjectVariants [],
  imagePlans JSON (slot → strategy/reasons/mediaAssetId/prompt), status (`draft|approved|scheduled|sent`),
  version, createdBy/approvedBy, cost/credits.
- `NewsletterBroadcast` extension — optional `blocks` JSON (or reuse plan reference) + `mediaRefs` JSON; existing
  `body`/`coverImageUrl` remain valid for legacy issues.
- `NewsletterExperiment` — broadcastId/planId, variable (`subject|hero|featured_item|layout|cta`), variants JSON,
  split config, status, results summary.
- `AttributionEvent` — workspace/gong/broadcast/variant/recipient/clickId, type (`click|order|refund`), item
  ids/amount/currency/orderId/emailHash, occurredAt, idempotencyKey; indexable for reports.

---

## 7. Jay's Bistro integration examples (acceptance-shaped)

### 7.1 Connect menu + photos

```http
POST /api/newsletter/catalog/sources
Authorization: Bearer midas_live_…
Content-Type: application/json

{
  "name": "Jay's Bistro menu",
  "type": "json_url",
  "url": "https://jays-bistro.vercel.app/api/menu",
  "fieldMap": {
    "externalId": "id", "name": "name", "category": "category", "description": "description",
    "price": "price", "currency": "NGN", "available": "isAvailable", "tags": "tags",
    "imageUrl": "image", "deepLink": "/dish/{id}"
  },
  "baseUrl": "https://jays-bistro.vercel.app",
  "imageBaseUrl": "https://bwdmyssblezqxqdqpxsm.supabase.co/storage/v1/object/public/jays-bistro-images/"
}
```

Expected: items + media assets imported (deduped by checksum/URL), availability/price snapshot stored, items
missing images flagged with a `needs_image` reason.

### 7.2 Generate a weekly issue

```http
POST /api/newsletter/plans
Authorization: Bearer midas_live_…
Content-Type: application/json

{
  "gong": "jays-bistro-insider",
  "formType": "weekly_deal_digest",
  "goal": "Drive online orders this weekend",
  "brief": "Lead with a new dish, include one combo saving and one best seller; keep copy warm and local.",
  "imagePolicy": { "mode": "food_lifestyle", "allowIdentifiableModel": true, "brandStyle": "warm makurdi bistro" },
  "budget": { "maxGeneratedImages": 2 }
}
```

Expected plan: featured items with reasons (best seller/new/seasonal/high margin), block order (hero, offer
banner, dish cards/grid, CTA), per-slot image decision (reuse vs generate + prompt), subject/preheader variants,
price/availability snapshot, preview URLs and estimated credits.

### 7.3 Send + attribute

- Approved issue is scheduled to Gong `jays-bistro-insider`; links use tracked redirects/UTMs to `/dish/:id` and
  `/menu`. Jay's Bistro reports paid orders (order id, items, total) with the click/campaign ref → Midas returns
  per-issue revenue, top converting dishes/images/subjects for the next plan.

### 7.4 Subscribe (already live — context for Midas)

Jay's Bistro `POST /api/checkout { action: "newsletter_subscribe" }` → Midas
`POST /api/public/town-crier/subscribe` with `gong: "jays-bistro-insider"`, `source` (`signup_google`,
`signup_email`, `checkout`), `name`, `tags: ["jays-bistro", source]`. Welcome email is enabled on the Gong.

---

## 8. Non-functional requirements

- **Security/privacy:** workspace isolation, scoped keys, no PII in prompts/logs/URLs (use opaque click ids/hashes),
  consent/unsubscribe always enforced, model releases stored encrypted where applicable, SSRF-safe catalog/media
  fetching (allow-list/block internal IPs), image upload sniffing/metadata stripping reused.
- **Reliability:** idempotent sync/generation/send; timeouts + retries for image providers; background jobs with
  progress; no partial sends; deterministic previews; graceful image-provider failure without sending broken issues.
- **Performance:** cached catalog/thumbnails; image derivatives generated once; plan preview interactive; queueing
  reuses existing NewsletterQueueItem pipeline.
- **Cost:** image generations count against explicit credits/budget and never charge on failure/block; planner
  respects plan quotas; document credit formulas.
- **Accessibility & email:** alt text required for content images (decorative empty alt allowed), semantic HTML,
  sufficient contrast, responsive images with width/height, dark-mode-safe email, plain-text alternative, link
  text meaningful, no text baked into generated images.
- **Compliance:** promotional consent only, unsubscribe + physical address/compliance footer, claim truthful to
  catalog snapshot, no misleading generated food depiction, regional/cultural sensitivity settings.
- **Observability:** structured logs/events/metrics for sync, generation, plan approval, send, clicks, conversions;
  webhooks for plan/broadcast/image status; audit log entries for approvals and rights changes.
- **Backward compatibility:** existing Gong/broadcast/artifact/subscribe APIs unchanged; Markdown issues continue
  to render; migrations additive/idempotent and `migrations:check`-clean.

---

## 9. Acceptance criteria

- [ ] A workspace connects a JSON/API/CSV catalog, syncs items and images into the media library, and sees mapped
  prices, availability, deep links and deduplicated assets through API/SDK/MCP/dashboard.
- [ ] Catalog changes (price/availability) are reflected in fresh plans; sending an issue with stale/conflicting
  prices or sold-out featured items is blocked or requires explicit re-approval.
- [ ] A plan can be generated for a Gong and returns chosen items with reasons, content form, ordered blocks,
  subject/preheader variants, per-slot image strategy (reuse/crop/generate) with prompts, and estimated credits.
- [ ] Image generation supports food lifestyle scenes (including models/hands interacting with the dish) under the
  workspace policy; identifiable people require the policy + consent/model-release record; alt text, provenance,
  derivatives and approve/reject/regenerate work; failure never charges and reports honestly.
- [ ] Structured blocks render a multi-image newsletter (hero + dish cards + offer banner + CTA) in email HTML,
  plain text, public archive and social/OG crops; legacy Markdown broadcasts are unchanged.
- [ ] Tracked links/UTMs map to issue/variant/recipient without PII; reported orders/conversions attribute revenue
  per issue/dish/CTA/variant with idempotent ingestion; experiment winners feed future plans.
- [ ] Draft → approve → schedule/send workflow with role permissions, credit/plan quotas, and unsubscribe/consent
  enforcement; unapproved or over-budget issues cannot send.
- [ ] Jay's Bistro can sync its menu + images, generate and send a picture-rich "Jay's Bistro Insider" issue with
  ordering CTAs, and read click/order performance; another workspace can do the same with isolated data/keys.
- [ ] Docs/OpenAPI/registry/SDK/Python/MCP/dashboard updated; Midas gates pass; no regression to campaigns,
  transactional email, Town Crier subscribe/welcome/archive or artifacts.

---

## 10. Open questions / decisions for Midas team

1. **Catalog scope for V1:** sync-into-Midas snapshot vs live lookup at plan/send time? (Spec supports snapshot +
   revalidation; confirm storage/versioning preference for menu APIs like Jay's Bistro.)
2. **Media/artifact relationship:** extend `Artifact` with media roles/crops/rights vs new `MediaAsset` table
   referenced by blocks/artifacts? (Spec proposes separate MediaAsset with optional artifact link; confirms per-plan
   image allowance needed beyond Scout's artifact cap of 1.)
3. **Model/influencer imagery policy:** confirm allowed provider settings and default policy (identifiable people
   only with explicit workspace opt-in + release record; non-identifiable hands/crops allowed by default), and
   which image provider(s) support reference-conditioned dish fidelity best.
4. **Structured blocks storage:** store blocks JSON on `NewsletterBroadcast` or generate from `NewsletterPlan` at
   render time? (Spec allows either; legacy `body` stays supported.)
5. **Attribution ingestion:** preferred shape for order conversion events from a storefront — public signed webhook
   / API with API key / event engine? (Jay's Bistro can report paid orders server-side; needs idempotency/refund
   handling.)
6. **Experiment scope V1:** subject + hero image A/B first, or include featured dish/layout from day one? Minimum
   sample/winner policy?
7. **Image credits/budget:** per-generation credits stay 5, or lifestyle/model mode has a higher credit tier?
   Per-issue budget caps and over-quota behavior.
8. **Multi-tenant scoping:** reuse upcoming workspace/project model from `MIDAS-TXN-001` or scope to user for V1?
   (Spec prefers shared workspace model.)

---

## 11. Rollout plan (additive, non-breaking)

1. CatalogSource/CatalogItem + sync + MediaAsset/storage schema and migration (idempotent), with workspace scoping
   and tests; expose read/sync API + MCP + dashboard catalog page.
2. Media library quality gate + crops/derivatives + alt text; extend image generation with food lifestyle mode,
   safe-people policy/consent records and provenance; keep existing poster generation unchanged.
3. NewsletterPlan planner (forms, catalog grounding, image strategy, rationale) + block schema renderers (email,
   archive, plain text, OG/social) with previews; send through existing Gong queue.
4. Attribution links + conversion ingestion + experiments + reports; feed performance signals into planner.
5. Jay's Bistro connects `https://jays-bistro.vercel.app/api/menu` + `jays-bistro-images` to its Gong, generates
   its first weekly Insider issue with images/CTAs, approves and sends; docs examples updated with live payloads.

---

*This Part B is the authoritative requirements breakdown for `MIDAS-NEWS-001`; the request summary lives in
`FEATURE_INTENT.md` (Request 3). Part A above remains the spec for `MIDAS-TXN-001`.*

---

# FEATURE_SPEC.md (Part C) — `MIDAS-CAMPAIGN-COPY-001`: Campaign & Sequence Copy Editing via MCP, API and CLI

> **Spec tag:** `MIDAS-CAMPAIGN-COPY-001`
> **Status:** Proposed — requested via `FEATURE_INTENT.md` (Request 4) / `FEATURE_REQUEST_CAMPAIGN_COPY.md`
> **Requester:** Pyro → Midas integration (clinic-focused outreach copy managed from the Pyro workspace)

## 1. Context & evidence

Live checks against `https://midas.pyrexxai.com` confirm the draft API exists (`GET /api/campaigns/:campaignId/drafts`, `PUT /api/campaigns/:campaignId/drafts/:draftId`, `POST .../drafts/custom`, `POST .../repersonalize-queue`), but `POST /api/mcp` `tools/list` exposes 42 tools with none for campaign draft copy (only `midas_generate_campaign_draft`, newsletter/article drafting, and metadata-only `midas_update_campaign`). CLI `midas api PUT …/drafts/:id` works but there are no first-class draft commands.

## 2. Requirements

- **CAM-COPY-R1 (P0) — MCP draft copy tools** (scope `campaigns:write`, campaign role `EDITOR`, no `confirmSend`, audit on writes):
  - `midas_list_campaign_drafts` `{ campaignId, includeInactive?: boolean }` → `[{ id, subject, body, useCase, stepNumber, isActive, tone, updatedAt }]`.
  - `midas_update_campaign_draft` `{ campaignId, draftId, subject?, body?, isActive? }` → updated draft.
  - `midas_create_campaign_draft` `{ campaignId, subject, body, useCase?: 'initial'|'followup', stepNumber?: number }` → created draft.
  - `midas_delete_campaign_draft` `{ campaignId, draftId }` → success.
  - Optional `midas_refresh_campaign_queue` `{ campaignId }` wrapping `POST /repersonalize-queue`.
  - Audit entries `campaign.draft.created|updated|deleted` with `campaignId`, `draftId`, changed fields.
- **CAM-COPY-R2 (P0) — API custom copy gaps** (additive):
  - `POST /api/campaigns/:campaignId/drafts/custom` accepts optional `useCase` (`initial|followup`) and `stepNumber` (validated integer ≥ 1), instead of hardcoding `initial`.
  - `PUT /api/campaigns/:campaignId/drafts/:draftId` also accepts `useCase` and `stepNumber` with validation.
  - `POST /api/campaigns/:campaignId/followup-steps` optionally accepts `{ stepNumber, delayDays, draftId? }` and validates the draft belongs to the campaign.
  - `reconcileCampaignQueue` matches custom follow-up drafts (`useCase: followup` + `stepNumber`) for the corresponding sequence step.
- **CAM-COPY-R3 (P1) — CLI draft commands** in `@midas-aem/client`:
  - `midas campaigns drafts list <campaignId>`
  - `midas campaigns drafts update <campaignId> <draftId> [--subject "..."] [--body-file copy.txt | --body "..."] [--inactive]`
  - `midas campaigns drafts create <campaignId> --subject "..." --body-file copy.txt [--use-case followup --step 1]`
  - Document in CLI help/README/docs; same API responses; `--key`/`--url`/`--json` supported.
- **CAM-COPY-R4 (P0) — Health heuristic fix**: `getCampaignHealth` must not count pending emails as "Stale Placeholder Copy" when the body contains valid merge variables (`{{senderName}}`, `{{name}}`, `{{company}}`). Detect only actual legacy unresolved placeholders (e.g. exact default copy substrings like `Hello name` / `regarding company` outside valid `{{...}}` tokens, or tokens unresolved after personalisation). Add regression test with a draft signing off `{{senderName}}`.
- **CAM-COPY-R5 (P1) — Docs/registry gates**: MCP registry tools + OpenAPI/ROUTES regenerated, CHANGELOG entry, tests for MCP handlers, API validation, CLI commands and health heuristic; `npm run verify` / `build` / gates pass.

## 3. Acceptance criteria

- [ ] MCP `midas_update_campaign_draft` updates subject/body on an active draft and `GET /api/campaigns/:campaignId/drafts` reflects it.
- [ ] Custom follow-up draft (`useCase: "followup"`, `stepNumber: 1|2`) can be created via API/MCP and queue reconciliation picks it up.
- [ ] API key with `campaigns:write` can write; `campaigns:read` and campaign `VIEWER` get 403; audit transactions recorded.
- [ ] CLI `midas campaigns drafts list|update|create` matches API results.
- [ ] Campaign health does not report "Stale Placeholder Copy" for valid `{{senderName}}`/`{{name}}`/`{{company}}` usage.
- [ ] Registry/OpenAPI/ROUTES/CHANGELOG updated and all pre-merge gates pass.
