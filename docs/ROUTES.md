<!-- GENERATED. DO NOT EDIT. Run `npm run docs:generate`. Source: server/app.ts + server/routes/**/*.ts -->
# MIDAS Route Manifest

- Routes: 375

| Method | Path | Auth | Scopes | Description | Source |
| --- | --- | --- | --- | --- | --- |
| GET | `/.well-known/mcp-registry-auth` | public | — | GET /.well-known/mcp-registry-auth | `server/routes/seo.routes.ts` |
| GET | `/.well-known/mcp.json` | public | — | GET /.well-known/mcp.json | `server/routes/seo.routes.ts` |
| GET | `/.well-known/oauth-authorization-server` | public | — | GET /.well-known/oauth-authorization-server | `server/routes/seo.routes.ts` |
| GET | `/.well-known/oauth-protected-resource` | public | — | GET /.well-known/oauth-protected-resource | `server/routes/seo.routes.ts` |
| GET | `/.well-known/oauth-protected-resource/api/mcp` | public | — | GET /.well-known/oauth-protected-resource/api/mcp | `server/routes/seo.routes.ts` |
| GET | `/.well-known/oauth-protected-resource/mcp` | public | — | GET /.well-known/oauth-protected-resource/mcp | `server/routes/seo.routes.ts` |
| GET | `/.well-known/openid-configuration` | public | — | GET /.well-known/openid-configuration | `server/routes/seo.routes.ts` |
| GET | `/api/admin/access-status` | user | — | Get admin access status | `server/routes/admin.routes.ts` |
| GET | `/api/admin/domains` | admin | — | List all domains | `server/routes/admin.routes.ts` |
| POST | `/api/admin/domains/:id/pause` | admin | — | Pause domain | `server/routes/admin.routes.ts` |
| POST | `/api/admin/domains/:id/unpause` | admin | — | Unpause domain | `server/routes/admin.routes.ts` |
| GET | `/api/admin/funnel` | admin | — | Get activation funnel | `server/routes/admin.routes.ts` |
| POST | `/api/admin/locks/:name/clear` | admin | — | Clear cron lock | `server/routes/admin.routes.ts` |
| GET | `/api/admin/logs` | admin | — | List system logs | `server/routes/admin.routes.ts` |
| POST | `/api/admin/migration/neon-to-supabase` | admin | — | POST /api/admin/migration/neon-to-supabase | `server/routes/migration.routes.ts` |
| GET | `/api/admin/migration/tables` | admin | — | GET /api/admin/migration/tables | `server/routes/migration.routes.ts` |
| GET | `/api/admin/services-health` | admin | — | Get system services health | `server/routes/admin.routes.ts` |
| GET | `/api/admin/stats` | admin | — | Get platform stats | `server/routes/admin.routes.ts` |
| POST | `/api/admin/unlock` | user | — | Unlock admin access | `server/routes/admin.routes.ts` |
| GET | `/api/admin/users` | admin | — | List users | `server/routes/admin.routes.ts` |
| POST | `/api/admin/users/:id/admin` | admin | — | Toggle user admin | `server/routes/admin.routes.ts` |
| POST | `/api/ai/add-model` | user | — | Add model to provider | `server/routes/ai.routes.ts` |
| POST | `/api/ai/agent-command` | user | — | Run homepage agent command | `server/routes/ai.routes.ts` |
| POST | `/api/ai/agent-jobs` | user | — | Start agent job | `server/routes/ai.routes.ts` |
| GET | `/api/ai/agent-jobs/:id` | user | — | Get agent job | `server/routes/ai.routes.ts` |
| POST | `/api/ai/confirm` | user | — | Confirm provider | `server/routes/ai.routes.ts` |
| GET | `/api/ai/diagnostics` | user | — | Get aidiagnostics | `server/routes/ai.routes.ts` |
| POST | `/api/ai/extract-voice-persona` | user | — | Extract voice persona endpoint | `server/routes/ai.routes.ts` |
| GET | `/api/ai/integrations` | user | — | Get confirmed integrations | `server/routes/ai.routes.ts` |
| DELETE | `/api/ai/integrations/:id` | user | — | Delete integration | `server/routes/ai.routes.ts` |
| DELETE | `/api/ai/integrations/:id/models` | user | — | Delete model | `server/routes/ai.routes.ts` |
| POST | `/api/ai/optimize-context` | user | — | Optimize context | `server/routes/ai.routes.ts` |
| POST | `/api/ai/switch-active` | user | — | Switch active provider and model | `server/routes/ai.routes.ts` |
| POST | `/api/ai/test` | user | — | Test aiconfiguration | `server/routes/ai.routes.ts` |
| POST | `/api/ai/transcribe` | user | — | Transcribe voice command | `server/routes/ai.routes.ts` |
| GET | `/api/api-keys` | user | — | List workspace api keys | `server/routes/apiKey.routes.ts` |
| POST | `/api/api-keys` | user | — | Create workspace api key | `server/routes/apiKey.routes.ts` |
| DELETE | `/api/api-keys/:id` | user | — | Revoke workspace api key | `server/routes/apiKey.routes.ts` |
| GET | `/api/api-keys/:id/reveal` | user | — | Reveal workspace api key | `server/routes/apiKey.routes.ts` |
| GET | `/api/approvals` | user | — | GET /api/approvals | `server/routes/approval.routes.ts` |
| POST | `/api/approvals/:id/decision` | user | — | POST /api/approvals/:id/decision | `server/routes/approval.routes.ts` |
| GET | `/api/artifacts` | user_or_api_key | `campaigns:read` | GET /api/artifacts | `server/routes/artifact.routes.ts` |
| DELETE | `/api/artifacts/:id` | user_or_api_key | `campaigns:write` | DELETE /api/artifacts/:id | `server/routes/artifact.routes.ts` |
| GET | `/api/artifacts/:id/events` | user_or_api_key | `campaigns:read` | GET /api/artifacts/:id/events | `server/routes/artifact.routes.ts` |
| POST | `/api/artifacts/adaptive` | user_or_api_key | `campaigns:write` | POST /api/artifacts/adaptive | `server/routes/artifact.routes.ts` |
| PUT | `/api/artifacts/adaptive/:id` | user_or_api_key | `campaigns:write` | PUT /api/artifacts/adaptive/:id | `server/routes/artifact.routes.ts` |
| POST | `/api/artifacts/adaptive/:id/preview` | user_or_api_key | `campaigns:read` | POST /api/artifacts/adaptive/:id/preview | `server/routes/artifact.routes.ts` |
| POST | `/api/artifacts/finalize` | user_or_api_key | `campaigns:write` | Finalize handler | `server/routes/artifact.routes.ts` |
| POST | `/api/artifacts/link` | user_or_api_key | `campaigns:write` | POST /api/artifacts/link | `server/routes/artifact.routes.ts` |
| POST | `/api/artifacts/upload` | user_or_api_key | `campaigns:write` | POST /api/artifacts/upload | `server/routes/artifact.routes.ts` |
| POST | `/api/artifacts/upload-url` | user_or_api_key | `campaigns:write` | POST /api/artifacts/upload-url | `server/routes/artifact.routes.ts` |
| POST | `/api/artifacts/upload/complete` | user_or_api_key | `campaigns:write` | Finalize handler | `server/routes/artifact.routes.ts` |
| GET | `/api/artifacts/usage` | user_or_api_key | `campaigns:read` | GET /api/artifacts/usage | `server/routes/artifact.routes.ts` |
| POST | `/api/auth/register-password` | public | — | POST /api/auth/register-password | `server/routes/authChallenge.routes.ts` |
| POST | `/api/auth/send-challenge` | public | — | POST /api/auth/send-challenge | `server/routes/authChallenge.routes.ts` |
| POST | `/api/billing/cancel` | user | — | POST /api/billing/cancel | `server/routes/billing.routes.ts` |
| POST | `/api/billing/checkout` | user | — | POST /api/billing/checkout | `server/routes/billing.routes.ts` |
| GET | `/api/billing/status` | user | — | GET /api/billing/status | `server/routes/billing.routes.ts` |
| GET | `/api/campaigns` | user_or_api_key | `campaigns:read` | Get campaigns | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns` | user_or_api_key | `campaigns:write` | Create campaign | `server/routes/campaign.routes.ts` |
| GET | `/api/campaigns/:campaignId/drafts` | user_or_api_key | `campaigns:read` | Get campaign drafts | `server/routes/campaign.routes.ts` |
| PUT | `/api/campaigns/:campaignId/drafts/:draftId` | user_or_api_key | `campaigns:write` | Update draft | `server/routes/campaign.routes.ts` |
| DELETE | `/api/campaigns/:campaignId/drafts/:draftId` | user_or_api_key | `campaigns:write` | Delete draft | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:campaignId/drafts/adaptive-portfolio` | user_or_api_key | `campaigns:write` | Generate adaptive draft portfolio | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:campaignId/drafts/custom` | user_or_api_key | `campaigns:write` | Create custom draft | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:campaignId/drafts/generate` | user_or_api_key | `campaigns:write` | Generate campaign draft | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:campaignId/drafts/test-preview` | user_or_api_key | `campaigns:write` | Send campaign draft preview to self | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:campaignId/leads/:leadId/generate-reply-draft` | user_or_api_key | `campaigns:write` | Generate reply draft | `server/routes/campaign.routes.ts` |
| GET | `/api/campaigns/:campaignId/leads/:leadId/preview/:draftId` | user_or_api_key | `campaigns:read` | Preview lead with draft | `server/routes/campaign.routes.ts` |
| GET | `/api/campaigns/:campaignId/leads/:leadId/reply-draft` | user_or_api_key | `campaigns:read` | Get reply draft | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:campaignId/leads/:leadId/send` | user_or_api_key | `campaigns:write` | Send lead email | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:campaignId/leads/:leadId/send-reply-draft` | user_or_api_key | `campaigns:write` | Send reply draft | `server/routes/campaign.routes.ts` |
| GET | `/api/campaigns/:campaignId/leads/:leadId/thread` | user_or_api_key | `campaigns:read` | Get lead email thread | `server/routes/campaign.routes.ts` |
| PUT | `/api/campaigns/:campaignId/scheduled/:pendingId` | user_or_api_key | `campaigns:write` | Update scheduled email | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:campaignId/scheduled/:pendingId/send-now` | user_or_api_key | `campaigns:write` | Send scheduled email now | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:campaignId/steps/:stepNumber/generate-draft` | user_or_api_key | `campaigns:write` | Generate step draft | `server/routes/campaign.routes.ts` |
| GET | `/api/campaigns/:id` | user_or_api_key | `campaigns:read` | Get campaign details | `server/routes/campaign.routes.ts` |
| PUT | `/api/campaigns/:id` | user_or_api_key | `campaigns:write` | Update campaign | `server/routes/campaign.routes.ts` |
| DELETE | `/api/campaigns/:id` | user_or_api_key | `campaigns:write` | Delete campaign | `server/routes/campaign.routes.ts` |
| PUT | `/api/campaigns/:id/active-hours` | user_or_api_key | `campaigns:write` | Update active hours | `server/routes/campaign.routes.ts` |
| PUT | `/api/campaigns/:id/auto-reply` | user_or_api_key | `campaigns:write` | Update auto reply | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/dispatch-now` | user_or_api_key | `campaigns:write` | Dispatch campaign now | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/drafts/grade` | user_or_api_key | `campaigns:read` | Grade campaign draft | `server/routes/campaign.routes.ts` |
| GET | `/api/campaigns/:id/followup-steps` | user_or_api_key | `campaigns:read` | Get follow up steps | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/followup-steps` | user_or_api_key | `campaigns:write` | Set follow up steps | `server/routes/campaign.routes.ts` |
| DELETE | `/api/campaigns/:id/followup-steps/:stepId` | user_or_api_key | `campaigns:write` | Delete follow up step | `server/routes/campaign.routes.ts` |
| GET | `/api/campaigns/:id/health` | user_or_api_key | `campaigns:read` | Get campaign health | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/invites` | user_or_api_key | `campaigns:write` | Create invite | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/leads` | user_or_api_key | `campaigns:write` | Add leads to campaign | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/pause` | user_or_api_key | `campaigns:write` | Pause campaign | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/reconcile-queue` | user_or_api_key | `campaigns:write` | Reconcile queue endpoint | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/repersonalize-queue` | user_or_api_key | `campaigns:write` | Repersonalize campaign queue | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/resume` | user_or_api_key | `campaigns:write` | Resume campaign | `server/routes/campaign.routes.ts` |
| PUT | `/api/campaigns/:id/send-hour` | user_or_api_key | `campaigns:write` | Update send hour | `server/routes/campaign.routes.ts` |
| GET | `/api/campaigns/:id/senders` | user_or_api_key | `campaigns:read` | Get campaign senders | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/:id/senders` | user_or_api_key | `campaigns:write` | Add sender to campaign | `server/routes/campaign.routes.ts` |
| DELETE | `/api/campaigns/:id/senders/:senderId` | user_or_api_key | `campaigns:write` | Remove sender from campaign | `server/routes/campaign.routes.ts` |
| PUT | `/api/campaigns/:id/strategy` | user_or_api_key | `campaigns:write` | Update campaign strategy | `server/routes/campaign.routes.ts` |
| POST | `/api/campaigns/invites/:token/accept` | user_or_api_key | `campaigns:write` | Accept invite | `server/routes/campaign.routes.ts` |
| GET | `/api/campaigns/invites/my` | user_or_api_key | `campaigns:read` | Get my invites | `server/routes/campaign.routes.ts` |
| GET | `/api/catalog/items` | user_or_api_key | `town_crier:read` | List catalog items | `server/routes/merchandising.routes.ts` |
| GET | `/api/catalog/media` | user_or_api_key | `town_crier:read` | List media assets | `server/routes/merchandising.routes.ts` |
| GET | `/api/catalog/sources` | user_or_api_key | `town_crier:read` | List catalog sources | `server/routes/merchandising.routes.ts` |
| POST | `/api/catalog/sources` | user_or_api_key | `town_crier:write` | Create catalog source | `server/routes/merchandising.routes.ts` |
| POST | `/api/catalog/sources/:id/sync` | user_or_api_key | `town_crier:write` | Sync catalog source | `server/routes/merchandising.routes.ts` |
| GET | `/api/cli/whoami` | user_or_api_key | — | GET /api/cli/whoami | `server/routes/cli.routes.ts` |
| GET | `/api/config` | public | — | GET /api/config | `server/routes/config.routes.ts` |
| POST | `/api/content/consolidate` | user_or_api_key | `town_crier:write` | Consolidate content drafts | `server/routes/content.routes.ts` |
| GET | `/api/content/jobs/:id` | user_or_api_key | `town_crier:read` | Get content job | `server/routes/content.routes.ts` |
| POST | `/api/content/jobs/:id/cancel` | user_or_api_key | `town_crier:write` | Cancel content job | `server/routes/content.routes.ts` |
| POST | `/api/content/portfolio` | user_or_api_key | `town_crier:write` | Generate content portfolio | `server/routes/content.routes.ts` |
| POST | `/api/content/refine` | user_or_api_key | `town_crier:write` | Refine content draft | `server/routes/content.routes.ts` |
| GET | `/api/cron/followups` | cron_secret | — | Followups | `server/routes/cron.routes.ts` |
| POST | `/api/cron/followups` | cron_secret | — | Followups | `server/routes/cron.routes.ts` |
| GET | `/api/cron/imap` | cron_secret | — | Imap | `server/routes/cron.routes.ts` |
| POST | `/api/cron/imap` | cron_secret | — | Imap | `server/routes/cron.routes.ts` |
| GET | `/api/cron/jobs` | cron_secret | — | Jobs | `server/routes/cron.routes.ts` |
| POST | `/api/cron/jobs` | cron_secret | — | Jobs | `server/routes/cron.routes.ts` |
| GET | `/api/cron/leads` | cron_secret | — | Leads | `server/routes/cron.routes.ts` |
| POST | `/api/cron/leads` | cron_secret | — | Leads | `server/routes/cron.routes.ts` |
| GET | `/api/cron/newsletter` | cron_secret | — | Newsletter | `server/routes/cron.routes.ts` |
| POST | `/api/cron/newsletter` | cron_secret | — | Newsletter | `server/routes/cron.routes.ts` |
| GET | `/api/cron/queue` | cron_secret | — | Queue | `server/routes/cron.routes.ts` |
| POST | `/api/cron/queue` | cron_secret | — | Queue | `server/routes/cron.routes.ts` |
| GET | `/api/cron/sequences` | cron_secret | — | Sequences | `server/routes/cron.routes.ts` |
| POST | `/api/cron/sequences` | cron_secret | — | Sequences | `server/routes/cron.routes.ts` |
| GET | `/api/cron/snapshots` | cron_secret | — | Snapshots | `server/routes/cron.routes.ts` |
| POST | `/api/cron/snapshots` | cron_secret | — | Snapshots | `server/routes/cron.routes.ts` |
| GET | `/api/diagnostics/health/db` | user | — | GET /api/diagnostics/health/db | `server/routes/diagnostic.routes.ts` |
| GET | `/api/domains` | user_or_api_key | `domains:read` | GET /api/domains | `server/routes/domain.routes.ts` |
| POST | `/api/domains` | user_or_api_key | `domains:write` | POST /api/domains | `server/routes/domain.routes.ts` |
| DELETE | `/api/domains/:id` | user_or_api_key | `domains:write` | DELETE /api/domains/:id | `server/routes/domain.routes.ts` |
| POST | `/api/domains/:id/bimi` | user_or_api_key | `domains:write` | POST /api/domains/:id/bimi | `server/routes/domain.routes.ts` |
| GET | `/api/domains/:id/dmarc-bimi` | user_or_api_key | `domains:read` | GET /api/domains/:id/dmarc-bimi | `server/routes/domain.routes.ts` |
| GET | `/api/domains/:id/dns-inspect` | user_or_api_key | `domains:read` | GET /api/domains/:id/dns-inspect | `server/routes/domain.routes.ts` |
| POST | `/api/domains/:id/dns/provision` | user_or_api_key | `domains:write` | POST /api/domains/:id/dns/provision | `server/routes/domain.routes.ts` |
| PATCH | `/api/domains/:id/imap-config` | user_or_api_key | `domains:write` | PATCH /api/domains/:id/imap-config | `server/routes/domain.routes.ts` |
| GET | `/api/domains/:id/receiving-test` | user_or_api_key | `domains:read` | GET /api/domains/:id/receiving-test | `server/routes/domain.routes.ts` |
| POST | `/api/domains/:id/receiving-test/reset` | user_or_api_key | `domains:write` | POST /api/domains/:id/receiving-test/reset | `server/routes/domain.routes.ts` |
| PATCH | `/api/domains/:id/resend-webhook` | user_or_api_key | `domains:write` | PATCH /api/domains/:id/resend-webhook | `server/routes/domain.routes.ts` |
| POST | `/api/domains/:id/send-test` | user_or_api_key | `domains:write` | POST /api/domains/:id/send-test | `server/routes/domain.routes.ts` |
| GET | `/api/domains/:id/senders` | user_or_api_key | `domains:read` | GET /api/domains/:id/senders | `server/routes/domain.routes.ts` |
| POST | `/api/domains/:id/senders` | user_or_api_key | `domains:write` | POST /api/domains/:id/senders | `server/routes/domain.routes.ts` |
| GET | `/api/domains/:id/snapshots` | user_or_api_key | `domains:read` | GET /api/domains/:id/snapshots | `server/routes/domain.routes.ts` |
| POST | `/api/domains/:id/tracking-domain` | user_or_api_key | `domains:write` | POST /api/domains/:id/tracking-domain | `server/routes/domain.routes.ts` |
| POST | `/api/domains/:id/verify` | user_or_api_key | `domains:write` | POST /api/domains/:id/verify | `server/routes/domain.routes.ts` |
| PATCH | `/api/domains/:id/webhook-key` | user_or_api_key | `domains:write` | PATCH /api/domains/:id/webhook-key | `server/routes/domain.routes.ts` |
| POST | `/api/domains/esp` | user_or_api_key | `domains:write` | POST /api/domains/esp | `server/routes/domain.routes.ts` |
| POST | `/api/domains/mailbox` | user_or_api_key | `domains:write` | POST /api/domains/mailbox | `server/routes/domain.routes.ts` |
| PATCH | `/api/domains/senders/:senderId` | user_or_api_key | `domains:write` | PATCH /api/domains/senders/:senderId | `server/routes/domain.routes.ts` |
| DELETE | `/api/domains/senders/:senderId` | user_or_api_key | `domains:write` | DELETE /api/domains/senders/:senderId | `server/routes/domain.routes.ts` |
| GET | `/api/domains/senders/all` | user_or_api_key | `domains:read` | GET /api/domains/senders/all | `server/routes/domain.routes.ts` |
| GET | `/api/events/logs` | user_or_api_key | `events:read`, `campaigns:read` | GET /api/events/logs | `server/routes/event.routes.ts` |
| GET | `/api/events/rules` | user_or_api_key | `events:read`, `campaigns:read` | GET /api/events/rules | `server/routes/event.routes.ts` |
| POST | `/api/events/rules` | user_or_api_key | `events:write`, `campaigns:write` | POST /api/events/rules | `server/routes/event.routes.ts` |
| PATCH | `/api/events/rules/:id` | user_or_api_key | `events:write`, `campaigns:write` | PATCH /api/events/rules/:id | `server/routes/event.routes.ts` |
| DELETE | `/api/events/rules/:id` | user_or_api_key | `events:write`, `campaigns:write` | DELETE /api/events/rules/:id | `server/routes/event.routes.ts` |
| POST | `/api/events/track` | user_or_api_key | `events:write`, `campaigns:write` | POST /api/events/track | `server/routes/event.routes.ts` |
| POST | `/api/github/connect-installation` | user | — | POST /api/github/connect-installation | `server/routes/github.routes.ts` |
| POST | `/api/github/connect-pat` | user | — | POST /api/github/connect-pat | `server/routes/github.routes.ts` |
| DELETE | `/api/github/disconnect` | user | — | DELETE /api/github/disconnect | `server/routes/github.routes.ts` |
| GET | `/api/github/jobs` | user_or_api_key | `integrations:read` | GET /api/github/jobs | `server/routes/github.routes.ts` |
| GET | `/api/github/jobs/:id` | user_or_api_key | `integrations:read` | Get github job | `server/routes/github.routes.ts` |
| POST | `/api/github/open-pr` | user | — | Start github open pr | `server/routes/github.routes.ts` |
| POST | `/api/github/plan-pr` | user_or_api_key | `integrations:write` | Start github plan pr | `server/routes/github.routes.ts` |
| GET | `/api/github/pr-status` | user_or_api_key | `integrations:read` | GET /api/github/pr-status | `server/routes/github.routes.ts` |
| GET | `/api/github/repo-tree` | user_or_api_key | `integrations:read` | GET /api/github/repo-tree | `server/routes/github.routes.ts` |
| GET | `/api/github/repos` | user_or_api_key | `integrations:read` | GET /api/github/repos | `server/routes/github.routes.ts` |
| GET | `/api/github/status` | user_or_api_key | `integrations:read` | GET /api/github/status | `server/routes/github.routes.ts` |
| GET | `/api/health` | public | — | GET /api/health | `server/app.ts` |
| POST | `/api/images/generate` | user_or_api_key | `campaigns:write` | POST /api/images/generate | `server/routes/image.routes.ts` |
| GET | `/api/inbox` | user_or_api_key | `inbox:read` | Get unified inbox | `server/routes/inbox.routes.ts` |
| POST | `/api/inbox/:leadId/reply` | user_or_api_key | `inbox:write` | Send manual reply | `server/routes/inbox.routes.ts` |
| POST | `/api/inbox/start` | user_or_api_key | `inbox:write` | Start conversation | `server/routes/inbox.routes.ts` |
| POST | `/api/integrations/pyro/import` | user_or_api_key | `leads:write` | Import pyro leads | `server/routes/pyro.routes.ts` |
| GET | `/api/knowledge` | user_or_api_key | `knowledge:read` | GET /api/knowledge | `server/routes/knowledge.routes.ts` |
| POST | `/api/knowledge/attach` | user_or_api_key | `knowledge:write` | POST /api/knowledge/attach | `server/routes/knowledge.routes.ts` |
| POST | `/api/knowledge/bases` | user_or_api_key | `knowledge:write` | POST /api/knowledge/bases | `server/routes/knowledge.routes.ts` |
| PUT | `/api/knowledge/bases/:id` | user_or_api_key | `knowledge:write` | PUT /api/knowledge/bases/:id | `server/routes/knowledge.routes.ts` |
| DELETE | `/api/knowledge/bases/:id` | user_or_api_key | `knowledge:write` | DELETE /api/knowledge/bases/:id | `server/routes/knowledge.routes.ts` |
| POST | `/api/knowledge/bases/:id/resources/crawl` | user_or_api_key | `knowledge:write` | POST /api/knowledge/bases/:id/resources/crawl | `server/routes/knowledge.routes.ts` |
| POST | `/api/knowledge/bases/:id/resources/file` | user_or_api_key | `knowledge:write` | POST /api/knowledge/bases/:id/resources/file | `server/routes/knowledge.routes.ts` |
| POST | `/api/knowledge/bases/:id/resources/text` | user_or_api_key | `knowledge:write` | POST /api/knowledge/bases/:id/resources/text | `server/routes/knowledge.routes.ts` |
| POST | `/api/knowledge/bases/:id/resources/url` | user_or_api_key | `knowledge:write` | POST /api/knowledge/bases/:id/resources/url | `server/routes/knowledge.routes.ts` |
| PUT | `/api/knowledge/resources/:resourceId` | user_or_api_key | `knowledge:write` | PUT /api/knowledge/resources/:resourceId | `server/routes/knowledge.routes.ts` |
| DELETE | `/api/knowledge/resources/:resourceId` | user_or_api_key | `knowledge:write` | DELETE /api/knowledge/resources/:resourceId | `server/routes/knowledge.routes.ts` |
| GET | `/api/leads` | user_or_api_key | `leads:read` | Get leads | `server/routes/lead.routes.ts` |
| GET | `/api/leads/:id` | user_or_api_key | `leads:read` | Get lead | `server/routes/lead.routes.ts` |
| PUT | `/api/leads/:id` | user_or_api_key | `leads:write` | Update lead | `server/routes/lead.routes.ts` |
| DELETE | `/api/leads/:id` | user_or_api_key | `leads:write` | Delete lead | `server/routes/lead.routes.ts` |
| GET | `/api/leads/:id/activity` | user_or_api_key | `leads:read` | Get lead activity | `server/routes/lead.routes.ts` |
| POST | `/api/leads/:id/enrich` | user_or_api_key | `leads:write` | Enrich lead | `server/routes/lead.routes.ts` |
| GET | `/api/leads/blocklist` | user_or_api_key | `leads:read` | Get blocklist | `server/routes/lead.routes.ts` |
| POST | `/api/leads/blocklist` | user_or_api_key | `leads:write` | Add blocklist | `server/routes/lead.routes.ts` |
| DELETE | `/api/leads/blocklist/:id` | user_or_api_key | `leads:write` | Delete blocklist | `server/routes/lead.routes.ts` |
| POST | `/api/leads/blocklist/bulk` | user_or_api_key | `leads:write` | Bulk add blocklist | `server/routes/lead.routes.ts` |
| POST | `/api/leads/intake/import` | user_or_api_key | `leads:write` | Import lead intake | `server/routes/lead.routes.ts` |
| POST | `/api/leads/intake/preview` | user_or_api_key | `leads:write` | Preview lead intake | `server/routes/lead.routes.ts` |
| GET | `/api/leads/jobs` | user_or_api_key | `leads:read` | Get upload jobs | `server/routes/lead.routes.ts` |
| POST | `/api/leads/upload` | user_or_api_key | `leads:write` | Upload leads | `server/routes/lead.routes.ts` |
| GET | `/api/mcp` | oauth_or_bearer | — | GET /api/mcp | `server/routes/mcp.routes.ts` |
| POST | `/api/mcp` | oauth_or_bearer | — | POST /api/mcp | `server/routes/mcp.routes.ts` |
| POST | `/api/migrator/beehiiv-api` | user | — | POST /api/migrator/beehiiv-api | `server/routes/migrator.routes.ts` |
| POST | `/api/migrator/csv` | user | — | POST /api/migrator/csv | `server/routes/migrator.routes.ts` |
| GET | `/api/notifications` | user | — | Get notifications | `server/routes/notification.routes.ts` |
| PATCH | `/api/notifications/:id/read` | user | — | Mark notification read | `server/routes/notification.routes.ts` |
| POST | `/api/notifications/read-all` | user | — | Mark all notifications read | `server/routes/notification.routes.ts` |
| POST | `/api/oauth/approve` | user | — | POST /api/oauth/approve | `server/routes/oauth.routes.ts` |
| GET | `/api/oauth/authorize` | public | — | GET /api/oauth/authorize | `server/routes/oauth.routes.ts` |
| GET | `/api/oauth/client-info` | user | — | GET /api/oauth/client-info | `server/routes/oauth.routes.ts` |
| GET | `/api/oauth/grants` | user | — | GET /api/oauth/grants | `server/routes/oauth.routes.ts` |
| DELETE | `/api/oauth/grants/:id` | user | — | DELETE /api/oauth/grants/:id | `server/routes/oauth.routes.ts` |
| POST | `/api/oauth/register` | public | — | POST /api/oauth/register | `server/routes/oauth.routes.ts` |
| POST | `/api/oauth/revoke` | public | — | POST /api/oauth/revoke | `server/routes/oauth.routes.ts` |
| POST | `/api/oauth/token` | public | — | POST /api/oauth/token | `server/routes/oauth.routes.ts` |
| GET | `/api/onboarding/checklist` | user | — | Get first email checklist | `server/routes/onboarding.routes.ts` |
| POST | `/api/onboarding/checklist/dismiss` | user | — | Dismiss first email checklist | `server/routes/onboarding.routes.ts` |
| GET | `/api/public/town-crier/archive/:handle/:gongSlug` | public | — | GET /api/public/town-crier/archive/:handle/:gongSlug | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/archive/:handle/:gongSlug/issues/:issueSlug` | public | — | GET /api/public/town-crier/archive/:handle/:gongSlug/issues/:issueSlug | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/archive/:handleOrId` | public | — | GET /api/public/town-crier/archive/:handleOrId | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/archive/:handleOrId/issues/:issueSlug` | public | — | GET /api/public/town-crier/archive/:handleOrId/issues/:issueSlug | `server/routes/public/townCrier.public.routes.ts` |
| POST | `/api/public/town-crier/capture-partial` | publishable_or_api_key | — | POST /api/public/town-crier/capture-partial | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/confirm/:token` | public | — | GET /api/public/town-crier/confirm/:token | `server/routes/public/townCrier.public.routes.ts` |
| POST | `/api/public/town-crier/confirm/:token` | public | — | POST /api/public/town-crier/confirm/:token | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/gongs` | api_key | `town_crier:read` | GET /api/public/town-crier/gongs | `server/routes/public/townCrier.public.routes.ts` |
| POST | `/api/public/town-crier/gongs` | api_key | `town_crier:write` | POST /api/public/town-crier/gongs | `server/routes/public/townCrier.public.routes.ts` |
| POST | `/api/public/town-crier/gongs/:id/broadcast` | api_key | `town_crier:send` | POST /api/public/town-crier/gongs/:id/broadcast | `server/routes/public/townCrier.public.routes.ts` |
| POST | `/api/public/town-crier/gongs/:identifier/beacon` | publishable_key_optional | — | POST /api/public/town-crier/gongs/:identifier/beacon | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/gongs/:identifier/config` | public | — | GET /api/public/town-crier/gongs/:identifier/config | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/gongs/:identifier/count` | public | — | GET /api/public/town-crier/gongs/:identifier/count | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/recipients` | api_key | `town_crier:read` | GET /api/public/town-crier/recipients | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/recipients/unsubscribe/:token` | public | — | GET /api/public/town-crier/recipients/unsubscribe/:token | `server/routes/public/townCrier.public.routes.ts` |
| POST | `/api/public/town-crier/recipients/unsubscribe/:token` | public | — | POST /api/public/town-crier/recipients/unsubscribe/:token | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/recover/:resumeToken` | public | — | GET /api/public/town-crier/recover/:resumeToken | `server/routes/public/townCrier.public.routes.ts` |
| POST | `/api/public/town-crier/recover/:resumeToken/complete` | public | — | POST /api/public/town-crier/recover/:resumeToken/complete | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/stats` | api_key | `analytics:read` | GET /api/public/town-crier/stats | `server/routes/public/townCrier.public.routes.ts` |
| POST | `/api/public/town-crier/subscribe` | publishable_or_api_key | — | POST /api/public/town-crier/subscribe | `server/routes/public/townCrier.public.routes.ts` |
| PATCH | `/api/public/town-crier/subscribers/preferences` | api_key | `town_crier:write` | PATCH /api/public/town-crier/subscribers/preferences | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/subscribers/status` | api_key | `town_crier:read` | GET /api/public/town-crier/subscribers/status | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/public/town-crier/widget.js` | public | — | GET /api/public/town-crier/widget.js | `server/routes/public/townCrier.public.routes.ts` |
| GET | `/api/push/public-key` | user | — | GET /api/push/public-key | `server/routes/push.routes.ts` |
| POST | `/api/push/subscribe` | user | — | POST /api/push/subscribe | `server/routes/push.routes.ts` |
| DELETE | `/api/push/subscribe` | user | — | DELETE /api/push/subscribe | `server/routes/push.routes.ts` |
| POST | `/api/referrals/attribute` | user | — | POST /api/referrals/attribute | `server/routes/referral.routes.ts` |
| GET | `/api/referrals/me` | user | — | GET /api/referrals/me | `server/routes/referral.routes.ts` |
| PATCH | `/api/referrals/settings` | user | — | PATCH /api/referrals/settings | `server/routes/referral.routes.ts` |
| GET | `/api/registrar/contact-schema` | user_or_api_key | `domains:read` | Get contact schema | `server/routes/registrar.routes.ts` |
| POST | `/api/registrar/domains/:domain/buy` | user | — | Buy domain | `server/routes/registrar.routes.ts` |
| GET | `/api/registrar/domains/:domain/records` | user_or_api_key | `domains:read` | List domain dns records | `server/routes/registrar.routes.ts` |
| POST | `/api/registrar/domains/:domain/records` | user_or_api_key | `domains:write` | Create domain dns record | `server/routes/registrar.routes.ts` |
| PATCH | `/api/registrar/domains/:domain/records/:recordId` | user_or_api_key | `domains:write` | Update domain dns record | `server/routes/registrar.routes.ts` |
| DELETE | `/api/registrar/domains/:domain/records/:recordId` | user_or_api_key | `domains:write` | Delete domain dns record | `server/routes/registrar.routes.ts` |
| POST | `/api/registrar/domains/:domain/renew` | user | — | Renew domain | `server/routes/registrar.routes.ts` |
| GET | `/api/registrar/orders` | user_or_api_key | `domains:read` | List domain orders | `server/routes/registrar.routes.ts` |
| GET | `/api/registrar/orders/:id` | user_or_api_key | `domains:read` | Get domain order | `server/routes/registrar.routes.ts` |
| GET | `/api/registrar/search` | user_or_api_key | `domains:read` | Search domains | `server/routes/registrar.routes.ts` |
| POST | `/api/registrar/search` | user_or_api_key | `domains:read` | Search domains | `server/routes/registrar.routes.ts` |
| GET | `/api/sandbox/status` | user_or_api_key | `campaigns:read` | GET /api/sandbox/status | `server/routes/sandbox.routes.ts` |
| POST | `/api/sandbox/test-send` | user_or_api_key | `campaigns:write` | POST /api/sandbox/test-send | `server/routes/sandbox.routes.ts` |
| POST | `/api/signals/ingest` | user_or_api_key | — | POST /api/signals/ingest | `server/routes/signal.routes.ts` |
| POST | `/api/support/chat` | user | — | POST /api/support/chat | `server/routes/support.routes.ts` |
| POST | `/api/support/ticket` | user | — | POST /api/support/ticket | `server/routes/support.routes.ts` |
| GET | `/api/town-crier/analytics` | user_or_api_key | `town_crier:read` | Get town crier analytics | `server/routes/townCrier.routes.ts` |
| GET | `/api/town-crier/broadcasts` | user_or_api_key | `town_crier:read` | List broadcasts | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/broadcasts` | user_or_api_key | `town_crier:write` | Create broadcast | `server/routes/townCrier.routes.ts` |
| DELETE | `/api/town-crier/broadcasts/:id` | user_or_api_key | `town_crier:write` | Delete broadcast | `server/routes/townCrier.routes.ts` |
| PATCH | `/api/town-crier/broadcasts/:id/favorite` | user_or_api_key | `town_crier:write` | Toggle favorite broadcast | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/broadcasts/:id/publish` | user_or_api_key | `town_crier:send` | Publish web broadcast | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/broadcasts/:id/queue` | user_or_api_key | `town_crier:send` | Queue broadcast | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/broadcasts/generate-variants` | user_or_api_key | `town_crier:write` | Generate broadcast variants | `server/routes/townCrier.routes.ts` |
| GET | `/api/town-crier/capture-sessions` | user_or_api_key | `town_crier:read` | List capture sessions | `server/routes/townCrier.routes.ts` |
| GET | `/api/town-crier/consent-records` | user_or_api_key | `town_crier:read` | List consent records | `server/routes/townCrier.routes.ts` |
| GET | `/api/town-crier/gongs` | user_or_api_key | `town_crier:read` | List gongs | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/gongs` | user_or_api_key | `town_crier:write` | Create gong | `server/routes/townCrier.routes.ts` |
| GET | `/api/town-crier/gongs/:gongId/sequences` | user_or_api_key | `town_crier:read` | List sequence steps | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/gongs/:gongId/sequences` | user_or_api_key | `town_crier:write` | Create sequence step | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/gongs/:gongId/sequences/reorder` | user_or_api_key | `town_crier:write` | Reorder sequence steps | `server/routes/townCrier.routes.ts` |
| PUT | `/api/town-crier/gongs/:id` | user_or_api_key | `town_crier:write` | Update gong | `server/routes/townCrier.routes.ts` |
| DELETE | `/api/town-crier/gongs/:id` | user_or_api_key | `town_crier:write` | Delete gong | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/gongs/:id/rotate-key` | user_or_api_key | `town_crier:write` | Rotate gong publishable key | `server/routes/townCrier.routes.ts` |
| GET | `/api/town-crier/recipients` | user_or_api_key | `town_crier:read` | List recipients | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/recipients` | user_or_api_key | `town_crier:write` | Add recipient | `server/routes/townCrier.routes.ts` |
| DELETE | `/api/town-crier/recipients/:id` | user_or_api_key | `town_crier:write` | Delete recipient | `server/routes/townCrier.routes.ts` |
| GET | `/api/town-crier/recipients/export` | user_or_api_key | `town_crier:read` | Export recipients | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/recipients/import` | user_or_api_key | `town_crier:write` | Import recipients | `server/app.ts` |
| PUT | `/api/town-crier/sequences/:id` | user_or_api_key | `town_crier:write` | Update sequence step | `server/routes/townCrier.routes.ts` |
| DELETE | `/api/town-crier/sequences/:id` | user_or_api_key | `town_crier:write` | Delete sequence step | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/sequences/sweep` | user_or_api_key | `town_crier:send` | Trigger sequence sweep | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/sequences/test` | user_or_api_key | `town_crier:send` | Send sequence test | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/sweep` | user_or_api_key | `town_crier:send` | Trigger newsletter sweep | `server/routes/townCrier.routes.ts` |
| POST | `/api/town-crier/test-preview` | user_or_api_key | `town_crier:send` | Send preview to self | `server/routes/townCrier.routes.ts` |
| GET | `/api/track/click/:token` | public_token | — | Track click | `server/routes/track.routes.ts` |
| GET | `/api/track/open/:token` | public_token | — | Track open | `server/routes/track.routes.ts` |
| GET | `/api/transactional/audit-logs` | user_or_api_key | `transactional:admin` | List workspace audit logs | `server/routes/transactional.routes.ts` |
| GET | `/api/transactional/esp/brevo` | user_or_api_key | `transactional:admin` | Get transactional brevo status | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/esp/brevo/connect` | user_or_api_key | `transactional:admin` | Connect transactional brevo | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/esp/brevo/verify` | user_or_api_key | `transactional:admin` | Verify transactional brevo | `server/routes/transactional.routes.ts` |
| GET | `/api/transactional/groups` | user_or_api_key | `transactional:read` | List recipient groups | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/groups` | user_or_api_key | `transactional:admin` | Create recipient group | `server/routes/transactional.routes.ts` |
| PATCH | `/api/transactional/groups/:slug` | user_or_api_key | `transactional:admin` | Update recipient group | `server/routes/transactional.routes.ts` |
| DELETE | `/api/transactional/groups/:slug` | user_or_api_key | `transactional:admin` | Delete recipient group | `server/routes/transactional.routes.ts` |
| GET | `/api/transactional/logs` | user_or_api_key | `transactional:read` | List transactional logs | `server/routes/transactional.routes.ts` |
| GET | `/api/transactional/logs/:id` | user_or_api_key | `transactional:read` | Get transactional log | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/logs/:id/retry` | user_or_api_key | `transactional:send` | Retry transactional log | `server/routes/transactional.routes.ts` |
| GET | `/api/transactional/members` | user_or_api_key | `transactional:read` | List workspace members | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/members` | user_or_api_key | `transactional:admin` | Add workspace member | `server/routes/transactional.routes.ts` |
| PATCH | `/api/transactional/members/:id` | user_or_api_key | `transactional:admin` | Update workspace member | `server/routes/transactional.routes.ts` |
| DELETE | `/api/transactional/members/:id` | user_or_api_key | `transactional:admin` | Remove workspace member | `server/routes/transactional.routes.ts` |
| GET | `/api/transactional/projects` | user_or_api_key | `transactional:read` | List transactional projects | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/projects` | user_or_api_key | `transactional:admin` | Create transactional project | `server/routes/transactional.routes.ts` |
| PATCH | `/api/transactional/projects/:slug` | user_or_api_key | `transactional:admin` | Update transactional project | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/send` | user_or_api_key | `transactional:send` | Send transactional | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/send-test` | user_or_api_key | `transactional:send` | Send transactional test | `server/routes/transactional.routes.ts` |
| GET | `/api/transactional/templates` | user_or_api_key | `templates:read` | List transactional templates | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/templates` | user_or_api_key | `templates:write` | Create transactional template | `server/routes/transactional.routes.ts` |
| GET | `/api/transactional/templates/:slug` | user_or_api_key | `templates:read` | Get transactional template | `server/routes/transactional.routes.ts` |
| PATCH | `/api/transactional/templates/:slug` | user_or_api_key | `templates:write` | Update transactional template | `server/routes/transactional.routes.ts` |
| DELETE | `/api/transactional/templates/:slug` | user_or_api_key | `templates:write` | Delete transactional template | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/templates/:slug/preview` | user_or_api_key | `templates:read` | Preview transactional template | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/templates/:slug/send-test` | user_or_api_key | `transactional:send` | Send transactional template test | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/templates/seed` | user_or_api_key | `templates:write` | Seed transactional templates | `server/routes/transactional.routes.ts` |
| GET | `/api/transactional/usage` | user_or_api_key | `transactional:read` | Get transactional usage | `server/routes/transactional.routes.ts` |
| POST | `/api/transactional/webhooks/brevo` | public | — | Handle transactional brevo webhook | `server/routes/transactionalWebhook.routes.ts` |
| GET | `/api/unsubscribe/:token` | public_token | — | Unsubscribe page | `server/routes/unsubscribe.routes.ts` |
| POST | `/api/unsubscribe/:token` | public_token | — | Unsubscribe one click | `server/routes/unsubscribe.routes.ts` |
| GET | `/api/user/dashboard-summary` | user | — | Get dashboard summary | `server/routes/user.routes.ts` |
| GET | `/api/user/profile` | user | — | Get profile | `server/routes/user.routes.ts` |
| PUT | `/api/user/profile` | user | — | Update profile | `server/routes/user.routes.ts` |
| GET | `/api/user/settings` | user | — | Get settings | `server/routes/userSettings.routes.ts` |
| PUT | `/api/user/settings` | user | — | Update settings | `server/routes/userSettings.routes.ts` |
| GET | `/api/user/webhooks` | user_or_api_key | `events:read` | List subscriptions | `server/routes/webhookSubscription.routes.ts` |
| POST | `/api/user/webhooks` | user_or_api_key | `events:write` | Create subscription | `server/routes/webhookSubscription.routes.ts` |
| DELETE | `/api/user/webhooks/:id` | user_or_api_key | `events:write` | Delete subscription | `server/routes/webhookSubscription.routes.ts` |
| GET | `/api/user/webhooks/:id/deliveries` | user_or_api_key | `events:read` | List deliveries | `server/routes/webhookSubscription.routes.ts` |
| POST | `/api/user/webhooks/:id/test` | user_or_api_key | `events:write` | Test subscription | `server/routes/webhookSubscription.routes.ts` |
| POST | `/api/user/webhooks/deliveries/:deliveryId/replay` | user_or_api_key | `events:write` | Replay delivery | `server/routes/webhookSubscription.routes.ts` |
| POST | `/api/webhooks/clerk` | webhook_signature | — | POST /api/webhooks/clerk | `server/routes/webhooks.routes.ts` |
| POST | `/api/webhooks/dodo` | webhook_signature | — | POST /api/webhooks/dodo | `server/routes/webhooks.routes.ts` |
| POST | `/api/webhooks/inbound/custom/:domainId` | webhook_signature | — | POST /api/webhooks/inbound/custom/:domainId | `server/routes/webhooks.routes.ts` |
| POST | `/api/webhooks/mailgun` | webhook_signature | — | POST /api/webhooks/mailgun | `server/routes/webhooks.routes.ts` |
| POST | `/api/webhooks/mailgun/inbound` | webhook_signature | — | POST /api/webhooks/mailgun/inbound | `server/routes/webhooks.routes.ts` |
| POST | `/api/webhooks/resend` | webhook_signature | — | POST /api/webhooks/resend | `server/routes/webhooks.routes.ts` |
| POST | `/api/webhooks/resend/:domainId` | webhook_signature | — | POST /api/webhooks/resend/:domainId | `server/routes/webhooks.routes.ts` |
| POST | `/api/webhooks/supabase/auth-email` | webhook_signature | — | POST /api/webhooks/supabase/auth-email | `server/routes/webhooks.routes.ts` |
| GET | `/architecture` | public | — | GET /architecture | `server/routes/seo.routes.ts` |
| GET | `/blog/:handle/:gongSlug/:issueSlug` | public | — | GET /blog/:handle/:gongSlug/:issueSlug | `server/routes/seo.routes.ts` |
| GET | `/deliverability-benchmarks` | public | — | GET /deliverability-benchmarks | `server/routes/seo.routes.ts` |
| GET | `/developers` | public | — | GET /developers | `server/routes/seo.routes.ts` |
| GET | `/docs` | public | — | GET /docs | `server/routes/seo.routes.ts` |
| GET | `/docs.md` | public | — | GET /docs.md | `server/routes/seo.routes.ts` |
| GET | `/docs/events-and-webhooks` | public | — | GET /docs/events-and-webhooks | `server/routes/seo.routes.ts` |
| GET | `/docs/mcp-server` | public | — | GET /docs/mcp-server | `server/routes/seo.routes.ts` |
| GET | `/docs/outbound-api` | public | — | GET /docs/outbound-api | `server/routes/seo.routes.ts` |
| GET | `/docs/shadow-dom-embeds` | public | — | GET /docs/shadow-dom-embeds | `server/routes/seo.routes.ts` |
| GET | `/g/:handle/:gongSlug` | public | — | GET /g/:handle/:gongSlug | `server/routes/seo.routes.ts` |
| GET | `/g/:handle/:gongSlug/issues/:broadcastId` | public | — | GET /g/:handle/:gongSlug/issues/:broadcastId | `server/routes/seo.routes.ts` |
| GET | `/g/:handle/:gongSlug/rss.xml` | public | — | GET /g/:handle/:gongSlug/rss.xml | `server/routes/seo.routes.ts` |
| GET | `/g/:handleOrId` | public | — | GET /g/:handleOrId | `server/routes/seo.routes.ts` |
| GET | `/g/:handleOrId/issues/:broadcastId` | public | — | GET /g/:handleOrId/issues/:broadcastId | `server/routes/seo.routes.ts` |
| GET | `/g/:handleOrId/rss.xml` | public | — | GET /g/:handleOrId/rss.xml | `server/routes/seo.routes.ts` |
| GET | `/llms-full.txt` | public | — | GET /llms-full.txt | `server/routes/seo.routes.ts` |
| GET | `/llms.txt` | public | — | GET /llms.txt | `server/routes/seo.routes.ts` |
| GET | `/mcp` | oauth_or_bearer | — | GET /mcp | `server/routes/mcp.routes.ts` |
| POST | `/mcp` | oauth_or_bearer | — | POST /mcp | `server/routes/mcp.routes.ts` |
| GET | `/openapi.json` | public | — | GET /openapi.json | `server/routes/seo.routes.ts` |
| GET | `/overview` | public | — | GET /overview | `server/routes/seo.routes.ts` |
| GET | `/p/:token` | public | — | GET /p/:token | `server/routes/seo.routes.ts` |
| POST | `/p/:token` | public | — | POST /p/:token | `server/routes/seo.routes.ts` |
| GET | `/pricing` | public | — | GET /pricing | `server/routes/seo.routes.ts` |
| GET | `/r/:token` | signed_token | — | GET /r/:token | `server/routes/artifactLink.routes.ts` |
| GET | `/r/:token/click` | signed_token | — | GET /r/:token/click | `server/routes/artifactLink.routes.ts` |
| GET | `/r/:token/download` | signed_token | — | GET /r/:token/download | `server/routes/artifactLink.routes.ts` |
| GET | `/robots.txt` | public | — | GET /robots.txt | `server/routes/seo.routes.ts` |
| GET | `/sitemap.xml` | public | — | GET /sitemap.xml | `server/routes/seo.routes.ts` |
| GET | `/vs/:competitor` | public | — | GET /vs/:competitor | `server/routes/seo.routes.ts` |
