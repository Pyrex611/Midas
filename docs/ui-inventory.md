<!-- GENERATED. DO NOT EDIT. Run `npm run docs:generate`. Source: scripts/generate-docs.mjs + src/pages -->
# UI Screen Inventory

| Route | Screen | Purpose | Tests |
| --- | --- | --- | --- |
| `/login` | `src/pages/Login.tsx` | Sign in to an existing workspace account. | `tests/authProviders.test.ts`, `tests/rateLimitFailClosed.test.ts` |
| `/signup` | `src/pages/SignUp.tsx` | Create a new workspace account and start onboarding. | `tests/authProviders.test.ts`, `tests/signupAlerts.test.ts` |
| `/oauth/consent` | `src/pages/OAuthConsent.tsx` | Review and approve scoped OAuth access for MCP clients. | `tests/oauthConsentScopes.test.ts`, `tests/oauthStrictScopes.test.ts` |
| `/docs and /developers` | `src/pages/DeveloperDocs.tsx` | Read generated API, MCP and protocol documentation. | `tests/registry.test.ts`, `tests/publicDocs.test.ts` |
| `/` | `src/pages/Home.tsx` | Workspace command bar, chat, quick actions and operating summary. | `tests/chatHistory.test.ts`, `tests/agentJobs.test.ts`, `tests/githubJobs.test.ts` |
| `/leads` | `src/pages/Leads.tsx` | Import, enrich, filter and manage outreach leads and the blocklist. | `tests/ownership.test.ts`, `tests/safePersonalisation.test.ts` |
| `/campaigns` | `src/pages/Campaigns.tsx` | Create, filter and inspect cold outreach campaigns. | `tests/ownership.test.ts`, `tests/errorEnvelope.test.ts` |
| `/campaigns/:id` | `src/pages/CampaignDetail.tsx` | Edit campaign strategy, drafts, leads, automation and sending status. | `tests/sendIdempotency.test.ts`, `tests/coldSendGate.test.ts` |
| `/town-crier` | `src/pages/TownCrier.tsx` | Manage newsletter channels, issues, triggers, audience and embeds. | `tests/cartRecovery.test.ts`, `tests/publicTownCrierBeacon.test.ts` |
| `/studio` | `src/pages/ContentStudio.tsx` | Write a content brief, generate a draft portfolio, refine and consolidate, then save or publish to the blog. | `tests/contentStudio.test.ts` |
| `/domains` | `src/pages/Domains.tsx` | Connect sending domains, authentication records and mailboxes. | `tests/domainProvisioning.test.ts`, `tests/securityAndBilling.test.ts` |
| `/inbox` | `src/pages/Inbox.tsx` | Triage replies and send reviewed one-to-one responses. | `tests/replyColdFlag.test.ts`, `tests/oneToOneAndDrafts.test.ts` |
| `/approvals` | `src/pages/Approvals.tsx` | Approve pending agent actions such as outside-client sends. | `tests/approvals.test.ts` |
| `/profile` | `src/pages/Profile.tsx` | Manage account, AI settings, API keys, webhooks, artifacts and knowledge bases. | `tests/securityAndBilling.test.ts`, `tests/artifacts.test.ts`, `tests/errorEnvelope.test.ts` |
| `/admin` | `src/pages/AdminDashboard.tsx` | Operate platform-wide accounts, health and circuit controls. | `tests/sprint2OAuthAndAgent.test.ts`, `tests/cronLock.test.ts` |
