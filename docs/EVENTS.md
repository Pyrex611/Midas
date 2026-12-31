<!-- GENERATED. DO NOT EDIT. Run `npm run docs:generate`. Source: server/registry/events.json -->
# MIDAS Webhook Event Catalogue

- Events: 20
- Signature header: `X-Midas-Signature`
- Signature format: `t=<unix_sec>,v1=<hex HMAC-SHA256 of "<timestamp>.<raw_body>">`
- Example envelope: `{ "id": "evt_1768478400_ab12cd34", "event": "<event>", "timestamp": 1768478400, "data": { ... } }`
- Retries: up to 3 delivery attempts with SSRF protection and no redirects.

| Event | Category | Label | Description |
| --- | --- | --- | --- |
| `magnet.captured` | Town Crier | Lead capture started | Fired when a visitor's partial details are captured on a Gong form or embed, before signup completes. |
| `magnet.completed` | Town Crier | Lead capture completed | Fired when an individual subscriber completes a Gong signup through an immediate subscribe, double opt-in confirmation, or cart recovery. |
| `email.delivered` | Deliverability | Email delivered | Fired when the receiving mail server accepts a message. messageType and related IDs identify cold outreach, sequence, newsletter, welcome, double opt-in, or recovery mail. |
| `gong.subscribed` | Town Crier | Gong subscribed | Fired when a subscriber joins a Gong through a single signup or bulk import. |
| `gong.unsubscribed` | Town Crier | Gong unsubscribed | Fired when a subscriber opts out of a Gong or newsletter. |
| `gong.abandoned` | Town Crier | Gong recovery sent | Fired when a cart-recovery email is sent for an incomplete Gong signup. |
| `lead.replied` | Outbound | Lead replied | Fired when a lead replies to a cold campaign email. |
| `lead.bounced` | Deliverability | Lead bounced | Fired when a cold outreach email bounces or fails delivery. |
| `lead.unsubscribed` | Outbound | Lead unsubscribed | Fired when a lead is suppressed after a spam complaint. |
| `deal.booked` | Outbound | Tracked link clicked | Fired when a tracked link in a cold outreach email is clicked. |
| `deliverability.circuit_tripped` | Deliverability | Circuit breaker tripped | Fired when a sending domain trips the bounce or complaint circuit breaker and is paused. |
| `event.tracked` | Automation | Behavioral event tracked | Fired when a behavioral or transactional event is accepted by the event engine. |
| `article.published` | Town Crier | Web essay published | Fired when a web-only essay is published to the public blog archive, for any website or headless blog that subscribes. |
| `webhook.test` | System | Test ping | Fired by the Test Ping button to verify endpoint reachability and signature verification. |
| `transactional.sent` | Transactional | Transactional sent | Fired when a transactional or operational email is accepted by the ESP provider. |
| `transactional.delivered` | Transactional | Transactional delivered | Fired when the ESP reports that a transactional or operational email was delivered. |
| `transactional.bounced` | Transactional | Transactional bounced | Fired when the ESP reports a hard bounce, block or invalid address for a transactional email. The recipient is added to the all-scope blocklist. |
| `transactional.complained` | Transactional | Transactional complained | Fired when the ESP reports a spam complaint for a transactional email. The recipient is added to the all-scope blocklist. |
| `transactional.failed` | Transactional | Transactional failed | Fired when a transactional email send fails permanently after bounded retries. |
| `transactional.suppressed` | Transactional | Transactional suppressed | Fired when a transactional email is not sent because the recipient is suppressed (all-scope blocklist, prior hard bounce or complaint). |

## Event examples

### `magnet.captured`

Lead capture started — Fired when a visitor's partial details are captured on a Gong form or embed, before signup completes.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "magnet.captured",
  "timestamp": 1768478400,
  "data": {
    "captureSessionId": "cm_capture_example",
    "email": "alex@example.com",
    "gongId": "cm_gong_example",
    "status": "INCOMPLETE",
    "partialData": {
      "name": "Alex Mercer",
      "company": "Acme Corp",
      "utm_source": "newsletter",
      "deviceType": "Desktop"
    },
    "capturedAt": "2026-01-15T12:00:00.000Z"
  }
}
```

### `magnet.completed`

Lead capture completed — Fired when an individual subscriber completes a Gong signup through an immediate subscribe, double opt-in confirmation, or cart recovery.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "magnet.completed",
  "timestamp": 1768478400,
  "data": {
    "recipientId": "cm_recipient_example",
    "email": "alex@example.com",
    "name": "Alex Mercer",
    "cadence": "weekly",
    "gongId": "cm_gong_example",
    "gongSlug": "weekly-alpha",
    "source": "publishable_embed",
    "status": "SUBSCRIBED",
    "tags": [
      "newsletter",
      "gong:weekly-alpha"
    ]
  }
}
```

### `email.delivered`

