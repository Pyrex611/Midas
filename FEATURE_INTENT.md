# FEATURE_INTENT.md — Pyro → Midas Bulk Lead Connection

## 1. Goal

Pyro (the PyrexxAI Lead Engine) sources clinics, resolves decision-makers, verifies work
emails/phones, and scores commercial fit. Midas is the deliverability-first outreach engine.
The target outcome:

> Bulk-sourced, verified contacts from Pyro land in the right Midas campaign, ready for
> outreach, with suppression/consent respected and replies/bounces/unsubscribes flowing back
> into Pyro's outcome loop.

## 2. What Midas already supports (confirmed in this repo)

Midas is an Express + Prisma API (v3.4) with:

- **Bulk lead intake** (`server/routes/lead.routes.ts`, `server/services/leadIntake.service.ts`)
  - `POST /api/leads/intake/preview` and `POST /api/leads/intake/import`
  - Auth: `Authorization: Bearer midas_live_...` API key with scope `leads:write`.
  - Accepts JSON `{ rows: [...], mapping?, campaignId? }`, `{ csvText, filename? }`, or
    multipart `file`; max **2,000 rows** / 2 MB per call.
  - `mapping`: `{ email, nameMode: "single"|"split", nameCol, firstNameCol, lastNameCol,
    companyCol, positionCol }`.
  - Validates email format, DNS MX, blocklist, duplicate emails in workspace; flags role
    addresses (`info@`, `sales@`, …); creates `UploadJob`; `import` inserts leads in chunks
    of 500 (`lead.createMany`), `Lead` is unique on `(userId, email)`.
  - `campaignId` on import sets `Lead.campaignId` and `outreachStatus = 'PENDING'` and
    reconciles the campaign queue.
- **Campaign wiring**
  - `POST /api/campaigns/:id/leads` `{ leadIds: string[] }` (scope `campaigns:write`) attaches
    leads to a campaign, sets them `PENDING`, activates a `DRAFT` campaign, and reconciles
    the send queue (subject to cold-send preflight: ESP provider, physical address, opt-out).
- **Lead model** (`prisma/schema.prisma`): `name`, `email` (required), `company?`, `position?`,
  `status` (`NEW | CONTACTED | FOLLOW_UP | REPLIED | UNSUBSCRIBED | BOUNCED`),
  `outreachStatus`, `verificationStatus`, `enrichedData`, `signalData`, `customAttributes`,
  `campaignId`.
- **Outbound engagement events / webhooks**: `lead.replied`, `lead.bounced`,
  `lead.unsubscribed`, newsletter events (`docs/EVENTS.md`), signed webhook subscriptions.
- **Blocklist** (`Blocklist` model, scope-aware) and per-user `Lead` isolation.

**Conclusion:** the Midas architecture **does allow** Pyro leads to be bulk-imported and wired
into campaigns today. It does **not** yet have a smooth end-to-end Pyro contract — the gaps
below are what this feature intent asks to close.

## 3. Gaps preventing a smooth connection

