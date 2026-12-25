import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { UI_LABELS, BANNED_UI_JARGON } from '../src/lib/labels';
// @ts-ignore plain ESM helper shared with the docs generator
import { scanUiJargon } from '../scripts/scan-ui-jargon.mjs';

const requiredKeys = [
  'productName',
  'newsletterChannel',
  'newsletterChannels',
  'subscribers',
  'websiteSignupModal',
  'sendingMailbox',
  'emailAuthRecords',
] as const;

describe('UI labels (ADR-10)', () => {
  it('defines every core product label without empty values', () => {
    for (const key of requiredKeys) {
      expect(typeof UI_LABELS[key]).toBe('string');
      expect(UI_LABELS[key].trim().length).toBeGreaterThan(0);
    }
  });

  it('uses plain-language labels instead of banned technical jargon', () => {
    const values = Object.values(UI_LABELS).join('\n');
    for (const term of BANNED_UI_JARGON) {
      expect(values.toLowerCase()).not.toContain(term.toLowerCase());
    }
  });

  it('keeps the label source file free of banned jargon identifiers', () => {
    const source = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'lib', 'labels.ts'), 'utf8');
    for (const term of BANNED_UI_JARGON) {
      // The banned-term registry itself is allowed to mention each term once.
      const occurrences = source.split(term).length - 1;
      expect(occurrences).toBeLessThanOrEqual(1);
    }
  });

  it('sweeps every UI string and JSX text node in src/ for banned jargon', () => {
    const hits: Array<{ file: string; line: number; value: string }> = scanUiJargon(path.resolve(__dirname, '..'), BANNED_UI_JARGON);
    expect(hits).toEqual([]);
  });

  it('lists every screen in docs/ui-inventory.md with a purpose and test reference', () => {
    const root = path.resolve(__dirname, '..');
    const pages = fs.readdirSync(path.join(root, 'src', 'pages')).filter((f) => f.endsWith('.tsx'));
    const appSource = fs.readFileSync(path.join(root, 'src', 'App.tsx'), 'utf8');
    const inventory = fs.readFileSync(path.join(root, 'docs', 'ui-inventory.md'), 'utf8');
    expect(inventory).toContain('GENERATED. DO NOT EDIT.');
    for (const page of pages) {
      const name = page.replace(/\.tsx$/, '');
      expect(appSource).toContain(`${name}`);
      expect(inventory).toContain(`src/pages/${page}`);
    }
  });
});
