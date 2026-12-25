import { describe, it, expect } from 'vitest';
import { integrationCodeHash, signIntegrationPlan, verifyIntegrationPlan } from '../server/lib/integrationPlanToken';

const basePayload = {
  userId: 'u_1',
  repoFullName: 'acme/site',
  baseBranch: 'main',
  preset: 'newsletter_modal' as const,
  files: [
    {
      path: 'app/layout.tsx',
      operation: 'update' as const,
      baseSha: 'layoutsha',
      codeHash: integrationCodeHash('export default function Layout() { return null; }'),
    },
  ],
};

describe('integration plan token', () => {
  it('binds user, repository, branch, preset, files, base SHA, and code hash', () => {
    const token = signIntegrationPlan(basePayload);
    const verified = verifyIntegrationPlan(token, {
      userId: 'u_1',
      repoFullName: 'acme/site',
      baseBranch: 'main',
      preset: 'newsletter_modal',
      files: [
        {
          path: 'app/layout.tsx',
          operation: 'update',
          baseSha: 'layoutsha',
          code: 'export default function Layout() { return null; }',
        },
      ],
    });
    expect(verified.files).toHaveLength(1);
    expect(verified.files[0].baseSha).toBe('layoutsha');
  });

  it('rejects tampered tokens, changed files, mismatched plans, and expired plans', () => {
    const token = signIntegrationPlan(basePayload);
    const validExpected = {
      userId: 'u_1',
      repoFullName: 'acme/site',
      baseBranch: 'main',
      preset: 'newsletter_modal' as const,
      files: [{ path: 'app/layout.tsx', operation: 'update' as const, baseSha: 'layoutsha', code: 'export default function Layout() { return null; }' }],
    };

    expect(() => verifyIntegrationPlan(`${token}x`, validExpected)).toThrow(/invalid/);
    expect(() =>
      verifyIntegrationPlan(token, { ...validExpected, preset: 'blog_with_newsletter' })
    ).toThrow(/does not match/);
    expect(() =>
      verifyIntegrationPlan(token, {
        ...validExpected,
        files: [{ ...validExpected.files[0], code: 'export default function Layout() { return 1; }' }],
      })
    ).toThrow(/differ from the reviewed integration plan/);
    expect(() =>
      verifyIntegrationPlan(token, {
        ...validExpected,
        files: [{ ...validExpected.files[0], baseSha: 'changedsha' }],
      })
    ).toThrow(/differ from the reviewed integration plan/);

    const expired = signIntegrationPlan(basePayload, Date.now() - 60 * 60 * 1000, 1000);
    expect(() => verifyIntegrationPlan(expired, validExpected, Date.now())).toThrow(/expired/);
  });
});