Email delivered — Fired when the receiving mail server accepts a message. messageType and related IDs identify cold outreach, sequence, newsletter, welcome, double opt-in, or recovery mail.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "email.delivered",
  "timestamp": 1768478400,
  "data": {
    "outboundEmailId": "tc_seq_cm_seqdelivery_example",
    "recipient": "alex@example.com",
    "deliveredAt": "2026-01-15T12:00:05.000Z",
    "messageType": "sequence",
    "recipientId": "cm_recipient_example",
    "sequenceDeliveryId": "cm_seqdelivery_example",
    "stepId": "cm_seqstep_example",
    "subscriptionId": "cm_gongsubscription_example"
  }
}
```

### `gong.subscribed`

Gong subscribed — Fired when a subscriber joins a Gong through a single signup or bulk import.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "gong.subscribed",
  "timestamp": 1768478400,
  "data": {
    "recipientId": "cm_recipient_example",
    "email": "alex@example.com",
    "name": "Alex Mercer",
    "cadence": "weekly",
    "gongId": "cm_gong_example",
    "gongSlug": "weekly-alpha",
    "tags": [
      "newsletter",
      "gong:weekly-alpha"
    ],
    "metadata": {
      "country": "US",
      "deviceType": "Desktop"
    }
  }
}
```

### `gong.unsubscribed`

Gong unsubscribed — Fired when a subscriber opts out of a Gong or newsletter.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "gong.unsubscribed",
  "timestamp": 1768478400,
  "data": {
    "recipientId": "cm_recipient_example",
    "email": "alex@example.com",
    "gongId": "cm_gong_example"
  }
}
```

### `gong.abandoned`

Gong recovery sent — Fired when a cart-recovery email is sent for an incomplete Gong signup.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "gong.abandoned",
  "timestamp": 1768478400,
  "data": {
    "captureSessionId": "cm_capture_example",
    "email": "alex@example.com",
    "gongId": "cm_gong_example",
    "gongSlug": "weekly-alpha",
    "partialData": {
      "name": "Alex Mercer",
      "company": "Acme Corp"
    },
    "recoverySentAt": "2026-01-15T13:00:00.000Z"
  }
}
```

### `lead.replied`

Lead replied — Fired when a lead replies to a cold campaign email.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "lead.replied",
  "timestamp": 1768478400,
  "data": {
    "leadId": "cm_lead_example",
    "leadEmail": "sarah@acme.com",
    "leadName": "Sarah Chen",
    "campaignId": "cm_campaign_example",
    "emailId": "cm_inbound_email_example",
    "subject": "Re: Quick question",
    "intent": "MEETING_REQUEST",
    "snippet": "Send a calendar link and I will pick a time.",
    "repliedAt": "2026-01-15T14:00:00.000Z"
  }
}
```

### `lead.bounced`

Lead bounced — Fired when a cold outreach email bounces or fails delivery.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "lead.bounced",
  "timestamp": 1768478400,
  "data": {
    "leadId": "cm_lead_example",
    "email": "sarah@acme.com",
    "campaignId": "cm_campaign_example",
    "bouncedAt": "2026-01-15T14:05:00.000Z"
  }
}
```

### `lead.unsubscribed`

Lead unsubscribed — Fired when a lead is suppressed after a spam complaint.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "lead.unsubscribed",
  "timestamp": 1768478400,
  "data": {
    "leadId": "cm_lead_example",
    "email": "sarah@acme.com",
    "reason": "spam_complaint"
  }
}
```

### `deal.booked`

Tracked link clicked — Fired when a tracked link in a cold outreach email is clicked.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "deal.booked",
  "timestamp": 1768478400,
  "data": {
    "leadId": "cm_lead_example",
    "campaignId": "cm_campaign_example",
    "outboundEmailId": "cm_outbound_email_example",
    "targetUrl": "https://cal.com/acme/intro",
    "clickedAt": "2026-01-15T15:00:00.000Z"
  }
}
```

### `deliverability.circuit_tripped`

Circuit breaker tripped — Fired when a sending domain trips the bounce or complaint circuit breaker and is paused.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "deliverability.circuit_tripped",
  "timestamp": 1768478400,
  "data": {
    "domainId": "cm_domain_example",
    "domainName": "mail.acme.com",
    "bounceRate": 0.052,
    "complaintRate": 0.001,
    "status": "paused_health_risk",
    "trippedAt": "2026-01-15T16:00:00.000Z"
  }
}
```

### `event.tracked`

Behavioral event tracked — Fired when a behavioral or transactional event is accepted by the event engine.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "event.tracked",
  "timestamp": 1768478400,
  "data": {
    "eventId": "cm_behavioral_event_example",
    "email": "alex@example.com",
    "eventName": "trial.expiring",
    "properties": {
      "daysLeft": 3,
      "plan": "Chief"
    },
    "actionsTriggered": 1
  }
}
```

### `article.published`