| # | Gap | Impact |
| --- | --- | --- |
| 1 | **Payload contract mismatch.** Pyro's `dispatchExport("midas", …)` POSTs `{ source: "pyro", exportId, sentAt, leads: [{ name, niche, email, website, domain, ..., decisionMaker, signals }] }` to `MIDAS_EXPORT_URL`. Midas intake expects `{ rows, mapping?, campaignId? }` (or CSV) at `/api/leads/intake/import`. | Pyro exports fail or import nothing unless an adapter maps the payload. |
| 2 | **Contact granularity.** Midas `Lead` is one person/email. Pyro stores clinics as `leads` with a `decision_maker` JSON and a separate `personnel` roster. Pyro's export row includes only the primary `decision_maker`, not the personnel table. | Multi-contact clinics lose contacts; import rows may carry clinic name instead of person name. |
| 3 | **Email requirement.** Midas requires a non-empty, unique `email` per lead (cold-email-first). Pyro leads can be phone/domain-only or have only role addresses (`info@`). | Clinics without a verified person email cannot be imported; they should be skipped and reported, not failed silently. |
| 4 | **Campaign targeting.** Pyro has no campaign selector; Midas needs a `campaignId` (or a separate "add to campaign" call with returned lead IDs). | Imported leads are not queued for outreach unless attached manually. |
| 5 | **Suppression mismatch.** Pyro checks its own `suppression` table before export; Midas intake checks only Midas `Blocklist`. Unsubscribes in Midas do not automatically appear in Pyro `suppression`. | Risk of contacting suppressed/unsubscribed recipients. |
| 6 | **No outcome feedback loop.** Midas emits `lead.replied`, `lead.bounced`, `lead.unsubscribed`, but Pyro has no inbound Midas webhook adapter and no external-id mapping. | Pyro's outcome funnel/reply-rate and source-quality reports stay empty; bounced contacts are not auto-suppressed in Pyro. |
| 7 | **Idempotency/partial-result envelope.** Pyro has an `exportId`; Midas has `idempotencyGuard()` middleware, and intake returns `{ summary, imported, jobId, campaignId }`. | Retries can duplicate work or report "completed" while rows were skipped/blocked/invalid. |
| 8 | **Verification/role policy.** Pyro exports verified decision-maker emails while Midas imports leads as `verificationStatus: "UNVERIFIED"` and computes MX checks itself; role addresses are flagged but allowed through. | Tooling/classification can drift; role-address policy needs to be explicit. |

## 4. What enables a smooth connection

### Recommended shape

1. **Pyro — contact-level Midas export adapter** (in `apps/web/lib/exports.ts` or a dedicated
   `lib/midas.ts` dispatcher):
   - Build export rows at **person/contact level**, one row per importable contact:
     - Prefer `personnel` rows with a verified `direct_email`; fall back to
       `leads.decision_maker.email`; fall back to `leads.email` only if it is a person email.
     - Row fields: `email` (verified, lowercased), `name` (person full name, cleaned),
       `company` (clinic name), `position` (person title), plus optional pass-through
       `pyro_lead_id`, `pyro_personnel_id`, `domain`, `phone`, `city`, `state`, `score`,
       `niche`, `source`.
     - Deduplicate by lowercase email; drop suppressed emails/domains using Pyro's
       suppression index; record skipped counts/reasons on the `exports` row.
   - POST to `MIDAS_EXPORT_URL` (default `https://midas.pyrexxai.com/api/leads/intake/import`)
     with:
     - `Authorization: Bearer <MIDAS_API_KEY>` (scope `leads:write`; if a campaign is set,
       add `campaigns:write`).
     - `Idempotency-Key: pyro-export-<exportId>`.
     - Body: `{ rows, mapping: { email: "email", nameMode: "single", nameCol: "name",
       companyCol: "company", positionCol: "position" }, campaignId?: string }`.
   - Optional: call `/api/leads/intake/preview` first for dry-run counts (MX/role/duplicates)
     and store the preview in `exports.response`.
   - Optional: if not passing `campaignId` at import, call `POST /api/campaigns/:campaignId/leads`
     with returned IDs if a list of lead IDs is available (import currently returns counts +
     jobId, not IDs — either add `leadIds`/returned rows to the import response, or pass
     `campaignId` on import, which Midas already supports).
   - Config: `MIDAS_EXPORT_URL`, `MIDAS_EXPORT_TOKEN`/`MIDAS_API_KEY`,
     `MIDAS_CAMPAIGN_ID` (default campaign for Pyro exports), optionally
     `MIDAS_ROLE_ADDRESS_MODE=skip|allow`.

