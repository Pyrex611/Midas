# Changelog

All notable changes to MIDAS are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow the root `package.json` (single source of truth).

## [3.4.0] — 2026-12-25

### Sprint 1 — Correctness & repo hygiene

#### Fixed
- **Duplicate sends are now impossible across crashes and retries.** `emailQueue.service` moves a queued row through `PENDING → PROCESSING → DISPATCHING`. The recovery sweep only returns `PROCESSING` rows (never handed to a provider) to the queue; stale `DISPATCHING` rows are marked `FAILED` for review instead of being resent. Each row carries a stable `idempotencyKey`, sent as Resend's `Idempotency-Key` header, Mailgun's `v:idempotency_key` + deterministic `Message-ID`, and the nodemailer `messageId`.
- **Post-send bookkeeping is atomic.** Outbound status, campaign rotation index, lead status, activity event, draft counter, and pending-row deletion commit in one transaction after the provider accepts the message.
- **`CronLock` fails closed.** Lock acquisition is one atomic `INSERT … ON CONFLICT DO UPDATE … RETURNING` statement; a database error skips the run instead of running unlocked.
- **Tests are hermetic.** `vitest.setup.ts` supplies default test env, `env.ts` never exits under test, and Vitest runs with `pool: 'forks'` + isolation so suites cannot pollute each other.
- **`npm start` now points at the real compiled entry** (`dist/server/server/index.js`).

#### Changed
- Repository hygiene: removed tracked build/agent artifacts (`repomix-output.xml`, `apply-sprint*.mjs`), removed duplicate stale notices (`IMMEDIATE_ACTION.md`, `IMMEDIATE-ACTION.md`), and untracked then re-enabled `package-lock.json` so CI can use `npm ci`.
- Root `package.json` version is now `3.4.0`, matching the documented product version.

### Added
- `prisma/migrations/20261225000000_send_idempotency` adding `idempotency_key` to `PendingEmail` and `OutboundEmail`.
- Tests: `tests/sendIdempotency.test.ts`, `tests/cronLock.test.ts`.

### Sprint 2 — Phase 0 foundations

#### Added
- **Single-source MCP registry** (`server/registry/mcp.json` + `server/registry/index.ts`): 33 tools, protocol versions, server identity, and app version consumed by MCP routes, `.well-known/mcp.json`, and the OpenAPI document.
- **Generated docs & client registry**: `npm run docs:generate` writes `docs/REGISTRY.md` and `src/generated/registry.ts`; `npm run docs:check` fails CI when either drifts.
- **Single version source**: `npm run version:sync` propagates the root `package.json` version to `server.json`, `packages/client`, and `packages/python`; `npm run version:check` gates drift. All packages aligned at `3.4.0`.
- **Request context middleware**: every response carries `X-Request-Id`; access logs are structured JSON and health probes are quiet; the error handler reuses the request ID.
- **Encryption keyring**: ciphertexts are written with a `v1:` envelope prefix and decrypt with `ENCRYPTION_KEYS` (comma-separated, newest first) or `ENCRYPTION_KEY_PREVIOUS` for zero-downtime rotation. Legacy unprefixed values still decrypt.
- `npm run verify` aggregate gate (typecheck, version, docs, deps, tests) wired into CI.
- Tests: `tests/registry.test.ts`, `tests/encryption.test.ts`, `tests/rateLimitFailClosed.test.ts`.

#### Changed
- **Strict TypeScript** enabled in both `tsconfig.server.json` and `tsconfig.client.json` (`resolveJsonModule` on the server).
- **Rate limiting**: auth-challenge and OAuth IP limiters are `failClosed` (503 + `Retry-After` when shared limiting is unavailable), and bucket keys prefer `x-real-ip` over the client-spoofable left-most `X-Forwarded-For` entry.
- **CORS**: localhost origins are only allowed outside production; the default `CORS_ORIGIN` no longer lists localhost.
- **CSV recipient import moved** from the wildcard-CORS public prefix to `POST /api/town-crier/recipients/import`, requiring a dashboard session or API key with `town_crier:write`. The response adds `processedRows` and `insertedCount` aliases for API-key clients. `POST /api/public/town-crier/recipients/import` is removed.
- ESP provider timeouts reduced to 8s (4s for Mailgun tracking disable) so a stalled provider cannot hold a worker past the request budget.

