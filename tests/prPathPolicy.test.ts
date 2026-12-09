import { describe, it, expect } from 'vitest';
import { assertSafeIntegrationFiles as check } from '../server/lib/prPathPolicy';

const repo = ['package.json', 'app/layout.tsx', 'app/blog/page.tsx'];
const file = (path: string, code = 'export {}') => [{ path, code }];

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
});
