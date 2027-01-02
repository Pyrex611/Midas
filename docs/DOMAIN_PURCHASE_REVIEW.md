# Domain Purchase Flow Review & Mailing-Setup Brainstorm

_Review date: 2027-01-02 · Scope: `MIDAS-DOM-001` phase 1 implementation (`server/services/registrar.service.ts`, `/api/registrar/*`, `RegistrarOrder`)_

## Executive insight

**Buying a domain only grants ownership. It does not make the domain able to send or receive email.** The current phase-1 flow stops at Vercel Registrar purchase + `Domain` row with `status: pending_setup`. That is correct for ownership, but it is not "mail-ready": a purchased domain has Vercel's default nameservers, **no MX / SPF / DKIM / DMARC records**, no connected ESP credentials, no verified sending mailbox, and no warmup or send-test pass. Users must be guided (and ideally automated) through a separate **mailing setup** pipeline before campaigns, transactional email, or Town Crier can use it.

## 1. Flow scrutiny — what the current purchase flow does and does not do

| Step | Current behaviour (phase 1) | Gap / risk |
| --- | --- | --- |
| Search | `POST /api/registrar/search` → live Vercel public search; normalised base price, renewal, `platformFee`, `totalPrice` | Markup is quoted in search only; there is no checkout/payment capture yet (billing rail pending). `totalPrice` assumes `years=1`; `buy` multiplies base `price` by `years` but fee uses min/max per order not per year — confirm billing formula. |
| Contact | Validates standard fields, E.164 phone, ISO country; exposes contact-schema endpoint | `buy` does not fetch TLD contact schema and does not require `additional` fields before calling Vercel; Vercel will reject late with `additional_contact_info_required`. Registrant email auto-verify vs 15-day `clientHold` is not warned in the buy response. |
| Buy | Re-quotes, checks `expectedPrice`, creates `RegistrarOrder`, calls Vercel `/buy`, stores `vercelOrderId`, encrypts contact, audits | No payment authorization/charge before spending platform money; `DOMAIN_PURCHASE_ENABLED=true` or admin is the only gate. No per-day spend cap yet. Client must send base `price * years` (not marked-up total) as `expectedPrice` — document clearly to avoid mismatches. |
| Order sync | Lazy sync on `GET /api/registrar/orders/:id`; completed order auto-creates `Domain(status=pending_setup)` | No background poller; if nobody polls, the Domain row and completion audit only appear when the order is fetched. `dns_provider`, nameserver state, and Vercel project attachment are not set. |
| Domain record | New `Domain` has `espProvider: mailgun`, `status: pending_setup`, no `mailgunApiKeyEncrypted`, no DNS records | **Not mail-ready.** DNS Doctor/mailbox wizard must run next; the user is not told this in the purchase response. Nameservers remain Vercel defaults unless changed; Vercel DNS API adapter can write records only once a DNS provider/ESP is chosen. |
| DNS records | Direct Vercel DNS CRUD for managed domains | Does not run protected-record/SPF-merge rules from `dnsProvisioning.service.ts`; bypasses DNS Doctor guards. Should route through shared rule helpers or expose preview/diff. |
| Renewal | `POST /domains/:domain/renew` forwards expectedPrice/years/contact | Same markup/payment gap; renewal markup and price-change confirmation need surfacing before charge. |

### Recommended fixes before public launch (priority order)

1. **Money gate**: require a successful billing/credit authorization for `totalPrice` before calling Vercel buy/renew; enforce per-user daily spend/order caps; never auto-retry `buy` on timeout (reconcile by order/intent).
2. **Contact schema enforcement**: call `/contact-info/schema` in `buy`/`renew`, validate required `additional` fields, and return auto-verify/clientHold guidance based on registrant email vs Vercel account email.
3. **Order poller**: use the durable worker/cron (`/api/cron/jobs` or a small registrar sync handler) to advance `ORDERED` orders and create the Domain row without requiring a user poll.
4. **Mailing-readiness state machine** (below) surfaced on the order success screen and Domains page.
5. **DNS mutation safety**: reuse `dnsProvisioning` SPF-merge/DMARC-create-only/DKIM/MX protections instead of raw record writes for MIDAS-managed records.

## 2. Mailing setup brainstorm — ownership vs mail-readiness

Model a purchased domain as a lifecycle with explicit states (persist on `Domain` or derive from existing fields):

```
PURCHASED → NAMESERVERS_ACTIVE → ESP_CONNECTED → DNS_VERIFIED → MAILBOX_READY → WARMUP / TEST_PASSED → MAIL_READY
```

