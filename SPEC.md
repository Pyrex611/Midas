# SPEC.md — `MIDAS-DOM-001`: Vercel Domain Purchase, Renewal & DNS Management

> Companion to `INTENT.md` (Vercel Domain Purchase & DNS Management) and ADR-09 in `PLANS.md`.
> Registrar API reference checked 2027-01-02 against Vercel's Domains Registrar docs/OpenAPI (`/v1/registrar/*`).
> DNS record endpoints reuse the existing Vercel adapter in `server/services/dnsProvisioning.service.ts` (`/v5/domains/{domain}/records`, `/v2/domains/{domain}/records`, `/v1/domains/records/{id}`); confirm exact paths/shapes against Vercel OpenAPI at build time.

## 1. Summary

Give signed-in MIDAS users the ability to search, price, purchase, renew and manage domains in-product via Vercel's Domains Registrar API, and manage their DNS records via Vercel's DNS API (or the existing Cloudflare/manual adapters). A purchased domain is automatically added to MIDAS as a Sending Domain/project domain so DNS Doctor, mailbox setup, transactional sending and Town Crier publishing continue in one flow.

## 2. Vercel API facts this spec relies on

- **Search/pricing (public):** `POST https://api.vercel.com/v1/registrar/domains/search` with `{ "domains": ["a.com", ...] }` (1–200 exact names, input order preserved) returns availability plus registration and renewal prices in USD. Public catalog endpoints exist for supported TLDs, TLD pricing, per-domain pricing, single/bulk availability, and TLD contact schemas (`/v1/registrar/tlds`, price/availability/contact-schema endpoints per docs).
- **Buy (auth):** `POST https://api.vercel.com/v1/registrar/domains/{domain}/buy?teamId=...` with Bearer token. Required body: `autoRenew` (boolean), `years` (number), `expectedPrice` (number ≥ 0.01), `contactInformation` (`firstName`, `lastName`, `email`, `phone` E.164, `address1`, `city`, `state`, `zip`, `country` ISO alpha-2; optional `address2`, `companyName`, `fax`, TLD-specific `additional` keyed by TLD without dot), optional `languageCode` (required for punycode). Returns `{ orderId, _links }`. Errors include `expected_price_mismatch`, `domain_not_available`, `additional_contact_info_required`, `invalid_additional_contact_info`, `order_too_expensive`, `tld_not_supported`, `domain_too_short`, 401/403/429/500.
- **Orders (auth):** `GET /v1/registrar/orders/{orderId}` for order status; bulk buy endpoint exists but V1 is single-domain with explicit confirmation.
- **Management (auth):** renew, auto-renew toggle, nameservers update, auth code retrieval, transfer-in and transfer status per `/v1/registrar/*` endpoints; rate limits reported by `X-RateLimit-*` headers.
- **Registrant verification:** if registrant email matches the Vercel account/team Owner email, verification is automatic; otherwise the registrant must confirm within 15 calendar days or the domain enters `clientHold` (DNS suspended).
- **DNS records:** existing adapter already reads `/v5/domains/{domain}/records`, creates via `/v2/domains/{domain}/records`, updates/deletes via `/v1/domains/records/{recordId}` with `teamId` where configured; project attachment uses `/v10/projects/{project}/domains`.

## 3. Goals / non-goals

### Goals
- Search → confirm → buy → track → auto-import domain into MIDAS without leaving the dashboard.
- Clear price/year/auto-renew confirmation and idempotent, non-duplicating purchase calls.
- Full DNS record CRUD with preview/diff, protected-record rules and DNS Doctor parity.
- Workspace scoping and auditability; no secrets or PII leaks; rate-limit and spend controls.

### Non-goals (V1)
- MIDAS-operated registrar, multi-registrar abstraction, bulk auto-approve purchases, automated trademark checks, DNS migration automation beyond transfer status, storing raw payment methods.

## 4. Personas & permissions

