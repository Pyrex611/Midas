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

function lookup(context: Record<string, any>, key: string, root: Record<string, any>): unknown {
  if (key === 'this' || key === '.') return context.this;
  if (key in context && key !== 'this') return context[key];
  return root[key];
}

function expandBlocks(
  template: string,
  root: Record<string, any>,
  mode: 'html' | 'text',
  warnings: string[]
): string {
  let out = template;
  const esc = (v: string) => (mode === 'html' ? escapeHtml(v) : v);

  // Innermost-first block expansion supports simple nesting of #if inside #each.
  for (let guard = 0; guard < 25; guard++) {
    const ifMatch = /\{\{#if\s+([\w.-]+)\s*\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/.exec(out);
    const eachMatch = /\{\{#each\s+([\w.-]+)\s*\}\}([\s\S]*?)\{\{\/each\}\}/.exec(out);
    let pick: 'if' | 'each' | null = null;
    if (ifMatch && eachMatch) pick = ifMatch.index <= eachMatch.index ? 'if' : 'each';
    else if (ifMatch) pick = 'if';
    else if (eachMatch) pick = 'each';
    if (!pick) break;

    if (pick === 'if' && ifMatch) {
      const value = lookup(root, ifMatch[1], root);
      const truthy = Array.isArray(value) ? value.length > 0 : Boolean(value);
      const replacement = truthy ? ifMatch[2] : ifMatch[3] || '';
      out = out.slice(0, ifMatch.index) + replacement + out.slice(ifMatch.index + ifMatch[0].length);
    } else if (pick === 'each' && eachMatch) {
      const value = lookup(root, eachMatch[1], root);
      const body = eachMatch[2];
      if (!Array.isArray(value)) {
        if (value !== undefined && value !== null) warnings.push(`${eachMatch[1]} is not a list; each-block skipped`);
        out = out.slice(0, eachMatch.index) + out.slice(eachMatch.index + eachMatch[0].length);
        continue;
      }
      const rendered = value
        .map((item) => {
          const child: Record<string, any> =
            item && typeof item === 'object' && !Array.isArray(item)
              ? { ...root, ...(item as Record<string, any>), this: item }
              : { ...root, this: item };
          return body.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_m, key) => {
            const resolved = lookup(child, key, root);
            return esc(stringifyValue(resolved));
          });
        })
        .join('');
      out = out.slice(0, eachMatch.index) + rendered + out.slice(eachMatch.index + eachMatch[0].length);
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
  const escapedBlocks = expandBlocks(template, variables, mode, warnings);
  return escapedBlocks.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_m, key: string) => {
    if (key.startsWith('#') || key.startsWith('/')) return '';
    const value = variables[key];
    if (value === undefined || value === null || value === '') {
      warnings.push(`Variable "${key}" is not provided`);
      return '';
    }
    const type = defsByKey.get(key)?.type;
    const str = stringifyValue(value, type);
    if (type === 'url' && !str) {
      warnings.push(`Variable "${key}" is not a valid http(s) URL`);
      return '';
    }
    return mode === 'html' ? escapeHtml(str) : str;
  });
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
