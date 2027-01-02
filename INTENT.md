# INTENT.md — Vercel Domain Purchase & DNS Management (`MIDAS-DOM-001`)

> Status: Brainstorm / intent for review (2027-01-02). Full requirements live in `SPEC.md`.
> Builds on ADR-09 (domain purchase and DNS are separate features; purchase comes after DNS Doctor/mailbox wizard).

## 1. Problem

MIDAS users (Jay's Bistro and other small businesses, agencies, and developers) can connect a **sending domain** they already own and run the DNS Doctor, but they still have to leave MIDAS, open a registrar, search and buy a domain in a separate checkout, then copy DNS records by hand. That friction blocks the first-email / first-domain activation path and makes lookalike or typo-squatted variants easy to miss.

## 2. Outcome

Let a signed-in MIDAS user **search, price, buy, renew and manage domains without leaving MIDAS**, using Vercel's shipped Domains Registrar API as the registrar and Vercel's DNS records API for DNS management:

1. **Search** candidate domains (single or up to 200 names) with live availability and registration/renewal pricing.
2. **Buy** an available domain for a chosen number of years and auto-renew setting, with an explicit price confirmation and registrant contact details (in the customer's name).
3. **Track** the purchase order to completion, and automatically add the purchased domain to MIDAS's Sending Domains / project so DNS Doctor and mailbox setup can continue.
4. **Manage** owned domains: renew, auto-renew, nameservers, auth code / transfer-out visibility, and inspect order history.
5. **Manage DNS records** (A/AAAA/CNAME/MX/TXT/SPF/DMARC) safely through the existing DNS provider adapter so MIDAS can provision or fix records with a preview/diff.

## 3. Who it is for

- **Jay's Bistro / SMB operator:** wants `jaysbistro.shop`-style domain bought and wired to MIDAS/Town Crier in minutes, not a separate registrar detour.
- **Agency / freelancer:** buys domains for several client workspaces and needs clear ownership, order history and spend controls.
- **Developer:** uses API/SDK/MCP to search and buy domains programmatically with `expectedPrice` confirmation, never silent spend.

## 4. Principles & guardrails

- **Vercel is the registrar and DNS engine.** MIDAS never stores card numbers; payment is handled by the existing billing rails or an explicit approved arrangement. `VERCEL_TOKEN` stays server-only.
- **No surprise spend.** Buying requires an explicit user confirmation showing domain, years, renewal price, auto-renew state and total; the server re-checks availability/price immediately before calling Vercel and passes `expectedPrice`.
- **Customer's name as registrant.** Contact information comes from the user/workspace (prefilled from Workspace Settings); registrant email must be verified by the customer (Vercel auto-verifies when it matches the Vercel account/team owner email, otherwise the user has 15 days or the domain goes `clientHold`).
- **Safe DNS edits.** SPF is merged as a single record, DMARC is create-if-missing, DKIM/MX/verification records are protected; every mutation previews a diff and is audit-logged.
- **Additive only.** Existing Domain connections, DNS Doctor, mailbox wizard and email engines keep working unchanged. Purchasing is opt-in per workspace/plan and can start behind an allow-list.
- **Honest states.** Search/order/DNS failures surface Vercel error codes and retry guidance; a timed-out purchase is never auto-retried blindly (look up order state first).

## 5. Out of scope (V1)

- MIDAS becoming a full ICANN registrar or handling its own payments/refunds for registrations beyond the chosen billing rail.
- Buying domains in arbitrary third-party registrars (only Vercel registrar).
- Automated trademark/lookalike legal clearance (basic warnings only).
- Bulk purchases without per-domain confirmation (Vercel supports bulk; V1 restricts to one-at-a-time or explicit review list).
- DNS zone migration/import from another registrar beyond transfer-in status links.

## 6. Relationship to other requests

- **New request checked (2027-01-02):** `FEATURE_INTENT.md` (Request 3) and `FEATURE_SPEC.md` (Part B) contain **`MIDAS-NEWS-001` — Food E-Commerce Newsletter Merchandising, Media Library & AI Content Engine** (catalog sync, media library, AI merchandising planner, food lifestyle images, structured newsletter blocks, attribution/experiments). It is already captured in those files; this domain-purchase intent is complementary — it gives users the custom domain that hosts their storefront/newsletter and branded sending domain.
- **`MIDAS-TXN-001`** (transactional email) and **Pyro lead connection** are implemented; purchased/managed domains can later be used for transactional senders and project allow-lists.

---

# INTENT.md — System Philosophy, Mission & Functional Architecture

## 1. VISION & PURPOSE
MIDAS (Autonomous Email Management System) is an enterprise deliverability-first outbound sales and audience infrastructure. The platform eliminates the structural failure modes of modern email communication:
1. **Spam Fingerprinting:** Eliminates identical byte signatures via recursive Spintax `{Choice A|Choice B}` and variable fallbacks `{{name|there}}`.
2. **Domain Reputation Burnout:** Decouples root DNS credentials (`Domain`) from individual sending inboxes (`Sender`), enforcing warmup curves and daily quotas per mailbox.
3. **Delivery Bursts & Multi-Scheduler Spikes:** Enforces a bounded queue drainer (strictly capped at 5 sends per tick with a 20-second per-sender cooldown window) to protect sender health across overlapping schedulers (Vercel Cron + GitHub Actions + QStash).
4. **Siloed Inbound vs. Outbound:** Bridges cold prospecting sequences with permission-based newsletter publishing in one deliverability-controlled engine.

---

## 2. SYSTEM ARCHITECTURE & DOMAIN MODEL

### A. The Dual-Engine Topology (Campaigns vs. Town Crier)
The platform encapsulates two synchronized engines under a unified workspace:
- **MIDAS Campaigns (Outbound Engine):**
  - Designed for cold sales outreach.
  - Rotates horizontally across secondary burner mailboxes to respect daily sending limits (20–40 emails/day/mailbox).
  - Evaluates prospect replies via an autonomous State-Graph Engine (`sequenceAgent.service.ts`) that freezes sequences on Out-of-Office responses and generates contextual objection responses.
- **MIDAS Town-Crier (Inbound / Audience Engine):**
  - Designed for permission-based audience capture and newsletter publishing.
  - Operates via **Gong Channels** (dedicated publication streams with welcome autoresponders, cadence preferences, and Clerk-style embed themes).
  - Binds to a **Dedicated Brand Mailbox** (`community@domain.com`), completely isolating newsletter sending volume from cold sales mailboxes.
+---------------------------------------------------------------------------------------------------+
| THE MIDAS ECOSYSTEM |
+---------------------------------------------------------------------------------------------------+
| TENANT ROOT (User / Settings) |
| - Clerk User Session & RBAC |
| - Unified Scoped API Keys (midas_live_...) with permissions (, campaigns:, town_crier:*) |
| - Real-Time Notification Center (Inbound prospect replies + broadcast deliveries) |
| - Bi-Directional Webhooks (Dispatches lead.replied and gong.subscribed) |
+---------------------------------+---------------------------------+-------------------------------+
| |
▼ ▼
+---------------------------------------------------+ +---------------------------------------------+
| MIDAS CAMPAIGNS (Outbound) | | MIDAS TOWN-CRIER (Inbound) |
+---------------------------------------------------+ +---------------------------------------------+
| • DB: Campaign, Lead, Draft, PendingEmail | | • DB: Gong, Recipient, Broadcast, QueueItem |
| • API: /api/campaigns, /api/leads | | • API: /api/town-crier, /api/public/... |
| • Logic: Horizontal Mailbox Rotation | | • Logic: Dedicated Single Brand Mailbox |
| (Cycles secondary burners to stay under 40/day) | ( community@ domain isolation) |
| • Safety: 5-send sweep cap, 20s sender cooldown | | • Safety: Fair-share 50% capacity cap |
| • AI: State-Graph objection & OOO handler | | • Autoresponder: Sub-60s welcome deal email |
+---------------------------------------------------+ +---------------------------------------------+
Code
### B. The Domain vs. Sender Hierarchy
- **`Domain` (DNS & Credential Identity):** Represents the root domain or subdomain authenticated in Mailgun/ESP (DKIM, SPF, MX, Tracking, BIMI, DMARC). If a domain's bounce rate hits 5% or complaint rate hits 0.3%, an automated circuit breaker trips the status to `paused_health_risk`.
- **`Sender` (Mailbox Identity & Quota):** Represents an individual inbox (e.g., `sales@outreach.domain.com` or `community@domain.com`). Warmup schedules (`warmupDay`), daily sending caps (`dailyLimit`), and intraday send counters (`sentCountToday`) are enforced at the Sender level.
- **`CampaignSender`:** Junction model rotating active senders across campaigns.

### C. Developer-First Ergonomics (The 1-Line Embed Standard)
To eliminate custom modal boilerplate:
1. **Universal Drop-In Script (`/widget.js`):** Derives backend origin dynamically, binds click events globally via document-level delegation, and isolates styling inside native Shadow DOM.
2. **Progressive Profiling & Dynamic Schemas:** Modals dynamically render input fields (`name`, `email`, `company`, `cadence`) and boolean toggle switches with conditional follow-up expansions based on declarative attributes (`data-fields`, `data-schema`).
3. **Isomorphic NPM Package (`@midas-aem/client`):** Subpath exports for pure Node.js environments (`.`) and first-party React components (`./react`) with automatic `MIDAS_API_KEY` environment variable resolution.