2. **Midas — minimal additive changes** (no schema break required):
   - **`POST /api/leads/intake/import`**: add optional passthrough metadata (e.g.
     `customAttributes: { pyro: { leadId, personnelId, score, niche, domain, phone } }` and
     a stable `externalId`/`source: "pyro"` on `Lead` via `customAttributes` or a new nullable
     `externalId` + index) so replies/bounces can map back to Pyro. Return per-row outcomes
     (`importedEmails`, `skipped`, `blocked`, `invalid`) in the response summary — the
     current `summary` counts are present; adding the email list makes reconciliation exact.
   - **`POST /api/integrations/pyro/import`** (thin wrapper, optional): authenticate with a
     Pyro-specific API key, accept Pyro's export payload, map to intake rows, and write an
     audit row. Only needed if you prefer not to adapt on the Pyro side.
   - **Suppression sync**: expose bulk blocklist upsert (`POST /api/leads/blocklist/bulk`) or
     let Pyro push suppression entries to Midas `POST /api/leads/blocklist` before import;
     conversely, Midas `lead.unsubscribed`/`lead.bounced` events should be sent to Pyro.
   - **Outcome webhook**: ensure Midas webhook subscription supports a Pyro callback URL
     (`/api/webhooks/midas` on Pyro, signed with `PYRO_WEBHOOK_SECRET`), emitting
     `lead.replied`, `lead.bounced`, `lead.unsubscribed`, with `leadId`/`email` and
     `externalId`/`customAttributes.pyro`.
   - **Optional API key scope** dedicated to Pyro (`leads:write`, `campaigns:write`,
     `leads:read`) so the integration key is least-privilege.

3. **Pyro — inbound Midas webhook route**:
   - `POST /api/webhooks/midas`: verify Midas signature/secret, map Midas `lead.email` or
     `customAttributes.pyro.leadId` → Pyro lead, then:
     - `lead.replied` → `lead_outcomes` stage `replied`
     - `lead.unsubscribed` / `lead.bounced` → insert into Pyro `suppression` (email/domain)
       and mark outcome (`lost` for bounced) so suppression preflight blocks future exports.
   - Idempotent via Midas event id (`ProcessedWebhookEvent` equivalent in Pyro).

### End-to-end target flow

```
Pyro: source → enrich → verify → score → suppression preflight
        ↓ (contact-level rows, one per verified person email)
        ↓ POST { rows, mapping, campaignId } + Idempotency-Key
Midas: intake/import → Lead rows (campaignId, PENDING) → queue reconcile → send
        ↓ webhook: lead.replied / lead.bounced / lead.unsubscribed
Pyro: /api/webhooks/midas → lead_outcomes + suppression sync → reporting / source quality
```

### Field mapping (Pyro → Midas intake row)

| Pyro source | Midas intake row key | Midas Lead field |
| --- | --- | --- |
| `personnel.direct_email` (verified) / `leads.decision_maker.email` | `email` | `Lead.email` |
| `personnel.full_name` / `leads.decision_maker.name` | `name` | `Lead.name` |
| `leads.name` | `company` | `Lead.company` |
| `personnel.title` / `leads.decision_maker.title` | `position` | `Lead.position` |
| `leads.id`, `personnel.id`, `leads.score`, `leads.niche`, `leads.domain`, `leads.phone_e164`, `leads.city/state` | `customAttributes.pyro` (optional) | `Lead.customAttributes` / `signalData` |
| `exports.id` | `Idempotency-Key` header | idempotency middleware |
| `MIDAS_CAMPAIGN_ID` / per-export selection | `campaignId` | `Lead.campaignId` / queue |

## 5. Acceptance criteria

- [ ] Exporting `N` selected verified contacts from Pyro creates `N` Midas leads (or reports
      exact skipped/blocked/duplicate counts) with **one row per person** and clean
      `name/email/company/position`.
- [ ] Leads with no verified person email are skipped with a clear reason (not silently
      dropped, not imported as role addresses unless explicitly allowed).
- [ ] Imported leads land in the configured Midas campaign (`PENDING`, outreach-ready)
      without manual intervention.
- [ ] Repeating the same export (same `exportId`) does not duplicate leads.
- [ ] Suppressed emails/domains in Pyro are blocked in Midas before import (and vice versa
      for unsubscribes/bounces).
- [ ] A Midas `lead.replied` / `lead.unsubscribed` webhook creates a Pyro outcome/suppression
      record referencing the original Pyro lead.
