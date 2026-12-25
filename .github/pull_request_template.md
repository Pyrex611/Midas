## Problem

What user or operator problem does this change solve? Link the issue or task ID from `PLANS.md`.

## Approach

What changed and why? Note any public contract changes (MCP tools, REST routes, SDKs, webhook events).

## Verification

- [ ] `npm run verify` passes (typecheck, version check, docs check, dependency guard, tests)
- [ ] `npm run build:server && npm run test:smoke` passes (for server changes)
- [ ] Generated docs are current (`npm run docs:generate`; `docs:check` passes)
- [ ] Changelog entry added under the current version in `CHANGELOG.md`
- [ ] Screenshots or recordings attached for changed screens (UI changes)
- [ ] Tests added or updated for every behavior change
- [ ] No secrets, credentials, or environment files committed

## Risks and rollback

What could break? How do we roll back safely? Note any migration or shared-state implications.

## Test plan

Concrete steps a reviewer can follow to verify the change.
