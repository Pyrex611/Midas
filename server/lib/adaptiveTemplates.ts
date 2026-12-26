export type AdaptiveFormat = 'MARKDOWN' | 'HTML';

export const MAX_ADAPTIVE_TEMPLATE_CHARS = 100_000;

export function normalizeAdaptiveFormat(value: unknown): AdaptiveFormat {
  return String(value ?? '').trim().toUpperCase() === 'HTML' ? 'HTML' : 'MARKDOWN';
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const BLOCKED_TEMPLATE_PATTERNS: Array<{ re: RegExp; message: string }> = [
  { re: /<\s*\/?\s*script\b/i, message: 'Script tags are not allowed in adaptive templates.' },
  { re: /<\s*\/?\s*(iframe|object|embed|applet|form|meta|link|base|svg|math|style)\b/i, message: 'This HTML tag is not allowed in adaptive templates.' },
  { re: /<[^>]*\son[a-z]+\s*=/i, message: 'Inline event handlers are not allowed in adaptive templates.' },
  { re: /\b(?:javascript|vbscript)\s*:/i, message: 'Script URLs are not allowed in adaptive templates.' },
  { re: /\bdata\s*:\s*text\/html/i, message: 'Embedded HTML data URLs are not allowed in adaptive templates.' },
  { re: /expression\s*\(/i, message: 'CSS expressions are not allowed in adaptive templates.' },
];

export function validateAdaptiveTemplate(raw: unknown, format: AdaptiveFormat): string {
  const template = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!template) throw new Error('Template content is required.');
  if (template.length > MAX_ADAPTIVE_TEMPLATE_CHARS) {
    throw new Error(`Template content must be ${MAX_ADAPTIVE_TEMPLATE_CHARS.toLocaleString()} characters or fewer.`);
  }
  for (const rule of BLOCKED_TEMPLATE_PATTERNS) {
    if (rule.re.test(template)) throw new Error(rule.message);
  }
  if (format === 'HTML' && /<\s*\/?\s*(html|head|body)\b/i.test(template)) {
    throw new Error('Enter the body HTML only; the reader page supplies the document shell.');
  }
  return template;
}

export function assertSafeRenderedHtml(html: string): void {
  for (const rule of BLOCKED_TEMPLATE_PATTERNS) {
    if (rule.re.test(html)) throw new Error('Unsafe content detected in rendered artifact.');
  }
  if (/(?:href|src|xlink:href|action|formaction|poster)\s*=\s*["']?\s*(?:javascript|vbscript|data\s*:\s*text\/html)/i.test(html)) {
    throw new Error('Unsafe URL detected in rendered artifact.');
  }
}

function renderInline(escaped: string): string {
  const codeSpans: string[] = [];
  let text = escaped.replace(/`([^`\n]+)`/g, (_m, code) => {
    codeSpans.push(code);
    return `\u0003${codeSpans.length - 1}\u0004`;
  });

  text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt, href) => {
    if (!/^https?:\/\//i.test(href)) return alt;
    return `<img src="${href}" alt="${alt}" loading="lazy" referrerpolicy="no-referrer">`;
  });
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => {
    if (!/^(https?:\/\/|mailto:)/i.test(href)) return label;
    return `<a href="${href}" rel="noopener noreferrer" target="_blank">${label}</a>`;
  });
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  text = text.replace(/(^|[^_\w])_([^_\n]+)_/g, '$1<em>$2</em>');
  text = text.replace(/\u0003(\d+)\u0004/g, (_m, idx) => `<code>${codeSpans[Number(idx)]}</code>`);
  return text;
}

/** Renders Markdown to a fixed, escaped HTML subset. Raw HTML in the template is shown as text. */
export function renderMarkdownToHtml(markdown: string): string {
  const escaped = escapeHtml(String(markdown ?? '').replace(/\r\n/g, '\n'));
  const lines = escaped.split('\n');
  const out: string[] = [];
  let paragraph: string[] = [];

  const flushParagraph = () => {
    if (!paragraph.length) return;
    out.push(`<p>${paragraph.map((line) => renderInline(line)).join('<br>')}</p>`);
    paragraph = [];
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      flushParagraph();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      out.push(`<pre><code>${codeLines.join('\n')}</code></pre>`);
      continue;
    }

    if (!line.trim()) {
      flushParagraph();
      i++;
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      flushParagraph();
      const level = Math.min(5, heading[1].length + 1);
      out.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
      i++;
      continue;
    }

    if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(line)) {
      flushParagraph();
      out.push('<hr>');
      i++;
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      const quotes: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quotes.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push(`<blockquote><p>${quotes.map((q) => renderInline(q)).join('<br>')}</p></blockquote>`);
      continue;
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      flushParagraph();
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
        i++;
      }
      out.push(`<ul>${items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ul>`);
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      flushParagraph();
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, ''));
        i++;
      }
      out.push(`<ol>${items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</ol>`);
      continue;
    }

    paragraph.push(line);
    i++;
  }
  flushParagraph();
  return out.join('\n');
}
