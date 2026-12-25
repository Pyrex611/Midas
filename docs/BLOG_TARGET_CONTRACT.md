# MIDAS → Blog Publishing Webhook Contract v1.1

Status: proposed upgrade to the webhook implemented in `Pyrexx-AI/pyrexxai` (`origin/stable`, `app/api/webhooks/repget/route.ts`).
Audit date: 2026-12-25. The existing RepGet route is a solid baseline; this document lists its gaps and defines the
versioned contract MIDAS should send and MIDAS-hosted blogs should accept.

---

## 1. Findings in the current RepGet implementation

| # | Area | Shortcoming | Risk |
|---|---|---|---|
| 1 | Replay / idempotency | No timestamp header, no tolerance window, no `eventId`. Signed payloads are valid forever and can be replayed. | Duplicate posts, resurrected drafts, replay of stale updates |
| 2 | Signing | Single shared secret, optional `sha256=` prefix across five header names. No key rotation, no multi-secret verification. | Key rotation requires downtime; ambiguous header source |
| 3 | Body sanitization | Regex-based sanitizer allows arbitrary tags/style attributes, is bypassable with entities or newlines, and mirrored assets can be SVG. | Stored XSS on the public blog |
| 4 | Markdown handling | `markdown` is passed through as if it were HTML. | Raw markdown rendered or stripped silently |
| 5 | Image mirroring | Fetches any `https` URL, follows redirects, no private-IP/DNS guard, 3 s timeout, sequential (≤ 8), no magic-byte check, trusts `Content-Type`, accepts SVG, buffers up to 8 MB after download, silently hotlinks the original on failure. | SSRF into internal networks, XSS via SVG, slow webhook, broken images later |
| 6 | Request shape | No `schemaVersion`. The handler guesses among `article`, `post`, `data`, `payload`, `item` and 12 possible HTML fields. | Brittle to any MIDAS field rename |
| 7 | Request limits | No explicit body-size cap on the route. | Memory abuse |
| 8 | Lifecycle | Future `publishedAt` is not treated as `scheduled`; unknown statuses collapse to draft; no `unpublished` / `deleted` semantics; slug rename does not add a redirect. | Stale or 404 posts after edits |
| 9 | SEO | No `canonicalUrl`, `metaTitle`, `metaDescription`, `noindex`, or `heroAlt` handling. | Duplicate content, poor previews |
| 10 | FAQ | Extracted by matching the exact English `h2` "Frequently Asked Questions" and following `h3`/`p`. | Breaks with wording or locale changes, or structured data |
| 11 | Preview auth | Preview token is derived deterministically from `slug + REPGET_WEBHOOK_SECRET` with no expiry; `verifyBlogPreviewSecret` also accepts the raw `BLOG_PREVIEW_SECRET` as a token. | Permanent preview URLs, master-secret bypass |
| 12 | Response contract | No `id`, `eventId`, `schemaVersion`, or machine-readable `code`; 500 on DB failure without retry hint; error payload echoes `receivedKeys`. | Hard to debug, leaks payload shape, no retry policy |
| 13 | Async work | Image mirroring runs inside the webhook request. | Timeouts and upstream retries cause duplicate work |
| 14 | Observability / tests | No tests; no correlation ID echoed. | Regressions undetected |
| 15 | Branch hygiene | Implementation exists only on `origin/stable`; local `main` and production branch expectations are unclear. | Deploying `main` silently drops the webhook |

## 2. Contract v1.1 (MIDAS sender)

Headers:

```
Content-Type: application/json
User-Agent: MIDAS-Webhook/1.1
X-Midas-Signature: t=1766660000,v1=<hex hmac_sha256(secret, `${t}.${rawBody}`)>
X-Midas-Timestamp: 1766660000
X-Midas-Event-Id: evt_01J...
X-Midas-Delivery-Attempt: 1
```

Verification rules for the receiver:

1. Read the raw request body (no JSON re-serialization).
2. Reject when `|now - t| > 300` seconds.
3. Compute `hex hmac_sha256(secret, `${t}.${rawBody}`)` and compare in constant time.
4. Accept comma-separated secrets during rotation. Keep legacy `X-Webhook-Signature: sha256=<hex hmac(body)>` accepted during migration.
5. Deduplicate on `X-Midas-Event-Id` (or envelope `eventId`) for at least 7 days; replay the stored response for duplicates.

