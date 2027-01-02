<!-- GENERATED. DO NOT EDIT. Run `npm run docs:generate`. Source: server/registry/mcp.json + package.json -->
# MIDAS Registry Reference

- App version: `3.4.0`
- Client SDK version: `3.4.0`
- Default MCP protocol version: `2026-07-28`
- Supported MCP protocol versions: `2026-07-28`, `2025-06-18`, `2025-03-26`, `2024-11-05`
- MCP tools: 47 (read-only: 20, write/destructive: 27)

## MCP tools

| Tool | Access | Required scope | Description |
| --- | --- | --- | --- |
| `midas_list_gongs` | read | `town_crier:read` | List all newsletter/publication Gong channels, slugs, publishable keys, and subscriber counts. |
| `midas_list_broadcasts` | read | `town_crier:read` | List draft, scheduled, queued, and published newsletter issues or web essays across Gongs. |
| `midas_list_subscribers` | read | `town_crier:read` | List Town Crier subscribers filtered by status, Gong channel, or tag. |
| `midas_list_campaigns` | read | `campaigns:read` | List all cold outbound sequences with lead counts, draft counts, and statuses. |
| `midas_list_leads` | read | `leads:read` | Query leads in the workspace filtered by campaignId or status, including enrichment and signal hooks. |
| `midas_list_domains_senders` | read | `domains:read` | Inspect connected Mailgun/Resend/SMTP domains, bounce health, and active Sender mailboxes with daily quota usage. |
| `midas_list_knowledge_bases` | read | `knowledge:read` | List Knowledge Bases and their indexed URL/PDF/text resources used for AI grounding. |
| `midas_list_artifacts` | read | `campaigns:read` | List registered {{artifact:slug}} smart links and uploaded files (with scan status and delivery mode) scoped to campaigns, Gongs, or newsletter broadcasts. |
| `midas_list_inbox_threads` | read | `inbox:read` | Fetch recent prospect conversations, AI reply intent classifications, and OOO freeze statuses. |
| `midas_create_gong_channel` | write | `town_crier:write` | Create a dedicated Gong newsletter or personal essay channel with auto-provisioned midas_pk_ key and optional welcome autoresponder. |
| `midas_get_embed_snippet` | read | `town_crier:read` | Generate copy-paste HTML Shadow-DOM modal, Next.js App Router proxy, and React component snippets pre-filled with midas_pk_. |
| `midas_subscribe_contact` | write | `town_crier:write` | Subscribe or update a single contact onto a Gong channel, triggering welcome autoresponder and cross-engine cold protection. |
| `midas_draft_newsletter_issue` | write | `town_crier:write` | Create a newsletter or web essay draft (using Anti-Slop PersonalNewsletterSkill if topic is given, or explicit subject/body). |
| `midas_draft_article` | write | `town_crier:write` | Researches nothing from the web; plans an outline, writes each section grounded only in the Knowledge Base, adds an FAQ and meta data, and saves a WEB_ONLY draft. Flags numbers and claims a human must verify. Takes a few minutes. |
| `midas_update_newsletter_issue` | write | `town_crier:write` | Edit subject, body, slug, excerpt, coverImageUrl, or deliveryMode of an existing DRAFT broadcast. |
| `midas_publish_newsletter_issue` | write | `town_crier:send` | Publish a broadcast as WEB_ONLY (immediate archive + RSS) or EMAIL_AND_WEB. EMAIL_AND_WEB requires confirmSend: true after reviewing preview & recipient count. |
| `midas_preview_email` | read | `campaigns:read` | Render copy against a sample/real lead, return Deliverability Score + Anti-Slop warnings, and optionally send a preview to the owner email. |
| `midas_create_campaign` | write | `campaigns:write` | Create a new cold outbound sequence and synthesize initial Adaptive Outbound Draft Portfolio. |
| `midas_update_campaign` | write | `campaigns:write` | Update name, context, objective, senderName, active hours, or recipient local timezone optimization. |
| `midas_upsert_followup_steps` | write | `campaigns:write` | Configure cumulative follow-up delay stages (e.g. step 1 day 3, step 2 day 7) for a campaign. |
| `midas_generate_campaign_draft` | write | `campaigns:write` | Generate intelligent multi-tier drafts (ULTRA + STANDARD + MINIMAL based on cohort variable coverage) with Anti-Slop filtering. |
| `midas_enroll_leads` | write | `campaigns:write` | Upsert/attach prospect leads onto a cold campaign and reconcile the dispatch queue. Requires confirmSend: true because it can activate the campaign and start sending. |
| `midas_control_campaign` | write | `campaigns:write` | Pause or resume a campaign immediately, or trigger a <=5-email dispatch_now sweep (requires confirmSend: true). |
| `midas_reply_inbox_thread` | write | `inbox:write` | Send a direct threaded email reply to a prospect. Requires confirmSend: true after user approval. |
| `midas_bulk_import_subscribers` | write | `town_crier:write` | Import multiple newsletter subscribers cleanly with blocklist filtering and Gong tag assignment. |
| `midas_list_suppression` | read | `leads:read` | List workspace suppression rules with their scope (all, cold_outreach, newsletter) and optional reason. Read-only. |
| `midas_manage_suppression` | destructive | `leads:write` | List, add, or remove scoped email/domain suppression rules. Scope defaults to all; use newsletter or cold_outreach to suppress only one channel. |
| `midas_track_event` | write | `events:write` | Emit a SaaS behavioral product event to trigger matching transactional emails, Gong subscriptions, or campaigns. |
| `midas_ingest_signal` | write | `events:write` | Push Clay, Stripe, GitHub, or hiring signals onto a Lead for {{signals.summary}} personalization and rule triggers. |
| `midas_send_sandbox_test` | write | `campaigns:write` | Send a live test email via MIDAS Zero-Setup Sandbox strictly to the authenticated workspace owner email. |
| `midas_create_artifact` | write | `campaigns:write` | Register a tracked {{artifact:slug}} smart resource link with optional AI usage instructions, delivery mode, and one-time rules. External links always resolve as tracked links; MIME attachments are for newsletters and Gongs only. |
| `midas_get_campaign_health` | read | `campaigns:read` | Read cold outreach campaigns, pending queue depth, sent totals, and active sender counts. |
| `midas_get_campaign_analytics` | read | `analytics:read` | Read Positive Reply %, OOO count, open/click/bounce/unsub rates, step attribution, and per-ISP health. |
| `midas_get_town_crier_analytics` | read | `analytics:read` | Read subscriber totals, 30-day net growth, churn, Cart Recovery conversion rate, Embed ECR %, and top UTM sources. |
| `midas_generate_image` | write | `campaigns:write` | Generate an original editorial image tailored to an article, newsletter or campaign context (title, summary, section, audience, keywords, brand colours). Returns a hosted image URL and deterministic alt text. Costs 5 AI credits. |
| `midas_github_integration_status` | read | `integrations:read` | Confirm whether the workspace GitHub account is connected, whether the token or app installation can access repositories, and which integration presets the current plan allows. |
| `midas_plan_website_integration` | write | `integrations:write` | Inspect a GitHub repository with bounded context, detect existing MIDAS code, and generate a reviewed blog, newsletter capture or custom integration plan. The plan is saved for approval and does not modify the repository or open a pull request. |
| `midas_open_website_integration_pr` | destructive | `integrations:write` | Open a GitHub pull request from a saved integration plan. Requires confirmSend: true and a person's approval in MIDAS Approvals; the REST open-pr route stays dashboard-session only. |
| `midas_send_transactional_email` | write | `transactional:send` | Send an operational or transactional email through the workspace's verified Brevo sender using a stored template or inline subject/html. Preview safely with dryRun: true, or simulate without a provider call. Live sends require confirmSend: true (and human approval for outside agents). |
| `midas_preview_transactional_template` | read | `templates:read` | Render a transactional template with supplied or sample variables without sending anything. |
| `midas_list_transactional_logs` | read | `transactional:read` | List transactional/operational email delivery logs with status summary and filters. |
| `midas_list_email_templates` | read | `templates:read` | List transactional/operational email templates configured in the workspace project. |
| `midas_list_campaign_drafts` | read | `campaigns:read` | List campaign drafts (subject, body, useCase, stepNumber, isActive) for the workspace's campaign. |
| `midas_update_campaign_draft` | write | `campaigns:write` | Update subject, body, active state, useCase or stepNumber on a campaign draft without sending anything. |
| `midas_create_campaign_draft` | write | `campaigns:write` | Create a custom initial or follow-up campaign draft with explicit subject and body. |
| `midas_delete_campaign_draft` | destructive | `campaigns:write` | Delete a draft from a campaign. |
| `midas_refresh_campaign_queue` | write | `campaigns:write` | Re-personalize pending queued emails from the campaign's active drafts. |

