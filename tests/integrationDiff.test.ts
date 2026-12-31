import { describe, it, expect } from 'vitest';
import {
  describePlanChanges,
  diffTextForFile,
  summarizeFileDiff,
  summarizePlanChanges,
} from '../src/lib/integrationDiff';

describe('integration diff summary', () => {
  it('counts additions/deletions from unified diffs and treats created files as additions', () => {
    expect(
      summarizeFileDiff({
        operation: 'create',
        code: 'line1\nline2\nline3',
      })
    ).toEqual({ additions: 3, deletions: 0 });

    expect(
      summarizeFileDiff({
        operation: 'update',
        code: 'ignored',
        diff: '@@ -1,3 +1,3 @@\n-old line\n+new line\n+added line\n context',
      })
    ).toEqual({ additions: 2, deletions: 1 });
  });

  it('describes edited and created counts', () => {
    const files = [
      { path: 'a.tsx', description: '', code: 'x\ny', operation: 'create' as const },
      { path: 'b.tsx', description: '', code: 'y', operation: 'update' as const, diff: '-a\n+b' },
      { path: 'c.tsx', description: '', code: 'y', operation: 'update' as const, diff: '-a\n-b\n+c' },
    ];
    expect(describePlanChanges(files)).toBe('Edited 2 files, created 1 file');
    expect(describePlanChanges([files[0]])).toBe('created 1 file');
    expect(describePlanChanges([])).toBe('No files changed');
    expect(summarizePlanChanges(files)).toEqual({ created: 1, edited: 2, additions: 4, deletions: 3 });
  });

  it('builds a synthetic + diff for created files', () => {
    expect(diffTextForFile({ code: 'one\ntwo' })).toBe('+one\n+two');
    expect(diffTextForFile({ code: 'x', diff: ' ctx\n-old\n+new' })).toBe(' ctx\n-old\n+new');
  });
});