Envelope:

```json
{
  "schemaVersion": "1.1",
  "event": "article.published",
  "eventId": "evt_01J...",
  "occurredAt": "2026-12-25T10:00:00.000Z",
  "siteId": "pyrexxai",
  "article": {
    "externalId": "br_9f2...",
    "title": "Cold email deliverability in 2027",
    "slug": "cold-email-deliverability-2027",
    "excerpt": "One-sentence summary",
    "content_html": "<h2>...</h2><p>...</p>",
    "content_blocks": [{ "type": "paragraph", "text": "..." }],
    "markdown": "## ...",
    "coverImage": { "url": "https://cdn.midas.example/blog/abc.webp", "alt": "Editorial photo of ...", "width": 1600, "height": 900 },
    "status": "published",
    "publishedAt": "2026-12-25T10:00:00.000Z",
    "updatedAt": "2026-12-25T10:00:00.000Z",
    "authorName": "Acme Team",
    "tags": ["deliverability", "email"],
    "canonicalUrl": "https://midas.pyrexxai.com/blog/cold-email-deliverability-2027",
    "seo": { "metaTitle": "...", "metaDescription": "...", "noindex": false },
    "faq": [{ "q": "What is SPF?", "a": "..." }],
    "links": [{ "label": "Pricing guide", "url": "https://...", "kind": "artifact" }]
  }
}
```

Events: `ping`, `article.draft`, `article.scheduled`, `article.published`, `article.updated`, `article.unpublished`, `article.deleted`.
Provide exactly one content representation (`content_html` preferred, `content_blocks` optional, `markdown` optional and explicitly converted).

Receiver behaviour:

- `article.deleted`: soft-delete or remove from all public routes, return 200 with `{ ok: true, eventId, action: "deleted" }`.
- `article.unpublished`: remove from public index, keep preview access, 200.
- `scheduled`: store with `status: "scheduled"`; do not expose until `publishedAt <= now`.
- Slug rename: write a 301 redirect from the previous slug, or return `409 { code: "slug_taken" }`.
- Assets: URL must be on allowlisted MIDAS CDN hostnames, HTTPS only, resolved IP checked against private ranges, redirects re-validated per hop, `Content-Type` must be `image/png|jpeg|webp|avif`, magic bytes verified, SVG rejected, download bounded by `Content-Length` and a 10 MB cap, and processing performed asynchronously after responding `202`.
- Sanitization: allowlist tags/attributes (no `style`, no `on*`, no `javascript:`), decode entities before filtering, apply to mirrored HTML and any inline SVG is dropped.
- FAQ: prefer structured `faq[]`; fall back to heading parsing only when absent.
- Preview: token = random opaque ID stored server-side with `expiresAt <= 24h`; never derive from the webhook secret; never accept the master secret as a token.
- Success response: `200 { ok: true, schemaVersion: "1.1", eventId, id, action, slug }`.
- Error response: `{ ok: false, code: "invalid_signature" | "stale_timestamp" | "unsupported_schema" | "slug_taken" | "storage_unavailable", message, eventId }`; add `Retry-After` on 5xx.
- Unknown `schemaVersion` major → `400 { code: "unsupported_schema" }`, never silently coerce.

## 3. Patch checklist for `pyrexxai`

1. Parse signature header `t=,v1=` + timestamp tolerance + `X-Midas-Event-Id` dedupe table.
2. Replace regex sanitizer with allowlist sanitizer (e.g. `sanitize-html`), decode entities first, strip `style` and `on*`, drop SVG.
3. Convert `markdown` explicitly when HTML is absent; reject payloads with no content field.
4. Move image mirroring to a background job; add SSRF guard, magic-byte sniff, size cap, and host allowlist.
5. Accept the v1.1 envelope directly; keep the legacy field-guessing path behind a `schemaVersion` absence check for one release.
6. Handle `scheduled`, `unpublished`, `deleted`, slug redirects, and SEO fields.
7. Replace deterministic preview tokens with expiring server-side records; stop accepting `BLOG_PREVIEW_SECRET` as a token.
8. Bound request body to 1 MB; return structured errors with `eventId`; drop `receivedKeys` from responses.
9. Add route tests for signature, replay, sanitization, schedule, delete, and slug change.
10. Merge `origin/stable` webhook implementation into the deploy branch (`main`) or document `stable` as production.