## Webhook events

- Events: 20
- Signature header: `X-Midas-Signature`

| Event | Category | Description |
| --- | --- | --- |
| `magnet.captured` | Town Crier | Fired when a visitor's partial details are captured on a Gong form or embed, before signup completes. |
| `magnet.completed` | Town Crier | Fired when an individual subscriber completes a Gong signup through an immediate subscribe, double opt-in confirmation, or cart recovery. |
| `email.delivered` | Deliverability | Fired when the receiving mail server accepts a message. messageType and related IDs identify cold outreach, sequence, newsletter, welcome, double opt-in, or recovery mail. |
| `gong.subscribed` | Town Crier | Fired when a subscriber joins a Gong through a single signup or bulk import. |
| `gong.unsubscribed` | Town Crier | Fired when a subscriber opts out of a Gong or newsletter. |
| `gong.abandoned` | Town Crier | Fired when a cart-recovery email is sent for an incomplete Gong signup. |
| `lead.replied` | Outbound | Fired when a lead replies to a cold campaign email. |
| `lead.bounced` | Deliverability | Fired when a cold outreach email bounces or fails delivery. |
| `lead.unsubscribed` | Outbound | Fired when a lead is suppressed after a spam complaint. |
| `deal.booked` | Outbound | Fired when a tracked link in a cold outreach email is clicked. |
| `deliverability.circuit_tripped` | Deliverability | Fired when a sending domain trips the bounce or complaint circuit breaker and is paused. |
| `event.tracked` | Automation | Fired when a behavioral or transactional event is accepted by the event engine. |
| `article.published` | Town Crier | Fired when a web-only essay is published to the public blog archive, for any website or headless blog that subscribes. |
| `webhook.test` | System | Fired by the Test Ping button to verify endpoint reachability and signature verification. |
| `transactional.sent` | Transactional | Fired when a transactional or operational email is accepted by the ESP provider. |
| `transactional.delivered` | Transactional | Fired when the ESP reports that a transactional or operational email was delivered. |
| `transactional.bounced` | Transactional | Fired when the ESP reports a hard bounce, block or invalid address for a transactional email. The recipient is added to the all-scope blocklist. |
| `transactional.complained` | Transactional | Fired when the ESP reports a spam complaint for a transactional email. The recipient is added to the all-scope blocklist. |
| `transactional.failed` | Transactional | Fired when a transactional email send fails permanently after bounded retries. |
| `transactional.suppressed` | Transactional | Fired when a transactional email is not sent because the recipient is suppressed (all-scope blocklist, prior hard bounce or complaint). |
