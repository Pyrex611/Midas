# FEATURE_REQUEST_CAMPAIGN_COPY.md — Campaign & sequence copy editing via MCP (and first-class CLI)

**Requested:** 2027-01-02
**Requester:** Pyro → Midas integration (updating outreach copy programmatically from the Pyro workspace)
**Status:** API exists and was verified live; MCP has no capability; CLI only has the generic `api` passthrough.

## 1. Context

While preparing the "Pyro Sourced" campaign for outreach, we needed to replace the
auto-generated placeholder draft ("We help teams automate pipeline conversion…") with
clinic-focused copy before any real email went out.

Verified live against production (`https://midas.pyrexxai.com`, API key with `*` scope):

| Surface | Capability | Verified |
| --- | --- | --- |
| API | `GET /api/campaigns/:campaignId/drafts` (active drafts) | yes |
| API | `PUT /api/campaigns/:campaignId/drafts/:draftId` with `{ subject?, body?, isActive? }` | yes — updated draft returned |
| API | `POST /api/campaigns/:campaignId/drafts/custom` with `{ subject, body }` (hardcodes `useCase: "initial"`, no `stepNumber`) | read in code |
| API | `POST /api/campaigns/:campaignId/drafts/generate`, `/adaptive-portfolio`, `/steps/:stepNumber/generate-draft` (AI generation) | read in code |
| API | `POST /api/campaigns/:campaignId/repersonalize-queue` (refresh pending queue from active drafts) | yes — `updatedCount: 2` |
| API | `POST /api/campaigns/:campaignId/drafts/grade`, `/drafts/test-preview` | read in code |
| CLI | `midas api <METHOD> <path> --data '<json>'` (`@midas-aem/client@3.4.0`) — **no dedicated drafts command** | yes — `midas api PUT .../drafts/:id` worked |
| MCP | **None.** 42 tools exposed; the only draft/copy tools are `midas_generate_campaign_draft` (AI generate), `midas_draft_newsletter_issue`, `midas_draft_article`. `midas_update_campaign` covers metadata only. | yes — live `tools/list` checked |

## 2. Requested changes

### R1 — MCP tools for campaign draft copy (primary request)

Add MCP tools (same auth/scope model as the API: `campaigns:write` for writes, campaign
`EDITOR` role; no `confirmSend` needed because nothing is sent):

- `midas_list_campaign_drafts` `{ campaignId, includeInactive?: boolean }`
  → drafts with `id, subject, body, useCase, stepNumber, isActive, tone, updatedAt`.
- `midas_update_campaign_draft` `{ campaignId, draftId, subject?, body?, isActive? }`
  → returns the updated draft (mirrors `PUT /api/campaigns/:campaignId/drafts/:draftId`).
- `midas_create_campaign_draft` `{ campaignId, subject, body, useCase?: "initial" | "followup", stepNumber?: number }`
  → creates a custom draft (closes the API gap in R2).
- `midas_delete_campaign_draft` `{ campaignId, draftId }` (keep parity with the route).
- Optional: `midas_refresh_campaign_queue` `{ campaignId }` wrapping `repersonalize-queue`
  so an agent can edit copy and re-sync the queue in one flow.

Write operations should append an audit entry (e.g. `campaign.draft.updated` /
`campaign.draft.created` with campaignId, draftId, changed fields).

### R2 — API gaps for custom copy (small, additive)

- `POST /api/campaigns/:campaignId/drafts/custom` only accepts `{ subject, body }` and
  hardcodes `useCase: "initial"`. Accept optional `useCase` + `stepNumber` so follow-up
  steps can carry custom copy without AI generation
  (`reconcileCampaignQueue` already looks up `useCase: "followup"` + matching `stepNumber`).
- `PUT /api/campaigns/:campaignId/drafts/:draftId` only updates `subject`, `body`,
  `isActive`; allow `useCase` / `stepNumber` (with validation against existing steps).
- `POST /api/campaigns/:campaignId/followup-steps` (`setFollowUpSteps`) does not accept
  `draftId`; optionally allow `{ stepNumber, delayDays, draftId? }` and validate the draft
  belongs to the campaign.

### R3 — First-class CLI commands

Today only `midas api PUT ...` works. Add convenience commands:

- `midas campaigns drafts list <campaignId>`
- `midas campaigns drafts update <campaignId> <draftId> --subject "..." --body-file copy.txt`
- `midas campaigns drafts create <campaignId> --subject "..." --body-file copy.txt [--use-case followup --step 1]`

### R4 — Health heuristic false positive (bug)

`getCampaignHealth` (`server/controllers/campaign/campaign.queue.controller.ts`) counts
pending emails as "Stale Placeholder Copy" when the body contains the substrings
`senderName`, `Hello name`, or `regarding company`:

```ts
{ body: { contains: 'Hello name' } },
{ body: { contains: 'regarding company' } },
{ body: { contains: 'senderName' } },
```

`{{senderName}}` is a **valid** personalisation variable resolved at send time
(`emailQueue.service.ts` → `selectedSender.displayName || campaign.senderName`), so any
correct draft that signs off with `{{senderName}}` permanently raises the alert even after
`repersonalize-queue` refreshes the queue (observed live: `updatedCount: 2` but the alert
stayed). Fix by detecting unresolved tokens only *after* personalisation, or limiting the
check to the exact legacy default copy strings instead of the `senderName` substring.

## 3. Acceptance criteria

- [ ] Calling MCP `midas_update_campaign_draft` updates `subject`/`body` on an active
      campaign draft; `midas_list_campaign_drafts` and
      `GET /api/campaigns/:campaignId/drafts` reflect the change.
- [ ] A custom follow-up draft (`useCase: "followup"`, `stepNumber: 1|2`) can be created
      through MCP or the API, and `reconcileCampaignQueue` picks it up for that step.
- [ ] Writes work with an API key holding `campaigns:write` and fail with 403 for
      `campaigns:read` or a `VIEWER` campaign role.
- [ ] Audit log records draft create/update/delete with campaignId + draftId.
- [ ] CLI `midas campaigns drafts list|update|create` returns the same results as the API.
- [ ] Health no longer reports "Stale Placeholder Copy" for a draft that uses valid
      `{{senderName}}` / `{{name}}` / `{{company}}` variables.
- [ ] MCP registry/OpenAPI/ROUTES/CHANGELOG updated per the normal Midas verify gates.

## 4. Evidence from the live test (2027-01-02)

- `midas api PUT /api/campaigns/cmyd6bh2d000008jmqdnhj3x8/drafts/cmyd6dj0s000308jme11mls3m`
  updated the initial draft subject/body (clinic-focused PyrexxAI copy) → HTTP 200,
  draft returned with new subject.
- `POST /api/campaigns/cmyd6bh2d000008jmqdnhj3x8/repersonalize-queue` →
  `{ success: true, updatedCount: 2 }`.
- `POST /api/mcp` `tools/list` → 42 tools, none for campaign draft copy.
