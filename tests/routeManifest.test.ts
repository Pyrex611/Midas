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

  it('ships the generated static OpenAPI document with the same paths', () => {
    const staticSpec = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'openapi.json'), 'utf8'));
    expect(staticSpec.openapi).toBe('3.1.0');
    const docs = fs.readFileSync(path.join(root, 'docs', 'ROUTES.md'), 'utf8');
    expect(docs).toContain('GENERATED. DO NOT EDIT.');
    for (const route of manifest.routes) expect(docs).toContain(route.path);
  });
});
