// Extracts and parses the first JSON object from model output. Tolerates fences, <think> blocks,
// prose around the object, smart quotes and trailing commas. Returns null instead of throwing.
export function parseModelJson<T = any>(raw: string): T | null {
  const text = String(raw || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '')
    .replace(/[\u201C\u201D]/g, '"')
    .trim();
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      const slice = text.slice(start, i + 1);
      for (const candidate of [slice, slice.replace(/,\s*([}\]])/g, '$1')]) {
        try { return JSON.parse(candidate) as T; } catch { /* try next repair */ }
      }
      return null;
    }
  }
  return null;
}
