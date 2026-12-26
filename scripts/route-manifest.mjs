import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head', 'all'];
const AUTH_MIDDLEWARE = new Set([
  'requireAuth',
  'requireAuthOrApiKey',
  'requireApiKey',
  'requirePublishableOrApiKey',
  'requireAdmin',
  'verifyCronRequest',
]);

function scriptKind(file) {
  return file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}

function parseFile(file) {
  const text = fs.readFileSync(file, 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, scriptKind(file));
}

function propName(node) {
  if (!node) return null;
  if (ts.isIdentifier(node) || ts.isStringLiteral(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return null;
}

function stringValues(node) {
  if (!node) return [];
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text];
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.flatMap((el) => stringValues(el));
  }
  return [];
}

function callName(node) {
  if (!node) return null;
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  return null;
}

function collectChain(nodes, scopeAliases) {
  const names = [];
  const scopes = [];
  for (const node of nodes) {
    if (!node) continue;
    if (ts.isIdentifier(node)) {
      names.push(node.text);
      if (scopeAliases?.has(node.text)) scopes.push(scopeAliases.get(node.text));
      continue;
    }
    if (ts.isCallExpression(node)) {
      const name = callName(node.expression);
      if (!name) continue;
      names.push(name);
      if (name === 'requireScopeIfApiKey' || name === 'requireApiKeyScope') {
        const scope = stringValues(node.arguments[0])[0];
        if (scope) scopes.push(scope);
      }
      if (name === 'checkEventScope') {
        for (const arg of node.arguments) scopes.push(...stringValues(arg));
      }
      continue;
    }
    if (ts.isSpreadElement(node) && ts.isIdentifier(node.expression)) {
      names.push(node.expression.text);
    }
  }
  return { names, scopes };
}

function describeHandler(node) {
  if (!node) return null;
  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return '[inline]';
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return node.getText();
  if (ts.isSpreadElement(node)) return node.expression.getText();
  return node.getText().replace(/\s+/g, ' ').slice(0, 80);
}

