/**
 * Canonical user-facing product terms (ADR-10). New UI copy imports these
 * instead of hardcoding internal or technical names.
 */
export const UI_LABELS = {
  productName: 'MIDAS',
  newsletterChannel: 'Newsletter channel',
  newsletterChannels: 'Newsletter channels',
  newsletterChannelToken: 'Channel name',
  newsletterIssue: 'Newsletter issue',
  subscribers: 'Subscribers',
  messageVariations: 'Message variations',
  websiteSignupModal: 'Website signup modal',
  sendingMailbox: 'Sending mailbox',
  emailAuthRecords: 'Email authentication records',
  redirectHost: 'Redirect destination',
} as const;

export const BANNED_UI_JARGON = ['CIMD', 'Shadow-DOM', 'Shadow DOM', 'Spintax', 'PKCE', 'DCR', 'Gong'] as const;

export type UiLabelKey = keyof typeof UI_LABELS;
