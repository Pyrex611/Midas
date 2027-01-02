# INSTRUCTIONS.md — Temporary waivers & manual follow-ups

## 1. Mailgun cold-outreach lock — temporarily disabled (requested 2027-01-02)

The Mailgun cold-outreach compliance lock is **temporarily disabled** so Mailgun-connected mailboxes can be used for cold campaigns while testing. **Resend remains blocked.** This waiver is meant to be re-enabled on request.

Files currently changed by the waiver (marked with `shortcut: Mailgun cold-outreach lock is temporarily disabled`):

1. `server/services/compliance.service.ts` — `mailgun` was removed from `COLD_BLOCKED_PROVIDERS`.
2. `server/services/esp/mailgun.provider.ts` — the `payload.isColdOutreach` guard was removed from `MailgunProvider.send`.
3. `tests/coldSendGate.test.ts` — assertions updated to expect Mailgun cold sends allowed and Resend blocked.

### To re-enable (when requested)

1. In `server/services/compliance.service.ts`, restore:
   ```ts
   const COLD_BLOCKED_PROVIDERS: Record<string, string> = {
     mailgun: 'Mailgun',
     resend: 'Resend',
   };
   ```
2. In `server/services/esp/mailgun.provider.ts`, restore at the start of `send()`:
   ```ts
   if (payload.isColdOutreach) {
     throw new Error(
       'Mailgun does not allow unscheduled cold outreach. ' +
       'Cold campaigns can only send through a mailbox connected by Custom SMTP. Assign an SMTP mailbox to this campaign, then try again.'
     );
   }
   ```
3. In `tests/coldSendGate.test.ts`, restore the Mailgun blocked expectations and the provider-level Mailgun throw assertion.
4. Run `npm run verify && npm run build`.
5. Commit with a `fix(compliance): re-enable Mailgun cold-outreach lock` message and deploy.

**Risk while disabled:** Mailgun does not allow unscheduled cold outreach; sending cold campaigns through Mailgun can lead to account suspension or deliverability penalties. Do not leave this waiver in place longer than needed.
