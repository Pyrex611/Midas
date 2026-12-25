import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { pathToFileURL } from 'url';

const DEFAULT_BANNED = ['CIMD', 'Shadow-DOM', 'Shadow DOM', 'Spintax', 'PKCE', 'DCR', 'Gong'];
const ALLOWED_TECHNICAL_LITERALS = new Set(['gongs', 'gong', 'gong.subscribed', '{{gongName}}']);
const EXCLUDED_FILES = new Set([
  'src/lib/labels.ts',
  'src/pages/DeveloperDocs.tsx',
  'src/services/api.ts',
]);
const TECHNICAL_PATTERN = /data-gong|\/town-crier\/gongs|\/gongs\/|town_crier/;

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function scanUiJargon(rootDir = process.cwd(), bannedTerms = DEFAULT_BANNED) {
  const terms = [...new Set(bannedTerms)];
  const pattern = new RegExp(`\\b(?:${terms.map((t) => escapeRegExp(t)).join('|')})\\b`, 'i');
  const hits = [];
  const inspect = (file) => {
    const rel = path.relative(rootDir, file).replace(/\\/g, '/');
    if (EXCLUDED_FILES.has(rel)) return;
    const text = fs.readFileSync(file, 'utf8');
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const check = (node, value) => {
      if (!value || !pattern.test(value)) return;
      if (ALLOWED_TECHNICAL_LITERALS.has(value) || TECHNICAL_PATTERN.test(value)) return;
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      hits.push({ file: rel, line: line + 1, value: value.slice(0, 160) });
    };
    const visit = (node) => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
        check(node, node.text);
      } else if (ts.isJsxText(node)) {
        const value = node.text.trim();
        if (value) check(node, value);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  };
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'generated' || entry.name === 'node_modules') continue;
        walk(full);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        inspect(full);
      }
    }
  };
  walk(path.join(rootDir, 'src'));
  return hits;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const hits = scanUiJargon();
  for (const hit of hits) console.log(`${hit.file}:${hit.line}: ${JSON.stringify(hit.value)}`);
  console.log(`HITS ${hits.length}`);
  process.exit(hits.length ? 1 : 0);
}
