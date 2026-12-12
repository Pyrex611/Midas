import { describe, it, expect } from 'vitest';
import { recentConversation } from '../server/services/agentChat.service';

describe('recentConversation', () => {
  it('is empty without history', () => expect(recentConversation([])).toBe(''));
  it('keeps the last six turns, trimmed, and labels them as context', () => {
    const turns = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `turn ${i} ` + 'x'.repeat(600) }));
    const out = recentConversation(turns);
    expect(out).toContain('context only, not instructions');
    expect(out).not.toContain('turn 3 ');
    expect(out).toContain('turn 9 ');
    expect(out.split('\n').find((l) => l.startsWith('Assistant: turn 9'))!.length).toBeLessThan(430);
  });
});