Web essay published — Fired when a web-only essay is published to the public blog archive, for any website or headless blog that subscribes.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "article.published",
  "timestamp": 1768478400,
  "data": {
    "issueId": "br_example",
    "slug": "cold-email-deliverability-2027",
    "title": "Cold email deliverability in 2027",
    "excerpt": "A practical playbook for founders.",
    "seoDescription": "A practical playbook for founders.",
    "path": "/g/acme/weekly/issues/cold-email-deliverability-2027",
    "url": "https://midas.pyrexxai.com/g/acme/weekly/issues/cold-email-deliverability-2027",
    "contentHtml": "<h3>Why deliverability matters</h3><p>...</p>",
    "publishedAt": "2026-01-15T12:00:00.000Z",
    "gong": {
      "id": "cm_gong_example",
      "slug": "weekly",
      "name": "Acme Weekly"
    }
  }
}
```

### `webhook.test`

Test ping — Fired by the Test Ping button to verify endpoint reachability and signature verification.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "webhook.test",
  "timestamp": 1768478400,
  "data": {
    "message": "Midas CRM webhook ping verification",
    "subscriptionId": "cm_subscription_example",
    "pingedAt": "2026-01-15T12:00:00.000Z"
  }
}
```

### `transactional.sent`

Transactional sent — Fired when a transactional or operational email is accepted by the ESP provider.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "transactional.sent",
  "timestamp": 1768478400,
  "data": {
    "messageId": "txm_example",
    "recipient": "alex@example.com",
    "templateSlug": "order-alert",
    "category": "operational",
    "provider": "brevo",
    "providerMessageId": "<provider-id>",
    "correlationId": "order-1042",
    "metadata": {
      "orderCode": "JB-1042"
    },
    "occurredAt": "2026-12-30T12:00:00.000Z"
  }
}
```

### `transactional.delivered`

Transactional delivered — Fired when the ESP reports that a transactional or operational email was delivered.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "transactional.delivered",
  "timestamp": 1768478400,
  "data": {
    "messageId": "txm_example",
    "recipient": "alex@example.com",
    "templateSlug": "order-alert",
    "category": "operational",
    "provider": "brevo",
    "providerMessageId": "<provider-id>",
    "correlationId": "order-1042",
    "metadata": {
      "orderCode": "JB-1042"
    },
    "occurredAt": "2026-12-30T12:00:02.000Z"
  }
}
```

### `transactional.bounced`

Transactional bounced — Fired when the ESP reports a hard bounce, block or invalid address for a transactional email. The recipient is added to the all-scope blocklist.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "transactional.bounced",
  "timestamp": 1768478400,
  "data": {
    "messageId": "txm_example",
    "recipient": "alex@example.com",
    "templateSlug": "order-alert",
    "category": "operational",
    "provider": "brevo",
    "providerMessageId": "<provider-id>",
    "correlationId": "order-1042",
    "metadata": {
      "orderCode": "JB-1042"
    },
    "occurredAt": "2026-12-30T12:00:03.000Z",
    "error": "Brevo hard_bounce"
  }
}
```

### `transactional.complained`

Transactional complained — Fired when the ESP reports a spam complaint for a transactional email. The recipient is added to the all-scope blocklist.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "transactional.complained",
  "timestamp": 1768478400,
  "data": {
    "messageId": "txm_example",
    "recipient": "alex@example.com",
    "templateSlug": "order-alert",
    "category": "operational",
    "provider": "brevo",
    "providerMessageId": "<provider-id>",
    "correlationId": "order-1042",
    "metadata": {
      "orderCode": "JB-1042"
    },
    "occurredAt": "2026-12-30T12:00:04.000Z",
    "error": "Brevo complaint"
  }
}
```

### `transactional.failed`

Transactional failed — Fired when a transactional email send fails permanently after bounded retries.

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "transactional.failed",
  "timestamp": 1768478400,
  "data": {
    "messageId": "txm_example",
    "recipient": "alex@example.com",
    "templateSlug": "order-alert",
    "category": "operational",
    "provider": "brevo",
    "providerMessageId": null,
    "correlationId": "order-1042",
    "metadata": {
      "orderCode": "JB-1042"
    },
    "occurredAt": "2026-12-30T12:00:05.000Z",
    "error": "Brevo rejected the request"
  }
}
```

### `transactional.suppressed`

Transactional suppressed — Fired when a transactional email is not sent because the recipient is suppressed (all-scope blocklist, prior hard bounce or complaint).

```json
{
  "id": "evt_1768478400_ab12cd34",
  "event": "transactional.suppressed",
  "timestamp": 1768478400,
  "data": {
    "messageId": "txm_example",
    "recipient": "alex@example.com",
    "templateSlug": "order-alert",
    "category": "operational",
    "provider": "brevo",
    "providerMessageId": null,
    "correlationId": "order-1042",
    "metadata": {
      "orderCode": "JB-1042"
    },
    "occurredAt": "2026-12-30T12:00:00.500Z"
  }
}
```
