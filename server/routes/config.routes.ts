import { Router } from 'express';
import { verificationService } from '../services/verification';
import { dodoService } from '../services/billing/dodo.service';
import { resolveGitHubOAuth, resolveGoogleOAuth } from '../services/authProviders.service';
import { env } from '../config/env';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const [googleOAuth, githubOAuth] = await Promise.all([
      resolveGoogleOAuth({
        mode: env.GOOGLE_OAUTH_ENABLED,
        supabaseUrl: env.SUPABASE_URL,
        supabaseAnonKey: env.SUPABASE_ANON_KEY,
      }),
      resolveGitHubOAuth({
        mode: env.GITHUB_OAUTH_ENABLED,
        supabaseUrl: env.SUPABASE_URL,
        supabaseAnonKey: env.SUPABASE_ANON_KEY,
      }),
    ]);
    // A forced "true" toggle cannot bypass Supabase: report whether the provider is actually enabled there.
    const githubProvider = githubOAuth.source === 'flag'
      ? await resolveGitHubOAuth({
          mode: 'auto',
          supabaseUrl: env.SUPABASE_URL,
          supabaseAnonKey: env.SUPABASE_ANON_KEY,
        })
      : githubOAuth;

    res.json({
      verification: {
        available: verificationService.isAvailable(),
        provider: verificationService.providerName,
      },
      auth: {
        provider: env.AUTH_PROVIDER,
        supabaseUrl: env.SUPABASE_URL || null,
        supabaseAnonKey: env.SUPABASE_ANON_KEY || null,
        googleOAuthEnabled: googleOAuth.enabled,
        githubOAuthEnabled: githubOAuth.enabled,
        githubOAuthProviderReady: githubProvider.enabled,
      },
      billing: {
        provider: 'dodo',
        configured: dodoService.isConfigured(),
      },
    });
  } catch (error) {
    next(error);
  }
});

export default router;