| Role | Can search | Can buy/renew | Can manage DNS/nameservers | Can view orders |
| --- | --- | --- | --- | --- |
| Workspace OWNER / ADMIN | yes | yes (with confirmation + spend cap) | yes | yes |
| DEVELOPER | yes | no (or same as admin if configured) | DNS records only if granted | yes |
| VIEWER | yes | no | read-only | read-only |
| API key scopes | `domains:read` | `domains:register` (new) or `domains:write` + `confirmBuy` | `domains:write` | `domains:read` |

Start with allow-list/feature flag (`DOMAIN_PURCHASE_ENABLED=true` + optional `DOMAIN_PURCHASE_ALLOWED_USER_IDS`) and dashboard-session-only purchases (API-key purchase via MCP `midas_buy_domain` only with explicit approval/`confirmBuy`), matching existing session-only guardrails for sensitive actions.

## 5. Requirements

### A. Search & pricing (`DOM-SEARCH-*`)
- **DOM-SEARCH-01 (P0)** `POST /api/registrar/search` (auth required; `domains:read` for API keys, session otherwise): accepts 1–20 names for dashboard (up to 200 via API), validates domain syntax/punycode, dedupes, calls Vercel registrar search server-side, returns normalized results `{ domain, available, price: { registration, renewal, currency: 'USD' }, tld, reason? }` in input order. Never expose `VERCEL_TOKEN`.
- **DOM-SEARCH-02 (P0)** Cache public pricing for a short TTL (e.g., 5 min) per name; fall back to live on buy re-check. Surface rate-limit `Retry-After`/`429`.
- **DOM-SEARCH-03 (P1)** TLD catalog and supported/unsupported TLD messaging; punycode language requirement surfaced before checkout.

### B. Purchase flow (`DOM-BUY-*`)
- **DOM-BUY-01 (P0)** `POST /api/registrar/domains/:domain/buy` (session-only by default; optional scoped API key later) body: `{ years (1–10), autoRenew, contact: { firstName, lastName, email, phone, address1, address2?, city, state, zip, country, companyName?, fax?, additional? }, expectedPrice, idempotencyKey }`.
- **DOM-BUY-02 (P0)** Server re-checks availability + registration price immediately before purchase; rejects mismatch with `expected_price_mismatch`-style 409/422; sends Vercel `expectedPrice` exactly as confirmed.
- **DOM-BUY-03 (P0)** Registrant contact validation: fetch TLD contact schema before buy; require all TLD `additional` fields; validate E.164 phone / ISO country / RFC email; prefill from Workspace Settings/profile but require the user to confirm the legal registrant details.
- **DOM-BUY-04 (P0)** Idempotency: unique `(workspaceId, idempotencyKey)` purchase intent row; concurrent/same-key requests return the same order, never a second buy; a timed-out Vercel call marks order `UNKNOWN` and the worker reconciles via `GET /orders/{orderId}`/retry guidance — never blindly re-buy. Persist Vercel `orderId` as soon as received.
- **DOM-BUY-05 (P1)** Payment/authorization gate before calling Vercel: charge via existing Dodo/billing rail or deduct wallet/credit (decision pending §10); if not enabled, allow allow-listed/admin-only purchases with explicit confirmation; enforce per-user/workspace daily spend cap and max orders/day.
- **DOM-BUY-06 (P0)** Order tracking endpoint `GET /api/registrar/orders/:id` (owner-scoped) + background job poller (reuse `AgentJob`/durable worker or scheduler) updating order status; on completion auto-create/attach a MIDAS `Domain` (`status: pending_setup`, link workspace/project) and expose DNS Doctor next action; emit audit log entry and optional `domain.purchased` webhook event.
- **DOM-BUY-07 (P0)** Registrant email verification reminder: if contact email cannot be matched to Vercel account/team Owner, show 15-day `clientHold` warning and instructions to confirm; surface `clientHold` state if order/domain status reports it.
- **DOM-BUY-08 (P1)** Order history list `GET /api/registrar/orders` with domain, years, price, status, timestamps, Vercel orderId; failure reason stored sanitized.
- **DOM-BUY-09 (P2)** Renewals (`POST /api/registrar/domains/:domain/renew` with `years`, `expectedPrice`), auto-renew toggle, transfer-in, auth code retrieval (with warnings about ICANN 60-day locks).

