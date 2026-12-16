import { describe, it, expect } from 'vitest';
import { checkOneToOneAllowed } from '../server/lib/oneToOne';
import { saveDraft, loadDraft, clearDraft, hasContent } from '../src/lib/draftStore';

const fakeStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe('one-to-one rules', () => {
  it('requires the confirmation tick', () => {
    expect(checkOneToOneAllowed({ confirmed: false, espProvider: 'mailgun' }).ok).toBe(false);
    expect(checkOneToOneAllowed({ confirmed: undefined, espProvider: 'smtp' }).ok).toBe(false);
  });
  it('blocks Resend even when ticked, with an explanation', () => {
    const r = checkOneToOneAllowed({ confirmed: true, espProvider: 'resend' });
    expect(r.ok).toBe(false);
    expect((r as any).error).toMatch(/SMTP or Mailgun/);
  });
  it('allows other providers when ticked', () => {
    expect(checkOneToOneAllowed({ confirmed: true, espProvider: 'mailgun' }).ok).toBe(true);
    expect(checkOneToOneAllowed({ confirmed: true, espProvider: 'smtp' }).ok).toBe(true);
  });
});

describe('draft store', () => {
  it('saves, restores and clears a half-written message', () => {
    const s = fakeStore();
    saveDraft('k', { subject: 'Hello', body: 'Half a sentence' }, s);
    expect(loadDraft<{ subject: string }>('k', s)?.subject).toBe('Hello');
    clearDraft('k', s);
    expect(loadDraft('k', s)).toBeNull();
  });
  it('survives corrupt or missing storage', () => {
    const s = fakeStore(); s.setItem('k', '{not json');
    expect(loadDraft('k', s)).toBeNull();
    expect(() => saveDraft('k', { a: 1 }, null)).not.toThrow();
  });
  it('only keeps drafts that have content', () => {
    expect(hasContent(['', '  ', undefined])).toBe(false);
    expect(hasContent(['', 'hi'])).toBe(true);
  });
});
