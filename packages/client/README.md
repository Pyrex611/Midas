# @midas-aem/client

Autonomous **B2B cold email outreach & newsletter infrastructure SDK** with a **native Model Context Protocol (MCP) server**, **zero-conflict Shadow DOM newsletter embeds**, a **1-line Next.js App Router proxy**, behavioral SaaS event triggers, and CLI scaffolder for **MIDAS**.

- **Official Docs:** [https://midas.pyrexxai.com/docs](https://midas.pyrexxai.com/docs)
- **MCP Server Guide:** [https://midas.pyrexxai.com/docs/mcp-server](https://midas.pyrexxai.com/docs/mcp-server)
- **Shadow DOM Guide:** [https://midas.pyrexxai.com/docs/shadow-dom-embeds](https://midas.pyrexxai.com/docs/shadow-dom-embeds)
- **Interactive Playground (No Signup):** [https://midas.pyrexxai.com/playground](https://midas.pyrexxai.com/playground)

---

## Install & 60-Second CLI Scaffolder

```bash
npm install @midas-aem/client
npx @midas-aem/client init
```

`init` auto-detects Next.js App Router, Vite React, or Node.js, provisions `.env.local` placeholders, generates your zero-secret `/api/midas/subscribe/route.ts` proxy, and scaffolds `<MidasModal />`.

---

## CLI Login & Workspace Commands

```bash
npx @midas-aem/client login                 # email OTP → creates an API key and stores it in ~/.midas/config.json
npx @midas-aem/client whoami                # current account, host and key scopes
npx @midas-aem/client campaigns list        # campaigns with lead and draft counts
npx @midas-aem/client campaigns create --name "Q1 Clinics" --context "Pain clinic owners in Texas"
npx @midas-aem/client newsletter list       # newsletter channels and subscriber counts
npx @midas-aem/client newsletter analytics  # subscriber, broadcast and send summary
npx @midas-aem/client content draft --topic "Cold email deliverability in 2027" --audience "B2B SaaS founders"
npx @midas-aem/client api GET /api/campaigns
```

`login --key midas_live_...` saves an existing key instead of creating one. Pass `--json` to any command for machine-readable output.


---

## 1. Native MCP Server (Claude Code, Cursor & Windsurf)

Connect AI agents to MIDAS using the built-in stdio bridge (`npx @midas-aem/client mcp`) or our remote Streamable HTTP server (`POST https://midas.pyrexxai.com/api/mcp`):

```json
{
  "mcpServers": {
    "midas": {
      "command": "npx",
      "args": ["-y", "@midas-aem/client", "mcp"],
      "env": {
        "MIDAS_API_KEY": "midas_live_YOUR_SECRET_KEY",
        "MIDAS_BASE_URL": "https://midas.pyrexxai.com"
      }
    }
  }
}
```

**Exposed MCP Tools (7):** `midas_create_gong_channel`, `midas_get_embed_snippet`, `midas_subscribe_contact`, `midas_track_event`, `midas_send_sandbox_test`, `midas_get_campaign_health`, `midas_create_artifact`.

---

## 2. Shadow DOM Newsletter Modals & Zero-CLI Next.js Proxy

Unlike iframe-based newsletter forms, MIDAS renders inside an encapsulated **Shadow DOM** root—eliminating CSS leaks while supporting automatic `match-host` color matching, typo protection, progressive profiling, and **Signup Cart Recovery**.

```typescript
// app/api/midas/subscribe/route.ts (1-line server proxy; keeps MIDAS_API_KEY off the browser)
export { POST } from '@midas-aem/client/next';
```

```tsx
'use client';
import { MidasModal, MidasEmbed } from '@midas-aem/client/react';

export function NewsletterCTA() {
  return (
    <>
      <MidasModal
        endpoint="/api/midas/subscribe"
        gongId="weekly-alpha"
        themeMode="match-host"
        progressiveSteps
        developerToggle
        className="px-4 py-2 rounded-xl bg-[#4A2559] text-white font-bold"
      >
        Subscribe
      </MidasModal>

      <MidasEmbed endpoint="/api/midas/subscribe" gongId="weekly-alpha" layout="horizontal" themeMode="match-host" />
    </>
  );
}
```

Or drop directly into static HTML / Webflow / Framer using a write-only **Publishable Key (`midas_pk_...`)**:

```html
<script src="https://midas.pyrexxai.com/api/public/town-crier/widget.js" async></script>
<button data-town-crier-modal data-key="midas_pk_YOUR_GONG_KEY" data-gong="weekly-alpha" data-theme-mode="match-host">
  Subscribe
</button>
```

---

## 3. Cold Outbound Sequences, Behavioral Events & Webhooks

```typescript
import { MidasClient } from '@midas-aem/client';

// Automatically resolves process.env.MIDAS_API_KEY and MIDAS_BASE_URL
const midas = new MidasClient({ baseUrl: 'https://midas.pyrexxai.com' });

// Subscribe contact to a Gong channel
await midas.subscribe({
  email: 'founder@acme.com',
  name: 'Alex Mercer',
  gongId: 'weekly-alpha',
  cadence: 'weekly',
  metadata: { isDeveloper: true },
});

// Track a behavioral SaaS product event
await midas.trackEvent({
  email: 'founder@acme.com',
  eventName: 'trial.expiring',
  idempotencyKey: 'trial_expiring_889',
  properties: { daysLeft: 3 },
});

// Trigger a bounded cold-outreach sweep (<= 5 emails/tick)
await midas.dispatchCampaign('campaign_cuid_123');

// Verify inbound MIDAS webhooks (Node ESM/CJS/Edge safe)
const isValid = MidasClient.verifyWebhookSignature(rawBody, signatureHeader, process.env.MIDAS_WEBHOOK_SECRET!);
```

---

## License

Apache-2.0 — Pyrexx Technologies Inc.