### C. DNS management (`DOM-DNS-*`)
- **DOM-DNS-01 (P0)** `GET /api/registrar/domains/:domain/records` lists DNS records (normalized `{ id, type, name, value, ttl?, priority?, purpose? }`); `POST` creates, `PATCH /records/:id` updates, `DELETE /records/:id` deletes — via existing Vercel adapter or configured provider, with domain ownership checks.
- **DOM-DNS-02 (P0)** Protected/safe-edit rules mirror DNS Doctor: single SPF merge, DMARC create-only-if-missing, DKIM/MX/verification protection, no CNAME at root, TTL bounds; every mutation computes a preview/diff for user confirmation (dashboard) and validates record values (no CRLF/injection, allowed types).
- **DOM-DNS-03 (P0)** DNS changes audited in `WorkspaceAuditLog`; API-key mutations require `domains:write`; rate-limited; idempotent where possible (upsert by type+name+value).
- **DOM-DNS-04 (P1)** One-click "Provision MIDAS records" from a purchased/imported domain reuses `dnsProvisioningService.provisionDomain` with provider `vercel` and reports per-record results.

### D. Data model (`DOM-DATA-*`, additive)
```prisma
model RegistrarOrder {
  id             String   @id @default(cuid())
  workspaceId    String
  userId         String   @db.Uuid
  domainName     String
  years          Int
  autoRenew      Boolean
  expectedPrice  Decimal? @db.Decimal(10,2)
  contactJson    Json?    // encrypted-at-rest or minimized PII; never returned raw to other members
  status         String   @default("PENDING") // PENDING | BUYING | ORDERED | COMPLETED | FAILED | UNKNOWN | CANCELLED
  vercelOrderId  String?  @unique
  idempotencyKey String
  errorCode      String?
  errorMessage   String?
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  @@unique([workspaceId, idempotencyKey])
  @@index([workspaceId, createdAt])
  @@index([vercelOrderId])
}

model RegistrarContactProfile {
  id          String   @id @default(cuid())
  workspaceId String   @unique
  contactJson Json     // encrypted with keyring (v1:) or minimized fields; owner/admin editable
  updatedAt   DateTime @updatedAt
}
```
Owned domains list can be derived from Vercel registrar/domains API plus local `Domain` rows; store cached `RegistrarDomain` only if needed for status/auto-renew/nameservers. Reuse `Workspace`, `WorkspaceMember`, `WorkspaceAuditLog`, `AgentJob` (durable worker) and existing `Domain`.

### E. API routes (suggested; avoid collision with existing `/api/domains`)
- Mount new router at `/api/registrar` (ahead of `/api` catch-alls), all under `requireAuthOrApiKey` + scope guards:
  - `POST /api/registrar/search`
  - `POST /api/registrar/domains/:domain/buy`
  - `GET /api/registrar/orders`, `GET /api/registrar/orders/:id`
  - `GET/POST /api/registrar/domains/:domain/records`, `PATCH/DELETE /api/registrar/domains/:domain/records/:recordId`
  - `POST /api/registrar/domains/:domain/renew` (P2), `PATCH /api/registrar/domains/:domain/auto-renew`, `PUT /api/registrar/domains/:domain/nameservers` (P2)
  - `GET /api/registrar/contact-schema?domain=...`
- New scopes documented in key Settings: `domains:read` (existing) for search/list; `domains:register` for buy/renew (or require `domains:write` + server-side `confirmBuy`); `domains:write` for DNS/nameservers.
- Env: reuse server-only `VERCEL_TOKEN` (must have domains/registrar scope) plus `VERCEL_TEAM_ID` (or `VERCEL_REGISTRAR_TEAM_ID` override); `DOMAIN_PURCHASE_ENABLED` / allow-list; never expose to browser.

