import { describe, it, expect } from 'vitest';
import { markdownToBlocks, renderBlocksToHtml } from '../server/lib/articleBlocks';

describe('article block model', () => {
  it('parses headings, lists, tables, quotes, code, images and paragraphs into typed blocks', () => {
    const md = [
      '# Title',
      '',
      'Opening paragraph with **bold** text.',
      '',
      '- one',
      '- two',
      '',
      '1. first',
      '2. second',
      '',
      '| Record | Purpose |',
      '| --- | --- |',
      '| SPF | Sender list |',
      '| DKIM | Signature |',
      '',
      '> A quoted line',
      '',
      '```',
      'const x = 1;',
      '```',
      '',
      '![Cover](https://cdn.example.com/cover.png)',
    ].join('\n');

    const blocks = markdownToBlocks(md);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'table',
      'quote',
      'code',
      'image',
    ]);
    expect(blocks[0]).toEqual({ type: 'heading', level: 2, text: 'Title' });
    expect(blocks[2]).toEqual({ type: 'list', ordered: false, items: ['one', 'two'] });
    expect(blocks[3]).toEqual({ type: 'list', ordered: true, items: ['first', 'second'] });
    expect(blocks[4]).toEqual({
      type: 'table',
      headers: ['Record', 'Purpose'],
      rows: [
        ['SPF', 'Sender list'],
        ['DKIM', 'Signature'],
      ],
    });
    expect(blocks[5]).toEqual({ type: 'quote', text: 'A quoted line' });
    expect(blocks[6]).toEqual({ type: 'code', text: 'const x = 1;' });
    expect(blocks[7]).toEqual({ type: 'image', url: 'https://cdn.example.com/cover.png', alt: 'Cover' });
  });

  it('collapses an FAQ heading and its question/answer pairs into a faq block', () => {
    const blocks = markdownToBlocks([
      '## Frequently asked questions',
      '',
      '### How long does it take?',
      '',
      'About twenty minutes.',
      '',
      '### Do I need a tool?',
      '',
      'No, your DNS panel is enough.',
    ].join('\n'));
    expect(blocks).toEqual([
      {
        type: 'faq',
        items: [
          { question: 'How long does it take?', answer: 'About twenty minutes.' },
          { question: 'Do I need a tool?', answer: 'No, your DNS panel is enough.' },
        ],
      },
    ]);
  });

  it('escapes HTML and drops unsafe image URLs when rendering', () => {
    const html = renderBlocksToHtml([
      { type: 'paragraph', text: '<script>alert(1)</script> and [safe](https://example.com) and [bad](javascript:alert(1))' },
      { type: 'image', url: 'javascript:alert(1)', alt: 'x' },
      { type: 'image', url: '/assets/ok.png', alt: 'ok' },
      { type: 'code', text: '<b>not html</b>' },
    ]);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('<a href="https://example.com" rel="noopener noreferrer">safe</a>');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<img src="/assets/ok.png" alt="ok" loading="lazy" />');
    expect(html).toContain('<pre><code>&lt;b&gt;not html&lt;/b&gt;</code></pre>');
  });
});
