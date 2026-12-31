export type ArticleBlock =
  | { type: 'heading'; level: 2 | 3 | 4; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'quote'; text: string }
  | { type: 'code'; text: string }
  | { type: 'image'; url: string; alt: string }
  | { type: 'faq'; items: Array<{ question: string; answer: string }> };

const SAFE_URL = /^(https?:\/\/|\/)/i;

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInline(text: string): string {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
    const decoded = String(url).replace(/&amp;/g, '&');
    return SAFE_URL.test(decoded) ? `<a href="${url}" rel="noopener noreferrer">${label}</a>` : label;
  });
  return html;
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
}

/** Parses the markdown subset produced by articleService/Content Studio into typed blocks. */
export function markdownToBlocks(markdown: string): ArticleBlock[] {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: ArticleBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^\s*```/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push({ type: 'code', text: code.join('\n') });
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (heading) {
      // Same mapping as the HTML renderer: "#" renders as h2, "##" as h3, deeper headings clamp at h4.
      const level = Math.min(4, Math.max(2, heading[1].length + 1)) as 2 | 3 | 4;
      blocks.push({ type: 'heading', level, text: heading[2].trim() });
      index += 1;
      continue;
    }

    const image = line.match(/^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/);
    if (image) {
      const url = image[2].trim();
      if (SAFE_URL.test(url)) blocks.push({ type: 'image', url, alt: image[1].trim() });
      index += 1;
      continue;
    }

    if (line.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const headers = splitRow(line);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && lines[index].trim() && lines[index].includes('|')) {
        rows.push(splitRow(lines[index]));
        index += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (index < lines.length) {
        const item = lines[index].match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
        if (!item) break;
        items.push(item[1].trim());
        index += 1;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    if (/^\s*>\s?/.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && /^\s*>\s?/.test(lines[index])) {
        quoted.push(lines[index].replace(/^\s*>\s?/, '').trim());
        index += 1;
      }
      blocks.push({ type: 'quote', text: quoted.join(' ') });
      continue;
    }

    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^(#{1,6})\s+/.test(lines[index]) &&
      !/^\s*```/.test(lines[index]) &&
      !/^\s*(?:[-*+]|\d+[.)])\s+/.test(lines[index]) &&
      !/^\s*>\s?/.test(lines[index]) &&
      !(lines[index].includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) &&
      !/^\s*!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.test(lines[index])
    ) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    if (paragraph.length) blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
  }

  // Collapse FAQ heading + question/answer pairs into a structured faq block.
  const collapsed: ArticleBlock[] = [];
  for (let i = 0; i < blocks.length; i += 1) {
    const block = blocks[i];
    if (block.type === 'heading' && /frequently asked questions|^faq$/i.test(block.text)) {
      const items: Array<{ question: string; answer: string }> = [];
      let cursor = i + 1;
      while (cursor + 1 < blocks.length) {
        const question = blocks[cursor];
        const answer = blocks[cursor + 1];
        if (question.type !== 'heading' || answer.type !== 'paragraph') break;
        items.push({ question: question.text, answer: answer.text });
        cursor += 2;
      }
      if (items.length > 0) {
        collapsed.push({ type: 'faq', items });
        i = cursor - 1;
        continue;
      }
    }
    collapsed.push(block);
  }
  return collapsed;
}

/** Renders typed blocks to safe HTML: every text value is escaped and unsafe URLs are dropped. */
export function renderBlocksToHtml(blocks: ArticleBlock[]): string {
  return blocks
    .map((block) => {
      switch (block.type) {
        case 'heading':
          return `<h${block.level}>${renderInline(block.text)}</h${block.level}>`;
        case 'paragraph':
          return `<p>${renderInline(block.text)}</p>`;
        case 'list': {
          const tag = block.ordered ? 'ol' : 'ul';
          return `<${tag}>${block.items.map((item) => `<li>${renderInline(item)}</li>`).join('')}</${tag}>`;
        }
        case 'table': {
          const head = block.headers.map((cell) => `<th>${renderInline(cell)}</th>`).join('');
          const body = block.rows
            .map((row) => `<tr>${row.map((cell) => `<td>${renderInline(cell)}</td>`).join('')}</tr>`)
            .join('');
          return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
        }
        case 'quote':
          return `<blockquote><p>${renderInline(block.text)}</p></blockquote>`;
        case 'code':
          return `<pre><code>${escapeHtml(block.text)}</code></pre>`;
        case 'image':
          return SAFE_URL.test(block.url)
            ? `<img src="${escapeHtml(block.url)}" alt="${escapeHtml(block.alt)}" loading="lazy" />`
            : '';
        case 'faq':
          return `<section class="faq">${block.items
            .map((item) => `<h3>${renderInline(item.question)}</h3><p>${renderInline(item.answer)}</p>`)
            .join('')}</section>`;
        default:
          return '';
      }
    })
    .join('\n');
}
