import { describe, it, expect } from 'vitest';
import { pickSiteLinks } from '../server/lib/siteLinks';

const html = `<a href="/about">a</a><a href="/blog/x">b</a><a href="https://other.com/services">c</a>
<a href="/logo.png">d</a><a href="/services/">e</a><a href="/login">f</a><a href="mailto:a@b.c">g</a><a href="/about#team">h</a>`;

describe('pickSiteLinks', () => {
  it('keeps same-site content pages, ranked by usefulness, without duplicates', () => {
    expect(pickSiteLinks(html, 'https://acme.com/', 5)).toEqual(['https://acme.com/about', 'https://acme.com/services', 'https://acme.com/blog/x']);
  });
  it('respects the limit', () => {
    expect(pickSiteLinks(html, 'https://acme.com/', 1)).toHaveLength(1);
  });
});