- [ ] Both sides log the exchange (Pyro `audit_log` + `exports.response`; Midas `UploadJob`
      + webhook delivery log).

## 6. Current configuration state

- Midas production API: `https://midas.pyrexxai.com` (`/api/leads/intake/import`,
  `/api/campaigns/:id/leads`, `/openapi.json`).
- Pyro already has: `MIDAS_EXPORT_URL` / `MIDAS_EXPORT_TOKEN` env slots and a working
  suppression preflight + export audit pipeline — only the payload adapter, contact-level
  row building, campaign id config, and inbound outcome webhook are missing.
- To activate: create a Midas API key with `leads:write` (+ `campaigns:write` if importing
  into a campaign), set `MIDAS_EXPORT_URL=https://midas.pyrexxai.com/api/leads/intake/import`,
  `MIDAS_EXPORT_TOKEN=<midas_live_...>`, `MIDAS_CAMPAIGN_ID=<campaign id>`, then apply the
  adapter changes described above.

---

# Request 2 — [SPEC: MIDAS-TXN-001] Transactional & Operational Email Service (Brevo-ready, workspace-scoped)

> **Spec tag:** `MIDAS-TXN-001`
> **Full requirements breakdown:** [`FEATURE_SPEC.md`](./FEATURE_SPEC.md) → `MIDAS-TXN-001`
> **Requester:** Jay's Bistro platform (React + Vercel Functions ordering platform)
> **Reusable for:** every PyrexxAI product/client app that needs alerts, receipts, approvals or notifications
>   (e.g., Pyro, Midas itself, future team apps)

## 1. What I am asking Midas to build

A first-class, additive **Transactional & Operational Email API** on Midas that lets a product's backend send
low-latency, branded, template-driven notifications through its own verified sender/domain — with **Brevo as a
first-class ESP** — while preserving Midas' deliverability-first architecture (domain health, suppression, queue
discipline, audit logs, scoped API keys, MCP/SDK/docs parity). The detailed requirements, API contracts, data model,
acceptance criteria and open questions are in **`FEATURE_SPEC.md`** (tag `MIDAS-TXN-001`).

## 2. Why — the concrete need (Jay's Bistro)

Jay's Bistro currently sends transactional email from one server helper directly to Brevo's HTTP API
(`POST https://api.brevo.com/v3/smtp/email`, `BREVO_API_KEY` + verified `BREVO_FROM_EMAIL`); Brevo also offers an
SMTP relay (`smtp-relay.brevo.com`, port 587 STARTTLS) per its dashboard. As the platform grows, it needs Midas to
become the reliable email layer for operational notifications:

- **Shopping request created** → notify active managers + Jay (urgent flag, item/qty/unit/note/requester, console link).
- **Paid order / payment mismatch** → kitchen alert recipients; "Send test alert" should render the exact message for
  preview without sending, and report honest simulated vs live delivery.
- **Customer rating/complaint from a staff QR** → notify that staff member's supervisor (fallback: all supervisors →
  managers + Jay) with staff name, kind, rating, message, optional customer contact and console link.
- **Staff fine recorded** → notify the staff member with amount, reason and link to their pay/fines summary.
- **Future:** staff welcome/account-closed notices, customer receipts/order updates.

Today these alerts are emailed directly via one helper. Routing them through Midas would centralise templates,
branding, provider failover, retries/idempotency, delivery logs and webhooks, and isolate operational mail from
cold-outreach reputation — while giving every other project/team the same capability instead of rebuilding it.

## 3. Current Midas capabilities reviewed (so the request is additive)

Audited before writing this request: `server/services/eventTrigger.service.ts`, `server/routes/event.routes.ts`,
`server/services/email.service.ts`, `server/services/emailTemplate.service.ts`, `server/services/esp/*`,
`server/lib/outboundDispatch.ts`, `server/services/digest.service.ts`, `server/services/authEmailHook.service.ts`,
`server/controllers/inbox.controller.ts`, `server/services/billing/plans.ts` + `planGuard.service.ts`,
`server/middleware/apiKeyAuth.middleware.ts`, `prisma/schema.prisma`, `docs/EVENTS.md`, `README.md`.