### F. Dashboard & UX (`DOM-UI-*`)
- Entry under Sending Domains: **"Buy a domain"** button → search field with 1–5 suggestions, availability states, registration + renewal price and auto-renew note; results table accessible and mobile-friendly.
- Checkout Sheet: domain, years selector, auto-renew checkbox, registrant contact form (prefilled, TLD-specific fields), total price + explicit "Buy domain for $X" confirm showing renewal price; terms notice; loading/error/retry states; success → order status card + next steps (DNS Doctor / connect mailbox / attach project).
- Orders page/list with statuses and error reasons; owned domains show registrar actions (renew, auto-renew, nameservers, auth code with warning) and DNS records editor with diff preview.
- Follow design system tokens/hairlines, `labels.ts` naming, jargon scan, WCAG 2.2 AA, empty/loading/error/disabled states, `prefers-reduced-motion`.

### G. Security, compliance & abuse (`DOM-SEC-*`)
- Server-only Vercel token with least privilege/team pinning; never log tokens, full contact PII, or payment data; contact PII encrypted at rest or minimized; redact in errors.
- CSRF/session protections for purchase routes; dashboard session required for buy by default; `midas_pk_` rejected; API keys need explicit scope.
- Spend caps (per user/workspace/day), max years, allow-list/feature flag, confirmation with exact price; block duplicate concurrent purchases; audit every purchase/renewal/DNS mutation.
- Lookalike/trademark warning for obvious brand names; do not auto-purchase suggested variants; enforce registrant accuracy prompts; surface Vercel ToS/ICANN verification notices.
- SSRF/input validation on domain names, records, nameservers; reject CRLF/header injection; DNS record value validation.

### H. DX parity (`DOM-DX-*`)
- OpenAPI/ROUTES/registry generated; typed `@midas-aem/client` methods (`midas.domains.search/buy/orders/records`) and Python SDK parity; optional MCP tools `midas_search_domains`, `midas_buy_domain` (approval + confirm), `midas_list_domain_orders`, `midas_manage_dns_records`; CLI via `midas api`.
- Docs (`/docs`, `/docs.md`, `/llms.txt`, README) and tests added; no regression to existing Domains/DNS Doctor/mailbox wizard.

## 6. Acceptance criteria

- [ ] A user can search a domain, see registration/renewal price, buy it with confirmed price/years/auto-renew/contact, and see the order track to completion with a persisted Vercel orderId.
- [ ] Replaying the same purchase (idempotency key / concurrent request) never creates a second order or charge; a timed-out Vercel call is reconciled, not re-bought.
- [ ] TLD contact schema is respected; invalid/missing additional fields are rejected before any Vercel call; registrant email `clientHold` risk is explained when auto-verification won't apply.
- [ ] A completed purchase automatically creates/links a MIDAS Domain so DNS Doctor/mailbox setup continues; audit log has the purchase.
- [ ] DNS records can be listed/created/updated/deleted with preview/diff and protected-record/SPF rules; DNS Doctor passes after provisioning.
- [ ] Permissions: viewers/search-only cannot buy; non-admin members respect workspace roles; `midas_pk_` rejected; `VERCEL_TOKEN` never reaches the browser; spend caps and allow-list enforced.
- [ ] API/OpenAPI/ROUTES/docs updated; `npm run verify`, `build`, `test:smoke`, migrations check, changelog check pass; no regression to existing domain/DNS flows.

## 7. Rollout

1. Vercel API probe + typed adapter (`registrar.client.ts`) for search/contact-schema/buy/order/records with error mapping and unit tests using mocked fetch.
2. Schema/migration (`RegistrarOrder`, `RegistrarContactProfile`) + audit + feature flag; search endpoint + dashboard search UI.
3. Purchase flow behind allow-list with confirmation + idempotency + order tracking worker; auto-import Domain on completion; `domain.purchased` event/audit.
4. DNS records editor + provisioning reuse; renew/auto-renew/nameservers (P2).
5. Billing/spend-cap integration, SDK/MCP/docs, broadening rollout after review.

## 8. Open questions

