import { describe, it, expect } from 'vitest';
import { assertSafeIntegrationFiles as check } from '../server/lib/prPathPolicy';

const repo = ['package.json', 'app/layout.tsx', 'app/blog/page.tsx', 'components/MidasNewsletter.tsx'];
const file = (path: string, code = 'export {}', operation?: 'create' | 'update') => [{ path, code, operation }];

describe('GitHub PR write policy', () => {
  it('allows new MIDAS integration files', () => {
    expect(() => check(file('app/api/midas/subscribe/route.ts'), repo)).not.toThrow();
  });
  it.each(['package.json', 'app/layout.tsx', 'app/blog/page.tsx', 'APP/Blog/page.tsx', '.github/workflows/midas.ts', '../midas.ts', 'midas.config.js', '.env.midas'])('blocks %s', (p) => {
    expect(() => check(file(p), repo)).toThrow();
  });
  it('blocks reading other secrets', () => {
    expect(() => check(file('lib/midas.ts', 'process.env.DATABASE_URL'), repo)).toThrow();
  });

  it('allows full-file updates that preserve pre-existing placeholder secrets or env reads, but blocks new ones', () => {
    const baseline = "export const docs = 'midas_live_YOUR_KEY';\nconst k = process.env.NEXT_PUBLIC_MIDAS_URL;";
    expect(() =>
      check([{ path: 'lib/content/town-crier.ts', code: `${baseline}\nexport const x = 1;`, operation: 'update', baselineCode: baseline }], ['lib/content/town-crier.ts'], {
        updatablePaths: ['lib/content/town-crier.ts'],
        preset: 'blog',
      })
    ).not.toThrow();
    expect(() =>
      check([{ path: 'lib/content/town-crier.ts', code: `${baseline}\nconst bad = 'midas_live_a1b2c3d4e5f6';`, operation: 'update', baselineCode: baseline }], ['lib/content/town-crier.ts'], {
        updatablePaths: ['lib/content/town-crier.ts'],
        preset: 'blog',
      })
    ).toThrow(/secret key/);
    expect(() =>
      check([{ path: 'lib/content/town-crier.ts', code: `${baseline}\nconst bad = process.env.DATABASE_URL;`, operation: 'update', baselineCode: baseline }], ['lib/content/town-crier.ts'], {
        updatablePaths: ['lib/content/town-crier.ts'],
        preset: 'blog',
      })
    ).toThrow(/non-MIDAS/);
  });

  it('allows explicit updates only for authorized existing source files', () => {
    expect(() =>
      check(file('app/layout.tsx', 'export default function Layout() { return null; }', 'update'), repo, {
        updatablePaths: ['app/layout.tsx'],
      })
    ).not.toThrow();

    expect(() =>
      check(file('app/layout.tsx', 'export default function Layout() { return null; }', 'update'), repo)
    ).toThrow(/not authorized for update/);

    expect(() =>
      check(file('components/MidasNewsletter.tsx', 'export {}', 'update'), repo, {
        updatablePaths: ['components/MidasNewsletter.tsx'],
      })
    ).not.toThrow();

    expect(() =>
      check(file('app/layout.tsx', 'export {}', 'update'), repo, {
        updatablePaths: ['app/layout.tsx'],
        preset: 'newsletter_modal',
      })
    ).not.toThrow();
  });

  it('never allows updating configs, lockfiles, dotfiles, or missing files', () => {
    expect(() =>
      check(file('package.json', '{}', 'update'), repo, { updatablePaths: ['package.json'] })
    ).toThrow(/outside the MIDAS integration scope/);
    expect(() =>
      check(file('.github/workflows/ci.yml', 'x', 'update'), repo, { updatablePaths: ['.github/workflows/ci.yml'] })
    ).toThrow();
    expect(() =>
      check(file('app/missing.tsx', 'export {}', 'update'), repo, { updatablePaths: ['app/missing.tsx'] })
    ).toThrow(/does not exist/);
  });

  it('restricts newsletter preset to non-blog files while paid presets can add blog files', () => {
    expect(() =>
      check(file('app/blog/page.tsx'), ['package.json'], { preset: 'newsletter_modal' })
    ).toThrow(/blog files require the Chief or Syndicate plan/);
    expect(() =>
      check(file('components/NewsletterSignup.tsx'), ['package.json'], { preset: 'newsletter_modal' })
    ).not.toThrow();
    expect(() =>
      check(file('app/blog/page.tsx'), ['package.json'], { preset: 'blog_with_newsletter' })
    ).not.toThrow();
    expect(() =>
      check(file('app/blog/page.tsx'), ['package.json'], { preset: 'blog' })
    ).not.toThrow();
  });
});