What exists and can be reused:

- Event engine `POST /api/events/track` + `EventTriggerRule` with `SEND_TRANSACTIONAL`, `ENROLL_CAMPAIGN`,
  `SUBSCRIBE_GONG`, conditions, delays (`PendingEventDispatch`), `{{event.x}}` interpolation and brand styles.
- Email dispatch (`emailService` + `espRouter` with Mailgun, Resend, Custom SMTP via encrypted nodemailer config),
  brand envelope templates (`card`/`editorial`/`minimal`/`plain`), `disableTracking` for auth OTPs.
- Domain + Sender model (DNS/DKIM/SPF/MX/BIMI, bounce/complaint circuit breakers, encrypted ESP creds, daily limits),
  Google-style suppression/blocklist, signed webhooks (`docs/EVENTS.md`, 14 events), plan quotas, MCP registry, SDKs.

Key gaps this request closes (details in `FEATURE_SPEC.md` §2):

1. **No Brevo ESP provider** (API key + SMTP relay + Brevo webhook ingestion for delivered/bounce/complaint).
2. **No first-class transactional send API**: current event sends are single-recipient, rule-bound templates, no
   per-message HTML/text override, no multiple recipients/reply-to, no preview/dry-run or honest simulated mode.
3. **No transactional message log/status/provider id/retries/webhooks**: cannot show whether an alert was sent,
   simulated, failed or suppressed; no audit for operational mail.
4. **Suppression is class-blind**: marketing unsubscribes/blocklists can block operational notices; needs class-aware
   policy (`transactional`/`operational` vs `marketing`; hard bounces/complaints still block all).
5. **No persisted transactional templates** with variables, versioning, preview/test-send (our alerts need four
   reusable branded templates with CTA links and safe variables, plus "test alert" rendering).
6. **No workspace/project/team model** for transactional resources: domains, templates, recipient lists, logs and
   quota are user-scoped today; multiple apps/teams cannot share one Midas account with least-privilege keys
   (`transactional:send`, `transactional:read`, `templates:*`) and clean isolation.
7. **Operational mail is not isolated** from cold-outreach metrics/circuit breakers/quotas or MCP/SDK scopes.

## 4. Tailored + reusable outcome requested

- **For Jay's Bistro (exact fit):**
  - Connect Brevo as ESP (BYO API key and/or SMTP relay), verify sender/domain, send-test.
  - Send the four alerts above via one call each, with multiple recipients, branded HTML + plain text, reply-to,
    idempotency key, dry-run preview and simulated mode (for "Send test alert" / previews), and delivery logs.
  - Templates: `shopping-request`, `order-alert`, `feedback-notice`, `fine-notice` (editable per workspace).
  - Webhooks/events for delivered/bounced/complained/failed so failures are visible; operational mail exempt from
    marketing unsubscribe footers/tracking pixel by default.
- **Reusable across other projects and teams:**
  - Workspace → project/environment isolation with scoped API keys and team roles; shared domains/senders/branding;
    templates, recipient groups (`@managers`, `@supervisors`, `@kitchen`), logs, quotas per project.
  - The same API serves Pyro (automation notices), receipt/approval flows, internal alerting, account notices — any
    app needing transactional/operational email without building ESP plumbing.
  - Full DX parity: REST + OpenAPI, `@midas-aem/client` + Python SDK, MCP tools, dashboard pages, generated docs,
    migrations and tests per Midas engineering laws.

## 5. Acceptance summary

See `FEATURE_SPEC.md` §9 for the complete checklist. Minimum launch bar:

- Brevo connected + verified sender + send-test works; API key/SMTP secrets encrypted, never logged.
- `POST /api/transactional/send` sends/dry-runs/simulates with template + variables + multiple recipients +
  idempotency; template CRUD/preview/test-send; logs queryable with statuses and retries; webhook events emitted.
