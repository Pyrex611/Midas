import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Server } from 'http';

const mocks = vi.hoisted(() => {
  process.env.PUBLIC_APP_URL = 'https://midas.pyrexxai.com';
  return {
    prismaMock: {
      mcpOAuthGrant: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([]),
      },
      user: { findUnique: vi.fn(), upsert: vi.fn() },
      apiKey: { findFirst: vi.fn(), update: vi.fn().mockResolvedValue({}) },
    },
  };
});

vi.mock('../server/lib/prisma', () => ({ default: mocks.prismaMock }));

import app from '../server/app';

const root = path.resolve(__dirname, 'fixtures', 'mcp');
const hash = (value: string) => crypto.createHash('sha256').update(value.trim()).digest('hex');

interface AuthFixture {
  name: string;
  authorization: string | null;
  grantState?: 'valid' | 'revoked' | 'expired' | 'wrong_audience' | 'db_error';
  expected: {
    status: number;
    protocolVersion?: string;
    headers?: Record<string, string>;
    wwwAuthenticateIncludes?: string[];
  };
}

interface ProtocolFixture {
  name: string;
  request: Record<string, any>;
  expected: { status: number; protocolVersion: string };
}

const protocolFixtures: ProtocolFixture[] = fs
  .readdirSync(path.join(root, 'protocols'))
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(root, 'protocols', f), 'utf8')));

const authFixtures: AuthFixture[] = fs
  .readdirSync(path.join(root, 'auth'))
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(root, 'auth', f), 'utf8')));

function grantForToken(rawToken: string, state: AuthFixture['grantState']) {
  const now = Date.now();
  const grant: any = {
    id: 'grant_fixture',
    userId: '00000000-0000-0000-0000-000000000001',
    clientId: 'midas_cl_fixture',
    clientName: 'Fixture Client',
    scopes: ['*'],
    resource: 'https://midas.pyrexxai.com/mcp',
    accessTokenPrefix: rawToken.slice(0, 18),
    accessTokenHash: hash(rawToken),
    refreshTokenPrefix: 'midas_ort_fixture',
    refreshTokenHash: 'refresh-fixture-hash',
    refreshExpiresAt: new Date(now + 30 * 24 * 60 * 60 * 1000),
    rotatedRefreshTokenHashes: [],
    expiresAt: new Date(now + 60 * 60 * 1000),
    revokedAt: null as Date | null,
    lastUsedAt: null,
    createdAt: new Date(now),
    user: { id: '00000000-0000-0000-0000-000000000001', email: 'fixture@example.com', isAdmin: false },
  };
  if (state === 'revoked') grant.revokedAt = new Date(now - 1000);
  if (state === 'expired') grant.expiresAt = new Date(now - 1000);
  if (state === 'wrong_audience') grant.resource = 'https://other.example/mcp';
  return grant;
}

describe('MCP contract fixtures (ADR-02)', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  function installAuthMock() {
    const byHash = new Map<string, { state?: AuthFixture['grantState'] }>();
    for (const fixture of authFixtures) {
      if (!fixture.authorization) continue;
      const token = fixture.authorization.replace(/^Bearer\s+/i, '').trim();
      byHash.set(hash(token), { state: fixture.grantState });
    }
    mocks.prismaMock.mcpOAuthGrant.findUnique.mockImplementation(async ({ where }: any) => {
      const entry = byHash.get(where?.accessTokenHash);
      if (!entry) return null;
      if (entry.state === 'db_error') throw new Error('database unavailable');
      if (!entry.state) return null;
      return grantForToken(`midas_oat_${where.accessTokenHash}`, entry.state);
    });
  }

  function authHeaderFor(name: string): string | undefined {
    return authFixtures.find((f) => f.name === name)?.authorization || undefined;
  }

  it.each(protocolFixtures)('$name negotiates $expected.protocolVersion', async (fixture) => {
    installAuthMock();
    mocks.prismaMock.mcpOAuthGrant.findUnique.mockImplementation(async ({ where }: any) => {
      const rawToken = (authHeaderFor('auth-valid') || '').replace(/^Bearer\s+/i, '').trim();
      if (where?.accessTokenHash !== hash(rawToken)) return null;
      return grantForToken(rawToken, 'valid');
    });

    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: authHeaderFor('auth-valid')!,
      },
      body: JSON.stringify(fixture.request),
    });

    expect(res.status).toBe(fixture.expected.status);
    const body = (await res.json()) as any;
    expect(body.result?.protocolVersion).toBe(fixture.expected.protocolVersion);
  });

  it.each(authFixtures)('$name returns $expected.status with the right challenge headers', async (fixture) => {
    installAuthMock();

    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (fixture.authorization) headers.authorization = fixture.authorization;

    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 42,
        method: 'initialize',
        params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 'auth-fixture', version: '1.0.0' } },
      }),
    });

    expect(res.status).toBe(fixture.expected.status);
    for (const [key, value] of Object.entries(fixture.expected.headers || {})) {
      expect(res.headers.get(key)?.toLowerCase()).toBe(value.toLowerCase());
    }

    const challenge = res.headers.get('www-authenticate') || '';
    for (const expectedPart of fixture.expected.wwwAuthenticateIncludes || []) {
      expect(challenge).toContain(expectedPart);
    }

    if (fixture.expected.protocolVersion) {
      const body = (await res.json()) as any;
      expect(body.result?.protocolVersion).toBe(fixture.expected.protocolVersion);
    }
  });

  it('uses the legacy /api/mcp mount with its own protected-resource metadata URL', async () => {
    installAuthMock();
    mocks.prismaMock.mcpOAuthGrant.findUnique.mockResolvedValue(null);

    const res = await fetch(`${baseUrl}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer midas_oat_fixture_revoked_token' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'midas_list_gongs', arguments: {} },
      }),
    });

    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toContain('error="invalid_token"');
    expect(res.headers.get('www-authenticate')).toContain(
      'resource_metadata="https://midas.pyrexxai.com/.well-known/oauth-protected-resource/api/mcp"'
    );
  });

  it('returns a 403 insufficient_scope challenge when a scoped agent calls a tool outside its grant', async () => {
    const rawToken = 'midas_oat_fixture_scoped_token';
    mocks.prismaMock.mcpOAuthGrant.findUnique.mockImplementation(async ({ where }: any) => {
      if (where?.accessTokenHash !== hash(rawToken)) return null;
      return { ...grantForToken(rawToken, 'valid'), scopes: ['campaigns:read'] };
    });

    const res = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${rawToken}` },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'midas_list_gongs', arguments: {} },
      }),
    });

    expect(res.status).toBe(403);
    const challenge = res.headers.get('www-authenticate') || '';
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain('scope="town_crier:read"');
  });
});
