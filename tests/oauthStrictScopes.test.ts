import { describe, it, expect } from 'vitest';
import { oauthService } from '../server/services/oauth.service';

const base = { userId: 'u', clientId: 'c', redirectUri: 'https://a.example/cb', codeChallenge: 'x', resource: null };

describe('OAuth grants never widen to full access', () => {
  it.each([[[]], [['bogus']]])('rejects %j', async (scopes) => {
    await expect(oauthService.issueAuthorizationCode({ ...base, scopes } as any)).rejects.toThrow(/invalid_scope/);
  });
});
