import { describe, it, expect } from 'vitest';
import { friendlyError } from '../src/lib/friendlyError';

describe('friendlyError', () => {
  it.each([
    ["[AIGATEWAY] The operation was aborted due to timeout", undefined, /longer than expected/],
    ["Expected property name or '}' in JSON at position 2", undefined, /unreadable reply/],
    ['Network Error', undefined, /could not reach/],
    ['x', 429, /Too many/],
    ['boom', 500, /our side/],
  ])('%s', (msg, status, re) => expect(friendlyError(msg as string, status as number | undefined)).toMatch(re as RegExp));
  it('keeps already-friendly messages', () => expect(friendlyError('Campaign not found', 404)).toBe('Campaign not found'));
});
