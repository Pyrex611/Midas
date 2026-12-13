import { describe, it, expect } from 'vitest';
import { parseModelJson } from '../server/lib/safeJson';

describe('parseModelJson', () => {
  it('handles fences, prose and trailing commas', () => {
    expect(parseModelJson('Sure!\n```json\n{"a":1,"b":[1,2,],}\n```\nDone')).toEqual({ a: 1, b: [1, 2] });
  });
  it('ignores braces inside strings', () => {
    expect(parseModelJson('{"code":"function(){ return {} }"}')).toEqual({ code: 'function(){ return {} }' });
  });
  it('returns null for unreadable output', () => {
    expect(parseModelJson('{ not json')).toBeNull();
    expect(parseModelJson('no json here')).toBeNull();
  });
});
