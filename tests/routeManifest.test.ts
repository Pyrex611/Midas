import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
// @ts-ignore plain ESM helper shared with the docs generator
import { extractRoutes } from '../scripts/route-manifest.mjs';
import { seoRendererService } from '../server/services/seoRenderer.service';

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'server', 'registry', 'routes.json'), 'utf8'));

describe('route manifest (ADR-01, F1)', () => {
  it('matches every route declared on the mounted app and routers', () => {
    const scanned = extractRoutes(root);
    expect(manifest.routes).toEqual(scanned);
    expect(manifest.routeCount).toBe(scanned.length);
  });

  it('requires path, method, auth, scopes, schemas and description for every route', () => {
    for (const route of manifest.routes) {
      expect(typeof route.path).toBe('string');
      expect(route.path.startsWith('/')).toBe(true);
      expect(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD']).toContain(route.method);
      expect(typeof route.auth).toBe('string');
      expect(Array.isArray(route.scopes)).toBe(true);
      expect(route.requestSchema).toBeTruthy();
      expect(route.responseSchema).toBeTruthy();
      expect(typeof route.description).toBe('string');
      expect(route.description.length).toBeGreaterThan(3);
      expect(typeof route.source).toBe('string');
    }
  });

  it('has no duplicate method + path pairs', () => {
    const keys = manifest.routes.map((r: any) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('exposes every manifest route from the generated runtime OpenAPI document', () => {
    const spec = seoRendererService.buildOpenApiSpec('https://midas.example.test') as any;
    for (const route of manifest.routes) {
      const oaPath = route.path.replace(/:([A-Za-z0-9_]+)/g, '{$1}');
      expect(spec.paths[oaPath], `${route.method} ${oaPath}`).toBeTruthy();
      expect(spec.paths[oaPath][route.method.toLowerCase()], `${route.method} ${oaPath}`).toBeTruthy();
    }
  });

  it('documents scope-guarded Town Crier routes and session-only GitHub actions', () => {
    const find = (method: string, routePath: string) =>
      manifest.routes.find((r: any) => r.method === method && r.path === routePath);
    expect(find('GET', '/api/town-crier/analytics')).toMatchObject({ auth: 'user_or_api_key', scopes: ['town_crier:read'] });
    expect(find('GET', '/api/town-crier/consent-records')).toMatchObject({ scopes: ['town_crier:read'] });
    expect(find('POST', '/api/town-crier/gongs')).toMatchObject({ scopes: ['town_crier:write'] });
    expect(find('POST', '/api/town-crier/gongs/:gongId/sequences')).toMatchObject({ scopes: ['town_crier:write'] });
    expect(find('POST', '/api/town-crier/broadcasts/:id/queue')).toMatchObject({ scopes: ['town_crier:send'] });
    expect(find('POST', '/api/town-crier/test-preview')).toMatchObject({ scopes: ['town_crier:send'] });
    expect(find('POST', '/api/town-crier/sweep')).toMatchObject({ scopes: ['town_crier:send'] });

    expect(find('GET', '/api/github/status')).toMatchObject({ auth: 'user_or_api_key', scopes: ['integrations:read'] });
    expect(find('GET', '/api/github/jobs/:id')).toMatchObject({ auth: 'user_or_api_key', scopes: ['integrations:read'] });
    expect(find('POST', '/api/github/plan-pr')).toMatchObject({ auth: 'user_or_api_key', scopes: ['integrations:write'] });
    expect(find('POST', '/api/github/open-pr')).toMatchObject({ auth: 'user', scopes: [] });
    expect(find('POST', '/api/github/connect-pat')).toMatchObject({ auth: 'user', scopes: [] });
    expect(find('DELETE', '/api/github/disconnect')).toMatchObject({ auth: 'user', scopes: [] });
  });

  it('documents transactional email scopes and the public Brevo webhook', () => {
    const find = (method: string, routePath: string) =>
      manifest.routes.find((r: any) => r.method === method && r.path === routePath);
    expect(find('POST', '/api/transactional/send')).toMatchObject({ auth: 'user_or_api_key', scopes: ['transactional:send'] });
    expect(find('POST', '/api/transactional/send-test')).toMatchObject({ scopes: ['transactional:send'] });
    expect(find('GET', '/api/transactional/logs')).toMatchObject({ scopes: ['transactional:read'] });
    expect(find('POST', '/api/transactional/logs/:id/retry')).toMatchObject({ scopes: ['transactional:send'] });
    expect(find('GET', '/api/transactional/templates')).toMatchObject({ scopes: ['templates:read'] });
    expect(find('POST', '/api/transactional/templates')).toMatchObject({ scopes: ['templates:write'] });
    expect(find('PATCH', '/api/transactional/templates/:slug')).toMatchObject({ scopes: ['templates:write'] });
    expect(find('POST', '/api/transactional/esp/brevo/connect')).toMatchObject({ scopes: ['transactional:admin'] });
    expect(find('PATCH', '/api/transactional/projects/:slug')).toMatchObject({ scopes: ['transactional:admin'] });
    expect(find('GET', '/api/transactional/members')).toMatchObject({ scopes: ['transactional:read'] });
    expect(find('POST', '/api/transactional/members')).toMatchObject({ scopes: ['transactional:admin'] });
    expect(find('GET', '/api/transactional/audit-logs')).toMatchObject({ scopes: ['transactional:admin'] });
    expect(find('POST', '/api/transactional/webhooks/brevo')).toMatchObject({ auth: 'public' });
    expect(find('POST', '/api/integrations/pyro/import')).toMatchObject({ auth: 'user_or_api_key', scopes: ['leads:write'] });
    expect(find('POST', '/api/leads/blocklist/bulk')).toMatchObject({ scopes: ['leads:write'] });
    expect(find('POST', '/api/cron/jobs')).toMatchObject({ auth: 'cron_secret' });
    expect(find('GET', '/api/user/webhooks')).toMatchObject({ auth: 'user_or_api_key', scopes: ['events:read'] });
    expect(find('POST', '/api/user/webhooks')).toMatchObject({ auth: 'user_or_api_key', scopes: ['events:write'] });
    expect(find('POST', '/api/registrar/search')).toMatchObject({ auth: 'user_or_api_key', scopes: ['domains:read'] });
    expect(find('POST', '/api/registrar/domains/:domain/buy')).toMatchObject({ auth: 'user' });
    expect(find('GET', '/api/registrar/domains/:domain/records')).toMatchObject({ scopes: ['domains:read'] });
    expect(find('POST', '/api/registrar/domains/:domain/records')).toMatchObject({ scopes: ['domains:write'] });
    expect(find('POST', '/api/catalog/sources')).toMatchObject({ auth: 'user_or_api_key', scopes: ['town_crier:write'] });
    expect(find('POST', '/api/catalog/sources/:id/sync')).toMatchObject({ scopes: ['town_crier:write'] });
  });

  it('ships the generated static OpenAPI document with the same paths', () => {
    const staticSpec = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'openapi.json'), 'utf8'));
    expect(staticSpec.openapi).toBe('3.1.0');
    const docs = fs.readFileSync(path.join(root, 'docs', 'ROUTES.md'), 'utf8');
    expect(docs).toContain('GENERATED. DO NOT EDIT.');
    for (const route of manifest.routes) expect(docs).toContain(route.path);
  });
});