- Class-aware suppression (transactional/operational not blocked by marketing unsubscribes; hard bounce/complaint
  blocks all) and tracking off by default for transactional.
- Workspace/project scoping + scoped keys (`transactional:read|send`, `templates:read|write`) with cross-tenant
  isolation; `midas_pk_` keys rejected.
- Docs/registry/SDK/Python/MCP updated; Midas pre-merge gates green; campaigns/newsletters/events unchanged.


---

# Request 3 — [SPEC: MIDAS-NEWS-001] Food E-Commerce Newsletter Merchandising, Media Library & AI Content Engine

## 1. What I am asking Midas to build

Turn a Midas Gong into a **conversion-optimized food-commerce newsletter channel** — not just a text editor:

1. **Menu / product catalog ingestion** — connect an external menu or product feed (for Jay's Bistro: the live
   storefront menu JSON + public dish image bucket) so Midas knows every dish, category, price, availability,
   description, dietary/seasonal tags, image URL, deep link and optional sales/inventory signals.
2. **Media library + first-class artifacts/attachments for images** — treat menu photos, uploaded brand assets and
   AI-generated images as reusable media assets with tags, alt text, rights/consent status, crops and channel-ready
   derivatives. Newsletters must be able to place several images inline (hero, dish cards, offer banners) by
   referencing those assets — not only one generic `{{artifact:slug}}` link or MIME attachment per entity.
3. **AI merchandising planner** — decide *what to promote* and *how to present it* for each issue: which dishes
   to feature, which offer/combo to lead with, which content format to use, subject/preheader variants, section
   order and CTAs. Decisions use business signals (sales velocity, margin, availability, new items, seasonality,
   weather/events if provided, historical click/order performance) and respect explicit overrides.
4. **Image decision + generation pipeline** — for every image slot choose the best path: reuse the approved menu
   photo when it is strong enough; crop/retouch it; or generate a new image (seasonal hero, offer creative,
   lifestyle scene, including a **model or hands interacting with the dish/drink** where appropriate). The pipeline
   needs provider/model selection, brand and food-photography style guides, safe-people policy (no identifiable
   real person without consent/model release, no misleading product depiction), deterministic prompts/alt text,
   approval gates and cost caps.
5. **Conversion content formats** — structured newsletter recipes instead of a single Markdown blob: weekly deal
   digest, single-dish spotlight, new-menu drop, combo/deal issue, seasonal campaign, win-back, cart-abandonment
   reminder, post-order thank-you; plus archive/SEO page and social/WhatsApp crops from the same assets.
6. **Attribution & learning loop** — UTM/deep links per dish/CTA, click and order conversion events, revenue per
   dish/issue/variant, subject-line and layout experiments, and feedback of winners into the next plan.
7. **Reusable across projects and teams** — the same catalog, media library, planner, templates, approvals and
   analytics should work for any catalog-driven business (restaurants, bakeries, grocery, CPG, hospitality) with
   workspace/project scoping, scoped API keys and least-privilege access.

## 2. Why — Jay's Bistro's concrete need (and current state)

Jay's Bistro is a live Vercel + Supabase ordering platform with a 64-dish menu stored as `data/menu.json` in S3
and dish photos in the public `jays-bistro-images` bucket. It now has a **Midas-managed Gong**:

- Gong: **Jay's Bistro Insider** (`jays-bistro-insider`, id `cmydrwnws000108jpaj4saiau`), weekly cadence, branded
  welcome email enabled, accent `#286334`.
- App opt-in is wired: a consent checkbox appears during customer sign-in (Google or email OTP) and at online
  checkout when the email has not already opted in on that device. The server action
  `POST /api/checkout { action: "newsletter_subscribe" }` calls Midas `POST /api/public/town-crier/subscribe` with
  `gong`, `source`, `name`, `tags`, and `MIDAS_API_KEY` (server-only).
