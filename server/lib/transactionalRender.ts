import { emailTemplateService, BrandEnvelopeOptions } from '../services/emailTemplate.service';

export type TemplateVariableType = 'string' | 'number' | 'boolean' | 'url' | 'list';

export interface TemplateVariableDef {
  key: string;
  type?: TemplateVariableType;
  required?: boolean;
  sample?: unknown;
  description?: string;
}

export interface TemplateSource {
  subject: string;
  htmlBody: string;
  textBody?: string | null;
  layout?: string | null;
  variablesJson?: unknown;
}

export interface RenderBrand {
  brandName?: string | null;
  brandInitials?: string | null;
  brandColorHex?: string | null;
  logoUrl?: string | null;
  brandingEnabled?: boolean;
}

export interface RenderedTemplate {
  subject: string;
  html: string;
  text: string;
  warnings: string[];
}

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
const UNSAFE_HTML_LINK_RE = /^(javascript|data|vbscript|file):/i;

export function isValidEmail(value: string): boolean {
  const clean = String(value || '').trim();
  if (!clean || clean.length > 254) return false;
  return EMAIL_RE.test(clean);
}

export function normalizeEmail(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

export function isSafeHttpUrl(raw: unknown): boolean {
  const value = String(raw ?? '').trim();
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeVariableDefs(raw: unknown): TemplateVariableDef[] {
  if (!Array.isArray(raw)) return [];
  const defs: TemplateVariableDef[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const key = String((item as any).key || '').trim();
    if (!key || !/^[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(key)) continue;
    const typeRaw = String((item as any).type || 'string').toLowerCase();
    const type: TemplateVariableType = (['string', 'number', 'boolean', 'url', 'list'] as const).includes(typeRaw as any)
      ? (typeRaw as TemplateVariableType)
      : 'string';
    defs.push({
      key,
      type,
      required: Boolean((item as any).required),
      sample: (item as any).sample,
      description: typeof (item as any).description === 'string' ? (item as any).description : undefined,
    });
  }
  return defs;
}

export function validateTemplateVariables(defs: TemplateVariableDef[], variables: Record<string, any>): string[] {
  const errors: string[] = [];
  for (const def of defs) {
    const value = variables[def.key];
    const missing = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
    if (missing) {
      if (def.required) errors.push(`${def.key} is required`);
      continue;
    }
    if (def.type === 'url' && !isSafeHttpUrl(value)) {
      errors.push(`${def.key} must be an http(s) URL`);
    } else if (def.type === 'number' && !Number.isFinite(Number(value))) {
      errors.push(`${def.key} must be a number`);
    } else if (def.type === 'boolean' && typeof value !== 'boolean' && !['true', 'false'].includes(String(value))) {
      errors.push(`${def.key} must be a boolean`);
    } else if (def.type === 'list' && !Array.isArray(value)) {
      errors.push(`${def.key} must be a list`);
    }
  }
  return errors;
}

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeText(raw: string): string {
  return String(raw).replace(/[\r\n]+/g, ' ').trim();
}

function stringifyValue(value: unknown, type?: TemplateVariableType): string {
  if (value === undefined || value === null) return '';
  if (type === 'url') return isSafeHttpUrl(value) ? String(value).trim() : '';
  if (Array.isArray(value)) return value.map((v) => stringifyValue(v)).join(', ');
  if (typeof value === 'object') {
    if (isSafeHttpUrl((value as any).url)) return String((value as any).url).trim();
    return '';
  }
  const str = String(value);
  if (UNSAFE_HTML_LINK_RE.test(str.trim())) return '';
  return str;
}

function lookup(scopeChain: Array<Record<string, any>>, rawKey: string, root: Record<string, any>): unknown {
  let key = rawKey;
  let chain = scopeChain;
  const parentMatch = /^((?:\.\.\/)+)/.exec(key);
  if (parentMatch) {
    const levels = parentMatch[1].split('../').length - 1;
    key = key.slice(parentMatch[0].length);
    chain = levels >= chain.length ? [root] : chain.slice(0, chain.length - levels);
  }
  if (key === 'this' || key === '.') {
    for (let i = chain.length - 1; i >= 0; i--) {
      if (chain[i] && chain[i].this !== undefined) return chain[i].this;
    }
    return root.this;
  }
  const parts = key.split('.');
  const read = (base: Record<string, any>): unknown => {
    let current: any = base;
    for (const part of parts) {
      if (current === null || current === undefined || typeof current !== 'object') return undefined;
      current = current[part];
    }
    return current;
  };
  for (let i = chain.length - 1; i >= 0; i--) {
    const hit = read(chain[i]);
    if (hit !== undefined) return hit;
  }
  return read(root);
}

type BlockToken =
  | { type: 'text'; value: string }
  | { type: 'var'; key: string }
  | { type: 'open'; kind: 'if' | 'each'; key: string }
  | { type: 'else' }
  | { type: 'close'; kind: 'if' | 'each' };

type BlockNode =
  | { type: 'text'; value: string }
  | { type: 'var'; key: string }
  | { type: 'if'; key: string; truthy: BlockNode[]; falsy: BlockNode[] }
  | { type: 'each'; key: string; body: BlockNode[] };

const TOKEN_RE = /\{\{\s*(?:([#\/])(if|each)(?:\s+((?:\.\.\/)*[\w.-]+))?|else|((?:\.\.\/)*[\w.-]+))\s*\}\}/g;

function tokenize(template: string): BlockToken[] {
  const tokens: BlockToken[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  TOKEN_RE.lastIndex = 0;
  while ((match = TOKEN_RE.exec(template))) {
    if (match.index > last) tokens.push({ type: 'text', value: template.slice(last, match.index) });
    last = match.index + match[0].length;
    if (match[1] && match[2]) {
      const kind = match[2] as 'if' | 'each';
      if (match[1] === '#' && match[3]) tokens.push({ type: 'open', kind, key: match[3] });
      else if (match[1] === '/') tokens.push({ type: 'close', kind });
    } else if (match[4]) {
      tokens.push({ type: 'var', key: match[4] });
    } else {
      tokens.push({ type: 'else' });
    }
  }
  if (last < template.length) tokens.push({ type: 'text', value: template.slice(last) });
  return tokens;
}

function parseNodes(tokens: BlockToken[], start: number, stopAt?: { kind?: 'if' | 'each'; allowElse?: boolean }): { nodes: BlockNode[]; index: number; stoppedBy?: 'else' | 'close' } {
  const nodes: BlockNode[] = [];
  let i = start;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token.type === 'text') {
      nodes.push({ type: 'text', value: token.value });
      i++;
    } else if (token.type === 'var') {
      nodes.push({ type: 'var', key: token.key });
      i++;
    } else if (token.type === 'else') {
      if (stopAt?.allowElse) return { nodes, index: i, stoppedBy: 'else' };
      i++;
    } else if (token.type === 'close') {
      if (stopAt?.kind === token.kind) return { nodes, index: i, stoppedBy: 'close' };
      i++;
    } else {
      const inner = parseNodes(tokens, i + 1, { kind: token.kind, allowElse: token.kind === 'if' });
      if (token.kind === 'if') {
        let falsy: BlockNode[] = [];
        let nextIndex = inner.index + 1;
        if (inner.stoppedBy === 'else') {
          const alt = parseNodes(tokens, inner.index + 1, { kind: 'if' });
          falsy = alt.nodes;
          nextIndex = alt.index + 1;
        }
        nodes.push({ type: 'if', key: token.key, truthy: inner.nodes, falsy });
        i = nextIndex;
      } else {
        nodes.push({ type: 'each', key: token.key, body: inner.nodes });
        i = inner.index + 1;
      }
    }
  }
  return { nodes, index: i, stoppedBy: stopAt?.kind ? 'close' : undefined };
}

function renderNodes(
  nodes: BlockNode[],
  scopeChain: Array<Record<string, any>>,
  root: Record<string, any>,
  mode: 'html' | 'text',
  warnings: string[],
  defsByKey: Map<string, TemplateVariableDef>
): string {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'text') {
      out += node.value;
    } else if (node.type === 'var') {
      const value = lookup(scopeChain, node.key, root);
      if (value === undefined || value === null || value === '') {
        warnings.push(`Variable "${node.key}" is not provided`);
        continue;
      }
      const type = defsByKey.get(node.key)?.type;
      const str = stringifyValue(value, type);
      if (type === 'url' && !str) {
        warnings.push(`Variable "${node.key}" is not a valid http(s) URL`);
        continue;
      }
      out += mode === 'html' ? escapeHtml(str) : str;
    } else if (node.type === 'if') {
      const value = lookup(scopeChain, node.key, root);
      const truthy = Array.isArray(value) ? value.length > 0 : Boolean(value);
      out += renderNodes(truthy ? node.truthy : node.falsy, scopeChain, root, mode, warnings, defsByKey);
    } else {
      const value = lookup(scopeChain, node.key, root);
      if (!Array.isArray(value)) {
        if (value !== undefined && value !== null && value !== '') warnings.push(`${node.key} is not a list; each-block skipped`);
        continue;
      }
      for (const item of value) {
        const child: Record<string, any> =
          item && typeof item === 'object' && !Array.isArray(item)
            ? { ...(item as Record<string, any>), this: item }
            : { this: item };
        out += renderNodes(node.body, [...scopeChain, child], root, mode, warnings, defsByKey);
      }
    }
  }
  return out;
}

function interpolate(
  template: string,
  variables: Record<string, any>,
  mode: 'html' | 'text',
  warnings: string[],
  defsByKey: Map<string, TemplateVariableDef>
): string {
  const { nodes } = parseNodes(tokenize(template), 0);
  return renderNodes(nodes, [variables], variables, mode, warnings, defsByKey);
}

export function sanitizeHtmlLinks(html: string): string {
  return html.replace(/(href\s*=\s*)(["'])(.*?)\2/gi, (_m, prefix: string, quote: string, rawUrl: string) => {
    const url = rawUrl.trim();
    if (!url || url.startsWith('#') || /^(https?:|mailto:|tel:)/i.test(url)) {
      return `${prefix}${quote}${url}${quote}`;
    }
    return `${prefix}${quote}#${quote}`;
  });
}

export function htmlToText(html: string): string {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|table)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function renderTransactionalTemplate(
  source: TemplateSource,
  variablesInput: Record<string, any> | undefined | null,
  brand: RenderBrand = {}
): RenderedTemplate {
  const variables: Record<string, any> = {};
  for (const [k, v] of Object.entries(variablesInput || {})) {
    variables[k] = v;
  }
  // Top-level keys that are plain objects also expose dotted paths like contact.name.
  const defs = normalizeVariableDefs(source.variablesJson);
  const defsByKey = new Map(defs.map((d) => [d.key, d]));
  const warnings: string[] = [];

  for (const def of defs) {
    const dotIdx = def.key.indexOf('.');
    if (dotIdx > 0 && variables[def.key] === undefined) {
      const head = def.key.slice(0, dotIdx);
      const tail = def.key.slice(dotIdx + 1);
      const parent = variables[head];
      if (parent && typeof parent === 'object' && !Array.isArray(parent)) {
        variables[def.key] = (parent as any)[tail];
      }
    }
  }
  const validationErrors = validateTemplateVariables(defs, variables);
  if (validationErrors.length > 0) {
    throw new Error(`Template variables invalid: ${validationErrors.join('; ')}`);
  }

  const subject = escapeText(interpolate(source.subject || '', variables, 'text', warnings, defsByKey)).slice(0, 500);
  if (!subject) throw new Error('Rendered subject is empty');

  const bodyHtmlRaw = interpolate(source.htmlBody || '', variables, 'html', warnings, defsByKey);
  const layout = String(source.layout || 'card');
  const wrapOptions: BrandEnvelopeOptions = {
    brandName: brand.brandName || undefined,
    brandInitials: brand.brandInitials || undefined,
    brandColorHex: brand.brandColorHex || undefined,
    logoUrl: brand.logoUrl || undefined,
    brandingEnabled: layout !== 'plain' && brand.brandingEnabled !== false,
    templateStyle: layout === 'inherit' ? 'card' : layout,
  };
  const html = sanitizeHtmlLinks(emailTemplateService.wrapInBrandTemplate(bodyHtmlRaw, wrapOptions));

  let text: string;
  if (source.textBody && source.textBody.trim()) {
    text = interpolate(source.textBody, variables, 'text', warnings, defsByKey).trim();
  } else {
    text = htmlToText(html);
  }

  return { subject, html, text, warnings: Array.from(new Set(warnings)) };
}
