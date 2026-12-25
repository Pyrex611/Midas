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
