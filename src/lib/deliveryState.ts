export type DeliveryState = 'pending' | 'sent' | 'delivered' | 'opened' | 'bounced' | 'failed' | 'complaint';

export interface DeliveryFields {
  isIncoming?: boolean;
  status?: string | null;
  error?: string | null;
  deliveredAt?: string | Date | null;
  openedAt?: string | Date | null;
  clickedAt?: string | Date | null;
  bouncedAt?: string | Date | null;
  spamComplaint?: boolean | null;
}

/** Chat-style delivery state of a message you sent. Returns null for messages you received. */
export function deliveryState(m: DeliveryFields): DeliveryState | null {
  if (m.isIncoming) return null;
  if (m.bouncedAt || m.status === 'BOUNCED') return 'bounced';
  if (m.spamComplaint) return 'complaint';
  if (m.status === 'FAILED' || m.error) return 'failed';
  if (m.openedAt || m.clickedAt) return 'opened';
  if (m.deliveredAt || m.status === 'DELIVERED') return 'delivered';
  if (m.status === 'PENDING' || m.status === 'QUEUED') return 'pending';
  return 'sent';
}

export const DELIVERY_LABEL: Record<DeliveryState, string> = {
  pending: 'Sending',
  sent: 'Sent',
  delivered: 'Delivered',
  opened: 'Opened',
  bounced: 'Bounced: this address is invalid or rejected the message',
  failed: 'Not sent',
  complaint: 'The recipient marked this as spam',
};
