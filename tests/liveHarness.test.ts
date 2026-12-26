import { describe, it, expect } from 'vitest';
// @ts-ignore plain ESM helper script
import { validateBaseUrl } from '../scripts/live-platform-check.mjs';

describe('live platform harness safety', () => {
  it('accepts HTTPS production hosts and returns their origin', () => {
    expect(validateBaseUrl('https://midas.pyrexxai.com')).toBe('https://midas.pyrexxai.com');
    expect(validateBaseUrl('https://staging.example.com/prefix')).toBe('https://staging.example.com');
  });

  it.each([
    'http://midas.pyrexxai.com',
    'http://localhost:3000',
    'https://localhost:3000',
    'https://127.0.0.1:3000',
    'https://0.0.0.0',
    'https://[::1]:3000',
    'https://midas.local',
    'not a url',
  ])('refuses local, plain-HTTP or malformed targets: %s', (raw) => {
    expect(() => validateBaseUrl(raw)).toThrow();
  });
});