- The next step is content. Sending plain text links will not convert like a food newsletter: dishes need appetising
  pictures, prices, one-tap ordering links (`/dish/:id`, `/menu`) and a reason to order now (new drop, limited
  weekend offer, chef special, combo saving). Some dishes already have good menu photos; others need a generated
  hero or a lifestyle image (e.g. a model at the table with the dish/drink, steam, hands pouring Arabian tea).
  Midas should be able to decide which meals to promote and which image/content form to use per slot.

## 3. Current Midas capabilities reviewed (so the request is additive)

Audited before writing this request: `prisma/schema.prisma` (`Gong`, `NewsletterBroadcast`, `Artifact`,
`ArtifactEvent`, `NewsletterQueueItem`, `GongMetricDaily`), `server/routes/public/townCrier.public.routes.ts`,
`server/routes/townCrier.routes.ts`, `server/controllers/townCrier.controller.ts`,
`server/routes/artifact.routes.ts`, `server/services/artifact.service.ts`, `server/routes/image.routes.ts`,
`server/services/imageGeneration.service.ts`, `server/services/contentStudio.service.ts`,
`server/services/skills.service.ts`, `server/registry/mcp.json`, `docs/REGISTRY.md`, `README.md`, `GUIDE.md`.

What already exists and should be reused:

- Gong/Town Crier channels, publishable keys, subscribe/unsubscribe/consent, welcome autoresponder, cart recovery,
  public archive, queueing, tag filters, daily metrics and webhook events.
- Artifacts v1: smart links + adaptive render, hosted upload/finalize, MIME attachments for newsletters/Gongs,
  click events (`ArtifactEvent`), usage limits per entity/tier.
- `POST /api/images/generate` / `midas_generate_image`: context-aware poster-style image generation from title,
  summary, section, audience, keywords and brand colours via Gemini/OpenAI, with stored URL, alt text, prompt,
  provider/model, style (`editorial-photo`, `editorial-illustration`, `minimal-3d`) and aspect ratios.
- Content Studio / PersonalNewsletterSkill: multi-variant text drafts (3+1+1), knowledge-base + artifact context,
  voice persona, anti-slop lexicon and favorites-driven style learning.
- MCP + CLI + OpenAPI/docs + SDKs; workspace API keys with scopes.

Gaps that block a high-converting food newsletter:

1. No structured **product/menu catalog** or sync API; Midas cannot know what a dish is, its price/availability,
   its order link or how well it sells.
2. No **media library** for catalog images with tags, crops, alt text, rights/consent and generated-vs-original
   provenance; artifacts are per-entity limited (Scout: 1 artifact per entity) and not suited to a multi-dish issue.
3. Newsletter bodies are a single Markdown string with one `coverImageUrl`; there is no structured block schema
   for hero + dish cards + inline images + offer banner + CTA, so images cannot be reliably placed or reused across
   email, web archive and social crops.
4. No **merchandising decision engine** (which meals, which order, which offer, which format, which image/CTA).
5. Image generation is generic poster illustration; its hard rules forbid identifiable people and focus on
   abstract editorial scenes — it cannot yet generate a consistent **food lifestyle shot with a model/hands
   interacting with the dish** under a safe-people/consent policy, nor choose between an existing menu photo and a
   generated image with quality/rights checks.
6. No **conversion attribution loop** from newsletter click/UTM/deep link → storefront order/revenue, and no
   experiment framework (subject, hero image, layout, featured dish) feeding results back to the planner.

## 4. Tailored + reusable outcome requested

**For Jay's Bistro (exact fit):**

- Connect the menu feed + `jays-bistro-images` bucket as a catalog/media source (synced or on-demand), with a
  read-back of live prices/availability so issues never advertise sold-out or stale prices.
- Generate a weekly "Jay's Bistro Insider" draft for the `jays-bistro-insider` Gong: planner picks featured dishes
  (e.g. best sellers + a new/seasonal dish + a high-margin combo), chooses the best existing photo or generates a
  new hero/lifestyle image per slot, writes conversion copy (subject, preheader, sections, CTA), attaches dish
  cards with price, deep links (`/dish/:id`, `/menu`) and tracked UTMs, and presents a preview for approval/send.
