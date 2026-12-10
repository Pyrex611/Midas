import { describe, it, expect, vi } from 'vitest';
import { normalizeEmailBody } from '../server/lib/emailFormat';
import { aiService } from '../server/services/ai.service';

const good = { subject: 'Quick question', body: 'Hi there, I help boutique CX firms ship software on contract. Open to a short chat this week?' };

describe('generateDraftResilient', () => {
  it('retries an empty draft with the same model', async () => {
    const spy = vi.spyOn(aiService, 'generateDraft')
      .mockResolvedValueOnce({ subject: '', body: '' } as any)
      .mockResolvedValueOnce(good);
    const out = await aiService.generateDraftResilient({ userId: 'u' } as any);
    expect(out.draft).toEqual({ subject: good.subject, body: normalizeEmailBody(good.body) });
    expect(out.draft?.body).toContain('Hi there,\n\nI help');
    expect(out.attempts).toEqual(['primary:empty', 'retry:ok']);
    spy.mockRestore();
  });
  it('reports failure only after every attempt fails', async () => {
    const spy = vi.spyOn(aiService, 'generateDraft').mockRejectedValue(new Error('timeout'));
    const out = await aiService.generateDraftResilient({ userId: 'u' } as any);
    expect(out.draft).toBeNull();
    expect(out.attempts.length).toBeGreaterThanOrEqual(2);
    spy.mockRestore();
  });
});
