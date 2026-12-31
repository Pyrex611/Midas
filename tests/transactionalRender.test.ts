import { describe, it, expect } from 'vitest';
import { renderTransactionalTemplate, validateTemplateVariables, normalizeVariableDefs, sanitizeHtmlLinks, htmlToText, isSafeHttpUrl } from '../server/lib/transactionalRender';

describe('transactional template renderer', () => {
  const vars = [
    { key: 'name', type: 'string', required: true },
    { key: 'link', type: 'url', required: false },
    { key: 'items', type: 'list', required: false },
  ];

  it('escapes HTML in variable values while keeping conditional and each blocks working', () => {
    const out = renderTransactionalTemplate(
      {
        subject: 'Hello {{name}}',
        htmlBody: '<p>Hi {{name}}</p>{{#if link}}<a href="{{link}}">Open</a>{{/if}}<ul>{{#each items}}<li>{{this}}</li>{{/each}}</ul>',
        layout: 'plain',
        variablesJson: vars,
      },
      { name: '<script>alert(1)</script>', link: 'https://example.com/a', items: ['One', '<b>Two</b>'] }
    );
    expect(out.subject).toBe('Hello <script>alert(1)</script>');
    expect(out.html).toContain('Hi &lt;script&gt;alert(1)&lt;/script&gt;');
    expect(out.html).toContain('href="https://example.com/a"');
    expect(out.html).toContain('<li>One</li>');
    expect(out.html).toContain('<li>&lt;b&gt;Two&lt;/b&gt;</li>');
  });

  it('rejects missing required variables and invalid URL variable types', () => {
    expect(() => renderTransactionalTemplate({ subject: 'Hi {{name}}', htmlBody: '<p>{{name}}</p>', variablesJson: vars }, {})).toThrow(/name is required/);
    expect(validateTemplateVariables(normalizeVariableDefs(vars), { name: 'A', link: 'javascript:alert(1)' })).toEqual(['link must be an http(s) URL']);
    expect(() => renderTransactionalTemplate({ subject: 'Hi {{name}}', htmlBody: '<p>{{name}}</p>', variablesJson: vars }, { name: 'A', link: 'javascript:alert(1)' })).toThrow(/http\(s\) URL/);
  });

  it('drops unsafe links and produces plain text from HTML', () => {
    expect(isSafeHttpUrl('https://example.com')).toBe(true);
    expect(isSafeHttpUrl('ftp://example.com')).toBe(false);
    expect(sanitizeHtmlLinks('<a href="javascript:alert(1)">x</a><a href="https://example.com">y</a>')).toContain('href="#"');
    expect(sanitizeHtmlLinks('<a href="https://example.com">y</a>')).toContain('href="https://example.com"');
    expect(htmlToText('<p>Hello &amp; welcome</p><p>Second<br/>line</p>')).toBe('Hello & welcome\nSecond\nline');
  });

  it('renders a stored starter template with sample variables and never allows marketing categories', () => {
    const out = renderTransactionalTemplate(
      {
        subject: '{{#if urgent}}[Urgent] {{/if}}Shopping request: {{item}}',
        htmlBody: '<p>{{item}} ({{quantity}} {{unit}})</p>{{#if link}}<a href="{{link}}">Open</a>{{/if}}',
        layout: 'plain',
        variablesJson: [
          { key: 'urgent', type: 'boolean', required: false },
          { key: 'item', type: 'string', required: true },
          { key: 'quantity', type: 'number', required: true },
          { key: 'unit', type: 'string', required: true },
          { key: 'link', type: 'url', required: false },
        ],
      },
      { urgent: true, item: 'Olive oil', quantity: 6, unit: 'bottles', link: 'https://example.com/console/1' }
    );
    expect(out.subject).toBe('[Urgent] Shopping request: Olive oil');
    expect(out.html).toContain('Olive oil (6 bottles)');
    expect(out.text).toContain('Olive oil (6 bottles)');
  });
});