- Provide a content form set beyond plain text: weekly deal digest, single-dish spotlight, new-menu drop, combo
  offer, seasonal issue, win-back, cart reminder, post-order thank-you; reusable across email and archive.
- Report clicks and (where the storefront reports them back) order conversions/revenue per dish and per variant,
  so the next issue promotes what actually sells.

**Reusable across other projects and teams:**

- Workspace-scoped catalog sources (JSON feed, API, CSV), media library and merchandising plans; scoped keys and
  team roles; BYO image provider/AI credits; brand style guides and safe-people/model-release policy; approval
  workflow; experiment + attribution APIs; MCP tools, SDK, dashboard and docs; no regression to existing cold
  campaigns, transactional email, Town Crier subscriptions or plain-text newsletters.

## 5. Acceptance summary

See `FEATURE_SPEC.md` (Part B, `MIDAS-NEWS-001`) for full requirements. Minimum launch bar:

- A workspace can connect a catalog source and media library, sync products/images, and see live availability/deep
  links through API/SDK/MCP/dashboard.
- A newsletter plan can be generated for a Gong from that catalog: selected products with rationale, ordered blocks
  with image assignments (reused menu photo or generated image with provenance/policy), conversion copy and CTA
  links, saved as a previewable draft.
- Inline images/blocks can be attached to a newsletter broadcast beyond a single cover or one MIME artifact, and
  render correctly in the email template, public archive and preview.
- Image generation supports food lifestyle scenes with models/hands interacting with dishes under an explicit
  safe-people/consent policy, with brand style control, alt text and human approval before send.
- Clicks and conversions are attributable per dish/CTA/variant via tracked links, and reports feed back into
  future planning; quotas/credits and approvals are enforced.
- Jay's Bistro can send its first picture-rich "Jay's Bistro Insider" issue to the live Gong without manual HTML
  work; other projects can reuse the same catalog/media/planner with isolated data and keys.

---

# Request 4 — [SPEC: MIDAS-CAMPAIGN-COPY-001] Campaign & Sequence Copy Editing via MCP, API and CLI

**Requested:** 2027-01-02 · **Requester:** Pyro → Midas integration (updating outreach copy programmatically) · **Source:** `FEATURE_REQUEST_CAMPAIGN_COPY.md`

## 1. Need

The campaign draft API already works live (`GET/PUT /api/campaigns/:campaignId/drafts`, custom create, generate, repropersonalize-queue), but MCP exposes no draft copy tools (only AI generate / newsletter / article), the CLI only has the generic `api` passthrough, custom drafts hardcode `useCase: "initial"`, and campaign health falsely flags valid `{{senderName}}` personalisation as "Stale Placeholder Copy".

## 2. Requested capabilities

- **R1 — MCP draft tools:** `midas_list_campaign_drafts`, `midas_update_campaign_draft`, `midas_create_campaign_draft`, `midas_delete_campaign_draft` (and optional `midas_refresh_campaign_queue`) using `campaigns:write` + campaign `EDITOR` role, no `confirmSend`, with audit entries for draft changes.
- **R2 — API custom copy:** allow `useCase` (`initial|followup`) + `stepNumber` on custom draft creation and update; allow `draftId` binding on follow-up steps with validation.
- **R3 — CLI commands:** `midas campaigns drafts list|update|create` (supporting `--body-file`, `--use-case`, `--step`).
- **R4 — Health fix:** stop treating valid `{{senderName}}`/`{{name}}`/`{{company}}` variables as stale placeholder copy; only flag genuine unresolved placeholder defaults.

## 3. Acceptance summary

Draft copy can be listed/created/updated/deleted through API, MCP and CLI with scope/role enforcement and audit; custom follow-up drafts are picked up by queue reconciliation; campaign health no longer false-alarms on valid merge variables; registry/OpenAPI/ROUTES/CHANGELOG updated and gates pass. Full requirements are in `FEATURE_SPEC.md` (Part C).
