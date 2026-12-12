import { describe, it, expect } from 'vitest';
import { findUnverifiedClaims, overlapScore } from '../server/lib/articleChecks';

describe('article claim checks', () => {
  const source = 'Our clients cut onboarding time by 40% in 2025.';
  it('accepts numbers that appear in the source material', () => {
    expect(findUnverifiedClaims('Clients cut onboarding time by 40% in 2025.', source)).toEqual([]);
  });
  it('flags invented statistics and vague authorities', () => {
    const out = findUnverifiedClaims('Studies show 83% of buyers agree. We help teams. Revenue grew 3x last year.', source);
    expect(out.length).toBe(2);
    expect(out[0]).toContain('83%');
  });
  it('ignores sentences without claims', () => {
    expect(findUnverifiedClaims('We write clear, useful software for small teams.', '')).toEqual([]);
  });
  it('scores topical overlap for internal link suggestions', () => {
    expect(overlapScore('cold email deliverability guide', 'Deliverability checklist for cold outreach')).toBeGreaterThan(overlapScore('cold email deliverability guide', 'Our summer office party'));
  });
});
