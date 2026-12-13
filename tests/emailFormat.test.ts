import { describe, it, expect } from 'vitest';
import { normalizeEmailBody as n } from '../server/lib/emailFormat';

describe('normalizeEmailBody', () => {
  it('splits an inline greeting from the message', () => {
    expect(n('Hey Pyrexx, we help CX firms ship faster.')).toBe('Hey Pyrexx,\n\nwe help CX firms ship faster.');
  });
  it('separates the sign-off variable', () => {
    expect(n('Hi {{firstName|there}},\n\nOpen to a chat?\n{{senderName}}')).toBe('Hi {{firstName|there}},\n\nOpen to a chat?\n\n{{senderName}}');
  });
  it('leaves well-formatted mail alone', () => {
    const ok = 'Hi Sam,\n\nShort note.\n\nBest,\nAda';
    expect(n(ok)).toBe(ok);
  });
});
