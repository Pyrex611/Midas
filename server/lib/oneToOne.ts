/** Rules for one-to-one mail started from the Unified Inbox. Kept separate so it can be tested on its own. */
export function checkOneToOneAllowed(input: { confirmed: unknown; espProvider?: string | null }): { ok: true } | { ok: false; error: string } {
  if (input.confirmed !== true) {
    return { ok: false, error: 'Please tick the box to confirm this is a one-to-one message you are entitled to send.' };
  }
  if ((input.espProvider || '').toLowerCase() === 'resend') {
    return { ok: false, error: 'Resend does not allow one-to-one outreach to people who have not asked to hear from you. Choose a mailbox connected through SMTP or Mailgun.' };
  }
  return { ok: true };
}