- **PURCHASED**: Vercel order completed; Domain row exists (`pending_setup`). Only ownership is true.
- **NAMESERVERS_ACTIVE**: registrar nameservers point to the DNS host we manage (Vercel DNS by default; or Cloudflare/external). Check delegation before showing DNS records as effective.
- **ESP_CONNECTED**: choose a delivery path:
  - **MIDAS managed sender**: zero setup for transactional/operational alerts, but From is `notifications@hello.pyrexxai.com` (or managed domain); the purchased domain is not yet the sender. Good default for "get first email out" while custom mail setup continues.
  - **Custom sending domain**: connect Mailgun/Resend (and later platform-managed subdomain) or Custom SMTP with mailbox credentials. For purchased domains on Vercel DNS, auto-provision SPF, DKIM, MX and tracking CNAMEs via the Vercel adapter once ESP credentials exist.
  - **Mailbox-only / receiving**: if the user wants human inboxes (Google Workspace/Microsoft/Zoho), add provider MX/TXT records instead; MIDAS warmup/sender pool is separate.
- **DNS_VERIFIED**: DNS Doctor passes SPF (single record), DKIM, DMARC, MX, tracking; surface per-record pass/fix and one-click apply on Vercel DNS.
- **MAILBOX_READY**: at least one active `Sender` (mailbox) exists at the domain and is assigned to the campaign/project; `sendTestPassedAt` set after a real test email to the user's own inbox.
- **WARMUP / TEST_PASSED**: warmup schedule and first send-test gate; only then show "Ready for campaigns / transactional send".

### Product/UX recommendations

- After purchase completes, show a **"Domain bought — set up email"** checklist instead of a generic success state: (1) DNS connected / nameservers, (2) connect ESP or choose MIDAS managed sender, (3) add mail DNS records (auto-apply when Vercel DNS), (4) verify domain, (5) create mailbox + send test.
- Label the bought domain clearly as **"Mail not set up yet"** until `MAIL_READY`; do not let the campaign launch pre-flight treat `pending_setup` as ready.
- Offer **two paths**: "Quick start (MIDAS managed delivery)" for immediate alerts, and "Use my domain" for branded sending (requires ESP/DNS/mailbox). Auto-run DNS provisioning once ESP credentials are present.
- For transactional senders: a purchased domain can later be connected as a Brevo/Mailgun sending domain; `Project.allowedFromDomains`/`defaultFromEmail` should be updated only after verification.
- Receiving: ask whether the user needs mailboxes; if yes, guide MX setup (Google/Microsoft) instead of MIDAS cold-outreach MX; avoid pointing MX at Mailgun unless receiving is actually configured.

## 3. Markup recommendation (what to add to the displayed price)

**Principle:** show Vercel's at-cost base price transparently, add one explicit platform fee, and pass **only the base price** as `expectedPrice` to Vercel. Charge `totalPrice` (base + fee + tax) through billing.

### Recommended default: 15% platform fee, $2 minimum, $50 maximum (per order)

- Covers payment processing (~2.9% + fixed), refunds/chargebacks, support, registrar integration maintenance and currency/tax handling while staying close to normal registrar retail markups.
- Minimum $2 protects small domains (.com ~$11.90 → fee $2 → **$13.90** instead of $1.79).
- Maximum $50 prevents a huge markup on premium domains (e.g., $2,000 premium → capped $50 rather than $300); consider special handling/approval for premium domains (`premium: true`) instead of automatic sale.
- Renewals use the **same fee rule on `renewalPrice`** and must be displayed at purchase time (e.g., `.com` renewal total shown next to registration total).
- Configurable via env: `DOMAIN_MARKUP_PERCENT` (default 15), `DOMAIN_MARKUP_MIN_USD` (2), `DOMAIN_MARKUP_MAX_USD` (50) — already implemented in `domainMarkupConfig()` / `domainPlatformFee()` and returned as `platformFee`/`totalPrice`/`renewalPlatformFee`/`renewalTotalPrice` in `POST /api/registrar/search`.
- Checkout copy: line items **Registration (1 yr) $11.90 + Platform fee $2.00 = $13.90 today**, plus **Renews at $13.90/year**; taxes (if any) shown separately; never hide auto-renew. Example for a 2-year purchase: base `11.90×2 = $23.80`; decide whether the fee is once per order ($2) or per year ($4) — recommended **per order** (simpler, implemented), disclose "one-time platform fee per order".
- Refund/transfer-out policy: state that registrar fees are non-refundable after registration completes and provide transfer-out/auth-code guidance (ICANN 60-day lock).
