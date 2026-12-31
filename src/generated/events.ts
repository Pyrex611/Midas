// GENERATED. DO NOT EDIT. Run `npm run docs:generate`.
// Source: server/registry/events.json

export interface WebhookEventDefinition {
  readonly name: string;
  readonly label: string;
  readonly category: string;
  readonly description: string;
  readonly example: Record<string, unknown>;
}

export const WEBHOOK_SIGNATURE_HEADER = "X-Midas-Signature";
export const WEBHOOK_SIGNATURE_SCHEME = "t=<unix_sec>,v1=<hex HMAC-SHA256 of \"<timestamp>.<raw_body>\">";
export const WEBHOOK_EVENT_EXAMPLE_TIMESTAMP = 1768478400;
export const WEBHOOK_EVENT_EXAMPLE_ID = "evt_1768478400_ab12cd34";
export const WEBHOOK_EVENTS: readonly WebhookEventDefinition[] = [
  {
    name: "magnet.captured",
    label: "Lead capture started",
    category: "Town Crier",
    description: "Fired when a visitor's partial details are captured on a Gong form or embed, before signup completes.",
    example: {"captureSessionId":"cm_capture_example","email":"alex@example.com","gongId":"cm_gong_example","status":"INCOMPLETE","partialData":{"name":"Alex Mercer","company":"Acme Corp","utm_source":"newsletter","deviceType":"Desktop"},"capturedAt":"2026-01-15T12:00:00.000Z"},
  },
  {
    name: "magnet.completed",
    label: "Lead capture completed",
    category: "Town Crier",
    description: "Fired when an individual subscriber completes a Gong signup through an immediate subscribe, double opt-in confirmation, or cart recovery.",
    example: {"recipientId":"cm_recipient_example","email":"alex@example.com","name":"Alex Mercer","cadence":"weekly","gongId":"cm_gong_example","gongSlug":"weekly-alpha","source":"publishable_embed","status":"SUBSCRIBED","tags":["newsletter","gong:weekly-alpha"]},
  },
  {
    name: "email.delivered",
    label: "Email delivered",
    category: "Deliverability",
    description: "Fired when the receiving mail server accepts a message. messageType and related IDs identify cold outreach, sequence, newsletter, welcome, double opt-in, or recovery mail.",
    example: {"outboundEmailId":"tc_seq_cm_seqdelivery_example","recipient":"alex@example.com","deliveredAt":"2026-01-15T12:00:05.000Z","messageType":"sequence","recipientId":"cm_recipient_example","sequenceDeliveryId":"cm_seqdelivery_example","stepId":"cm_seqstep_example","subscriptionId":"cm_gongsubscription_example"},
  },
  {
    name: "gong.subscribed",
    label: "Gong subscribed",
    category: "Town Crier",
    description: "Fired when a subscriber joins a Gong through a single signup or bulk import.",
    example: {"recipientId":"cm_recipient_example","email":"alex@example.com","name":"Alex Mercer","cadence":"weekly","gongId":"cm_gong_example","gongSlug":"weekly-alpha","tags":["newsletter","gong:weekly-alpha"],"metadata":{"country":"US","deviceType":"Desktop"}},
  },
  {
    name: "gong.unsubscribed",
    label: "Gong unsubscribed",
    category: "Town Crier",
    description: "Fired when a subscriber opts out of a Gong or newsletter.",
    example: {"recipientId":"cm_recipient_example","email":"alex@example.com","gongId":"cm_gong_example"},
  },
  {
    name: "gong.abandoned",
    label: "Gong recovery sent",
    category: "Town Crier",
    description: "Fired when a cart-recovery email is sent for an incomplete Gong signup.",
    example: {"captureSessionId":"cm_capture_example","email":"alex@example.com","gongId":"cm_gong_example","gongSlug":"weekly-alpha","partialData":{"name":"Alex Mercer","company":"Acme Corp"},"recoverySentAt":"2026-01-15T13:00:00.000Z"},
  },
  {
    name: "lead.replied",
    label: "Lead replied",
    category: "Outbound",
    description: "Fired when a lead replies to a cold campaign email.",
    example: {"leadId":"cm_lead_example","leadEmail":"sarah@acme.com","leadName":"Sarah Chen","campaignId":"cm_campaign_example","emailId":"cm_inbound_email_example","subject":"Re: Quick question","intent":"MEETING_REQUEST","snippet":"Send a calendar link and I will pick a time.","repliedAt":"2026-01-15T14:00:00.000Z"},
  },
  {
    name: "lead.bounced",
    label: "Lead bounced",
    category: "Deliverability",
    description: "Fired when a cold outreach email bounces or fails delivery.",
    example: {"leadId":"cm_lead_example","email":"sarah@acme.com","campaignId":"cm_campaign_example","bouncedAt":"2026-01-15T14:05:00.000Z"},
  },
  {
    name: "lead.unsubscribed",
    label: "Lead unsubscribed",
    category: "Outbound",
    description: "Fired when a lead is suppressed after a spam complaint.",
    example: {"leadId":"cm_lead_example","email":"sarah@acme.com","reason":"spam_complaint"},
  },
  {
    name: "deal.booked",
    label: "Tracked link clicked",
    category: "Outbound",
    description: "Fired when a tracked link in a cold outreach email is clicked.",
    example: {"leadId":"cm_lead_example","campaignId":"cm_campaign_example","outboundEmailId":"cm_outbound_email_example","targetUrl":"https://cal.com/acme/intro","clickedAt":"2026-01-15T15:00:00.000Z"},
  },
  {
    name: "deliverability.circuit_tripped",
    label: "Circuit breaker tripped",
    category: "Deliverability",
    description: "Fired when a sending domain trips the bounce or complaint circuit breaker and is paused.",
    example: {"domainId":"cm_domain_example","domainName":"mail.acme.com","bounceRate":0.052,"complaintRate":0.001,"status":"paused_health_risk","trippedAt":"2026-01-15T16:00:00.000Z"},
  },
  {
    name: "event.tracked",
    label: "Behavioral event tracked",
    category: "Automation",
    description: "Fired when a behavioral or transactional event is accepted by the event engine.",
    example: {"eventId":"cm_behavioral_event_example","email":"alex@example.com","eventName":"trial.expiring","properties":{"daysLeft":3,"plan":"Chief"},"actionsTriggered":1},
  },
  {
    name: "article.published",
    label: "Web essay published",
    category: "Town Crier",
    description: "Fired when a web-only essay is published to the public blog archive, for any website or headless blog that subscribes.",
    example: {"issueId":"br_example","slug":"cold-email-deliverability-2027","title":"Cold email deliverability in 2027","excerpt":"A practical playbook for founders.","seoDescription":"A practical playbook for founders.","path":"/g/acme/weekly/issues/cold-email-deliverability-2027","url":"https://midas.pyrexxai.com/g/acme/weekly/issues/cold-email-deliverability-2027","contentHtml":"<h3>Why deliverability matters</h3><p>...</p>","publishedAt":"2026-01-15T12:00:00.000Z","gong":{"id":"cm_gong_example","slug":"weekly","name":"Acme Weekly"}},
  },
  {
    name: "webhook.test",
    label: "Test ping",
    category: "System",
    description: "Fired by the Test Ping button to verify endpoint reachability and signature verification.",
    example: {"message":"Midas CRM webhook ping verification","subscriptionId":"cm_subscription_example","pingedAt":"2026-01-15T12:00:00.000Z"},
  },
  {
    name: "transactional.sent",
    label: "Transactional sent",
    category: "Transactional",
    description: "Fired when a transactional or operational email is accepted by the ESP provider.",
    example: {"messageId":"txm_example","recipient":"alex@example.com","templateSlug":"order-alert","category":"operational","provider":"brevo","providerMessageId":"<provider-id>","correlationId":"order-1042","metadata":{"orderCode":"JB-1042"},"occurredAt":"2026-12-30T12:00:00.000Z"},
  },
  {
    name: "transactional.delivered",
    label: "Transactional delivered",
    category: "Transactional",
    description: "Fired when the ESP reports that a transactional or operational email was delivered.",
    example: {"messageId":"txm_example","recipient":"alex@example.com","templateSlug":"order-alert","category":"operational","provider":"brevo","providerMessageId":"<provider-id>","correlationId":"order-1042","metadata":{"orderCode":"JB-1042"},"occurredAt":"2026-12-30T12:00:02.000Z"},
  },
  {
    name: "transactional.bounced",
    label: "Transactional bounced",
    category: "Transactional",
    description: "Fired when the ESP reports a hard bounce, block or invalid address for a transactional email. The recipient is added to the all-scope blocklist.",
    example: {"messageId":"txm_example","recipient":"alex@example.com","templateSlug":"order-alert","category":"operational","provider":"brevo","providerMessageId":"<provider-id>","correlationId":"order-1042","metadata":{"orderCode":"JB-1042"},"occurredAt":"2026-12-30T12:00:03.000Z","error":"Brevo hard_bounce"},
  },
  {
    name: "transactional.complained",
    label: "Transactional complained",
    category: "Transactional",
    description: "Fired when the ESP reports a spam complaint for a transactional email. The recipient is added to the all-scope blocklist.",
    example: {"messageId":"txm_example","recipient":"alex@example.com","templateSlug":"order-alert","category":"operational","provider":"brevo","providerMessageId":"<provider-id>","correlationId":"order-1042","metadata":{"orderCode":"JB-1042"},"occurredAt":"2026-12-30T12:00:04.000Z","error":"Brevo complaint"},
  },
  {
    name: "transactional.failed",
    label: "Transactional failed",
    category: "Transactional",
    description: "Fired when a transactional email send fails permanently after bounded retries.",
    example: {"messageId":"txm_example","recipient":"alex@example.com","templateSlug":"order-alert","category":"operational","provider":"brevo","providerMessageId":null,"correlationId":"order-1042","metadata":{"orderCode":"JB-1042"},"occurredAt":"2026-12-30T12:00:05.000Z","error":"Brevo rejected the request"},
  },
  {
    name: "transactional.suppressed",
    label: "Transactional suppressed",
    category: "Transactional",
    description: "Fired when a transactional email is not sent because the recipient is suppressed (all-scope blocklist, prior hard bounce or complaint).",
    example: {"messageId":"txm_example","recipient":"alex@example.com","templateSlug":"order-alert","category":"operational","provider":"brevo","providerMessageId":null,"correlationId":"order-1042","metadata":{"orderCode":"JB-1042"},"occurredAt":"2026-12-30T12:00:00.500Z"},
  },
];

export const WEBHOOK_EVENT_NAMES: readonly string[] = WEBHOOK_EVENTS.map((event) => event.name);

export function buildWebhookExampleEnvelope(eventName: string) {
  const event = WEBHOOK_EVENTS.find((candidate) => candidate.name === eventName);
  if (!event) return null;
  return {
    id: WEBHOOK_EVENT_EXAMPLE_ID,
    event: event.name,
    timestamp: WEBHOOK_EVENT_EXAMPLE_TIMESTAMP,
    data: event.example,
  };
}
