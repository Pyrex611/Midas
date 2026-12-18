import { describe, it, expect } from 'vitest';
import { deliveryState } from '../src/lib/deliveryState';

const t = '2026-12-13T10:00:00Z';
describe('chat-style delivery state', () => {
  it('shows nothing for messages you received', () => expect(deliveryState({ isIncoming: true })).toBeNull());
  it('sent is one grey tick', () => expect(deliveryState({ status: 'SENT' })).toBe('sent'));
  it('delivered is two grey ticks', () => expect(deliveryState({ status: 'SENT', deliveredAt: t })).toBe('delivered'));
  it('opened or clicked is blue', () => {
    expect(deliveryState({ status: 'SENT', deliveredAt: t, openedAt: t })).toBe('opened');
    expect(deliveryState({ status: 'SENT', clickedAt: t })).toBe('opened');
  });
  it('a bounce wins over everything else', () => {
    expect(deliveryState({ status: 'BOUNCED', deliveredAt: t, openedAt: t })).toBe('bounced');
    expect(deliveryState({ bouncedAt: t })).toBe('bounced');
  });
  it('a failed send is not shown as sent', () => expect(deliveryState({ status: 'FAILED', error: 'x' })).toBe('failed'));
  it('a spam complaint is flagged', () => expect(deliveryState({ status: 'SENT', spamComplaint: true })).toBe('complaint'));
  it('queued messages show as sending', () => expect(deliveryState({ status: 'PENDING' })).toBe('pending'));
});