function humanize(name) {
  if (!name || name === '[inline]') return null;
  const words = name
    .replace(/^handlers\./, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase();
  if (!words) return null;
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function combinePath(prefix, routePath) {
  const raw = `${prefix || ''}/${routePath || ''}`.replace(/\/+/g, '/');
  if (raw.length > 1 && raw.endsWith('/')) return raw.slice(0, -1);
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function classifyAuth({ prefix, mountChain, routerAuth, routeChain, method, routePath }) {
  const all = [...mountChain, ...routerAuth, ...routeChain];
  const roles = [];
  if (all.includes('requireSessionOnly')) return 'user';
  if (all.includes('requireAdmin')) roles.push('admin');
  if (all.includes('requireAuthOrApiKey')) roles.push('user_or_api_key');
  if (all.includes('requireAuth') && !roles.includes('admin')) roles.push('user');
  if (all.includes('requirePublishableOrApiKey')) roles.push('publishable_or_api_key');
  if (all.includes('requireApiKey')) roles.push('api_key');
  if (all.includes('verifyCronRequest')) roles.push('cron_secret');
  if (roles.length > 0) {
    if (all.includes('requireAdmin')) return 'admin';
    if (all.includes('requireAuthOrApiKey')) return 'user_or_api_key';
    if (all.includes('requirePublishableOrApiKey')) return 'publishable_or_api_key';
    if (all.includes('requireApiKey')) return 'api_key';
    if (all.includes('verifyCronRequest')) return 'cron_secret';
    return 'user';
  }
  if (prefix === '/api/mcp' || prefix === '/mcp') return 'oauth_or_bearer';
  if (prefix === '/api/webhooks') return 'webhook_signature';
  if (prefix === '/r') return 'signed_token';
  if (prefix === '/api/track' || prefix === '/api/unsubscribe') return 'public_token';
  if (prefix === '/api/public/town-crier' && routePath === '/gongs/:identifier/beacon') return 'publishable_key_optional';
  if (prefix === '/api/oauth') return 'public';
  return 'public';
}

function buildSchema(method) {
  return { type: 'object' };
}

export function extractRoutes(rootDir = process.cwd()) {
  const appPath = path.join(rootDir, 'server', 'app.ts');
  const appSource = parseFile(appPath);
  const imports = new Map();
  for (const stmt of appSource.statements) {
    if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
    const spec = stmt.moduleSpecifier.text;
    if (!spec.startsWith('.')) continue;
    if (!stmt.importClause?.name) continue;
    let resolved = path.resolve(path.dirname(appPath), spec);
    if (!resolved.endsWith('.ts') && fs.existsSync(`${resolved}.ts`)) resolved = `${resolved}.ts`;
    imports.set(stmt.importClause.name.text, resolved);
  }

  const records = [];
  const mounts = [];

  const addRecord = (record) => records.push(record);

  const visitAppCall = (call) => {
    if (!ts.isPropertyAccessExpression(call.expression)) return;
    if (!ts.isIdentifier(call.expression.expression) || call.expression.expression.text !== 'app') return;
    const prop = call.expression.name.text;
    const args = call.arguments;
    if (prop === 'use') {
      if (args.length < 2) return;
      const prefix = stringValues(args[0])[0];
      if (prefix === undefined) return;
      const rest = args.slice(1);
      const last = rest[rest.length - 1];
      if (!ts.isIdentifier(last) || !imports.has(last.text)) return;
      const routerFile = imports.get(last.text);
      const chain = collectChain(rest.slice(0, -1));
      mounts.push({ prefix, routerFile, chain: chain.names, source: 'server/app.ts' });
      return;
    }
    if (!HTTP_METHODS.includes(prop)) return;
    if (args.length < 1) return;
    const paths = stringValues(args[0]);
    if (paths.length === 0) return;
    const rest = args.slice(1);
    let handler = null;
    let middlewareNodes = rest;
    if (rest.length > 0) {
      const last = rest[rest.length - 1];
      if (ts.isArrowFunction(last) || ts.isFunctionExpression(last)) {
        handler = describeHandler(last);
        middlewareNodes = rest.slice(0, -1);
      } else if (ts.isIdentifier(last) || ts.isSpreadElement(last)) {
        handler = describeHandler(last);
        middlewareNodes = rest.slice(0, -1);
      }
    }
    const chain = collectChain(middlewareNodes);
    for (const routePath of paths) {
      const method = prop.toUpperCase();
      const fullPath = combinePath('', routePath);
      addRecord({
        method,
        path: fullPath,
        auth: classifyAuth({ prefix: '', mountChain: [], routerAuth: [], routeChain: chain.names, method, routePath }),
        scopes: [...new Set(chain.scopes)],
        requestSchema: buildSchema(method),
        responseSchema: buildSchema(method),
        description: humanize(handler) || `${method} ${fullPath}`,
        source: 'server/app.ts',
        handler,
        hasHandler: Boolean(handler),
      });
    }
  };

  for (const stmt of appSource.statements) {
    if (!ts.isExpressionStatement(stmt) || !ts.isCallExpression(stmt.expression)) continue;
    visitAppCall(stmt.expression);
  }

  for (const mount of mounts) {
    if (!fs.existsSync(mount.routerFile)) {
      throw new Error(`route-manifest: mounted router not found: ${mount.routerFile}`);
    }
    const sf = parseFile(mount.routerFile);
    const relSource = path.relative(rootDir, mount.routerFile).replace(/\\/g, '/');
    const scopeAliases = new Map();
    for (const stmt of sf.statements) {
      if (!ts.isVariableStatement(stmt)) continue;
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer || !ts.isCallExpression(decl.initializer)) continue;
        const initializerName = callName(decl.initializer.expression);
        if (initializerName !== 'requireScopeIfApiKey' && initializerName !== 'requireApiKeyScope') continue;
        const scope = stringValues(decl.initializer.arguments[0])[0];
        if (scope) scopeAliases.set(decl.name.text, scope);
      }
    }
    const useEvents = [];
    const routeCalls = [];

    const visit = (node) => {
      if (ts.isExpressionStatement(node) && ts.isCallExpression(node.expression)) {
        const call = node.expression;
        if (ts.isPropertyAccessExpression(call.expression) && ts.isIdentifier(call.expression.expression) && call.expression.expression.text === 'router') {
          const prop = call.expression.name.text;
          if (prop === 'use') {
            const chain = collectChain(call.arguments);
            if (chain.names.some((n) => AUTH_MIDDLEWARE.has(n))) {
              const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
              useEvents.push({ line: pos, names: chain.names });
            }
          } else if (HTTP_METHODS.includes(prop)) {
            routeCalls.push(call);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);

    routeCalls.sort((a, b) => a.getStart(sf) - b.getStart(sf));
    for (const call of routeCalls) {
      const prop = call.expression.name.text;
      const args = call.arguments;
      if (args.length === 0) continue;
      const paths = stringValues(args[0]);
      if (paths.length === 0) continue;
      const rest = args.slice(1);
      const last = rest[rest.length - 1];
      const handler = describeHandler(last);
      const middlewareNodes = rest.length > 0 ? rest.slice(0, -1) : [];
      const chain = collectChain(middlewareNodes, scopeAliases);
      const callLine = sf.getLineAndCharacterOfPosition(call.getStart(sf)).line;
      const routerAuth = useEvents.filter((e) => e.line < callLine).flatMap((e) => e.names);
      const method = prop.toUpperCase();
      for (const routePath of paths) {
        const fullPath = combinePath(mount.prefix, routePath);
        addRecord({
          method,
          path: fullPath,
          auth: classifyAuth({
            prefix: mount.prefix,
            mountChain: mount.chain,
            routerAuth,
            routeChain: chain.names,
            method,
            routePath,
          }),
          scopes: [...new Set([...mount.chain.filter(() => false), ...chain.scopes])],
          requestSchema: buildSchema(method),
          responseSchema: buildSchema(method),
          description: humanize(handler) || `${method} ${fullPath}`,
          source: relSource,
          handler,
          hasHandler: true,
        });
      }
    }
  }

  // A direct app.<method>(path, ...middleware) placeholder is superseded by the mounted router's real handler.
  const byKey = new Map();
  for (const route of records) {
    const key = `${route.method} ${route.path}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, route);
      continue;
    }
    if (!route.hasHandler && existing.hasHandler) continue;
    if (route.hasHandler && !existing.hasHandler) {
      byKey.set(key, route);
      continue;
    }
    if (route.source !== 'server/app.ts' && existing.source === 'server/app.ts') {
      byKey.set(key, route);
      continue;
    }
    if (route.source !== 'server/app.ts' && existing.source !== 'server/app.ts') {
      throw new Error(`route-manifest: duplicate route ${key} in ${existing.source} and ${route.source}`);
    }
  }

  const methodOrder = { GET: 0, POST: 1, PUT: 2, PATCH: 3, DELETE: 4, OPTIONS: 5, HEAD: 6 };
  return [...byKey.values()]
    .map(({ hasHandler, ...route }) => route)
    .sort((a, b) => a.path.localeCompare(b.path) || (methodOrder[a.method] ?? 9) - (methodOrder[b.method] ?? 9));
}

export function buildRouteManifest(rootDir = process.cwd()) {
  const routes = extractRoutes(rootDir);
  return {
    version: 1,
    generatedFrom: ['server/app.ts', 'server/routes/**/*.ts'],
    routeCount: routes.length,
    routes,
  };
}

export function toOpenApiPath(routePath) {
  return routePath.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
}