1. **Who pays Vercel?** Platform `VERCEL_TOKEN` buys at cost; should users pay via Dodo checkout, prepaid credits, or admin-allow-list invoicing? Refund/transfer-out policy and markup?
2. **Registrant ownership:** domains registered in customer's name — who owns the Vercel registrar account/team, and how are auth codes/transfer-outs handled if a customer leaves MIDAS?
3. **DNS provider:** always use Vercel DNS for purchased domains, or allow Cloudflare/other nameservers? Confirm exact DNS record endpoints/teamId behavior in Vercel OpenAPI.
4. **API-key purchasing:** allow `domains:register` for API keys/MCP with approval, or keep purchases dashboard-session-only in V1?
5. **Limits:** per-account spend/order caps, max years, supported TLD allow-list for V1, punycode/emoji policy.
6. **PII retention:** how long to keep registrant contact snapshots/order contact data, and which workspace roles can view them?

---

## New feature requests check (2027-01-02)

Reviewed `FEATURE_INTENT.md`, `FEATURE_SPEC.md`, and the workspace for newly added requests:

- **`MIDAS-NEWS-001` — Food E-Commerce Newsletter Merchandising, Media Library & AI Content Engine** is present in `FEATURE_INTENT.md` (Request 3) and `FEATURE_SPEC.md` (Part B, sections 1–11): catalog/media ingestion, AI merchandising planner, food lifestyle image policy, structured newsletter blocks, attribution/experiments, approval/quotas, Jay's Bistro acceptance flow. It was already captured in those files; no new request was missing from them. It complements `MIDAS-DOM-001` (custom storefront/sending domain for the newsletter) and `MIDAS-TXN-001`.
- **`MIDAS-CAMPAIGN-COPY-001` — Campaign & Sequence Copy Editing via MCP, API and CLI** was added on 2027-01-02 (`FEATURE_REQUEST_CAMPAIGN_COPY.md`) and has been captured in `FEATURE_INTENT.md` (Request 4) and `FEATURE_SPEC.md` (Part C): MCP draft tools, custom `useCase`/`stepNumber` API support, CLI draft commands, and the `{{senderName}}` "Stale Placeholder Copy" health false-positive fix.
- Other existing requests remain: Pyro lead connection (implemented), `MIDAS-TXN-001` transactional email (implemented, including managed sender and provider webhooks), `MIDAS-NEWS-001` (specified; phase 0 catalog/media implemented, planner/rendering pending).

## 9. Mailing readiness, flow scrutiny & pricing markup (added 2027-01-02)

See `docs/DOMAIN_PURCHASE_REVIEW.md` for the full review. Summary:

- **Ownership ≠ mail-ready.** A completed purchase creates `Domain(status: pending_setup)` with no ESP credentials, DNS records, mailbox or verification. Model a lifecycle `PURCHASED → NAMESERVERS_ACTIVE → ESP_CONNECTED → DNS_VERIFIED → MAILBOX_READY → WARMUP/TEST_PASSED → MAIL_READY`; show a post-purchase "Set up email" checklist and label the domain "Mail not set up yet" until ready. Offer MIDAS managed sender as quick-start, custom ESP/SMTP + DNS provisioning as branded path, and ask about receiving mailboxes (MX) separately.
- **Flow gaps to close before public launch:** payment/credit authorization for customer price before Vercel buy/renew + spend caps; enforce TLD contact schema (`additional` fields) and registrant-email auto-verify/`clientHold` notice in `buy`; background order poller (durable worker/cron) instead of lazy sync; route DNS mutations through `dnsProvisioning` SPF-merge/DMARC/DKIM protections; clarify client must send **base** `price × years` as Vercel `expectedPrice`.
- **Markup:** show Vercel at-cost base + explicit platform fee; Vercel `expectedPrice` remains the base price, billing charges total. Recommended default **15% platform fee, $2 minimum, $50 maximum per order** (`DOMAIN_MARKUP_PERCENT`/`DOMAIN_MARKUP_MIN_USD`/`DOMAIN_MARKUP_MAX_USD`), same rule on renewal price with renewal total shown at purchase. Search results now include `platformFee`, `totalPrice`, `renewalPlatformFee`, `renewalTotalPrice`.
