import express from 'express';
import cors from 'cors';
import { env } from './config/env';
import { requireAuth } from './middleware/auth.middleware';
import { requireAdmin } from './middleware/requireAdmin.middleware';
import { requireAuthOrApiKey, requireScopeIfApiKey } from './middleware/dualAuth.middleware';
import { requestTimeoutGuard } from './middleware/requestTimeoutGuard.middleware';
import { requestContext } from './middleware/requestContext.middleware';
import { errorEnvelope } from './middleware/errorEnvelope.middleware';
import { idempotencyGuard } from './middleware/idempotency.middleware';
import { createRateLimiter, limitMetadataSize } from './middleware/rateLimit.middleware';
import { importRecipients } from './controllers/townCrier.controller';
import cronRoutes from './routes/cron.routes';
import leadRoutes from './routes/lead.routes';
import campaignRoutes from './routes/campaign.routes';
import domainRoutes from './routes/domain.routes';
import webhookRoutes from './routes/webhooks.routes';
import webhookSubscriptionRoutes from './routes/webhookSubscription.routes';
import inboxRoutes from './routes/inbox.routes';
import aiRoutes from './routes/ai.routes';
import diagnosticRoutes from './routes/diagnostic.routes';
import userRoutes from './routes/user.routes';
import onboardingRoutes from './routes/onboarding.routes';
import userSettingsRoutes from './routes/userSettings.routes';
import configRoutes from './routes/config.routes';
import unsubscribeRoutes from './routes/unsubscribe.routes';
import adminRoutes from './routes/admin.routes';
import migrationRoutes from './routes/migration.routes';
import trackRoutes from './routes/track.routes';
import townCrierRoutes from './routes/townCrier.routes';
import townCrierPublicRoutes from './routes/public/townCrier.public.routes';
import notificationRoutes from './routes/notification.routes';
import prisma from './lib/prisma';
import { runHealthChecks } from './services/health.service';
import { incidentService } from './services/incident.service';
import { errorHandler } from './middleware/errorHandler.middleware';
import pushRoutes from './routes/push.routes';
import supportRoutes from './routes/support.routes';
import approvalRoutes from './routes/approval.routes';
import apiKeyRoutes from './routes/apiKey.routes';
import sandboxRoutes from './routes/sandbox.routes';
import knowledgeRoutes from './routes/knowledge.routes';
import artifactRoutes from './routes/artifact.routes';
import artifactLinkRoutes from './routes/artifactLink.routes';
import imageRoutes from './routes/image.routes';
import billingRoutes from './routes/billing.routes';
import authChallengeRoutes from './routes/authChallenge.routes';
import seoRoutes from './routes/seo.routes';
import mcpRoutes from './routes/mcp.routes';
import eventRoutes from './routes/event.routes';
import oauthRoutes from './routes/oauth.routes';
import signalRoutes from './routes/signal.routes';
import githubRoutes from './routes/github.routes';
import migratorRoutes from './routes/migrator.routes';
import referralRoutes from './routes/referral.routes';
import contentRoutes from './routes/content.routes';
import cliRoutes from './routes/cli.routes';
import transactionalRoutes from './routes/transactional.routes';
import registrarRoutes from './routes/registrar.routes';
import merchandisingRoutes from './routes/merchandising.routes';
import transactionalWebhookRoutes from './routes/transactionalWebhook.routes';
import pyroRoutes from './routes/pyro.routes';

const app = express();

const allowedOrigins = (env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);

const dashboardCors = cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);

    const cleanOrigin = origin.trim().replace(/\/$/, '');

    const isOwnVercelPreview =
      /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(cleanOrigin) &&
      cleanOrigin.startsWith(`https://${env.CORS_VERCEL_PROJECT_PREFIX}-`);

    const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(cleanOrigin);
    const isAllowed =
      allowedOrigins.includes(cleanOrigin) ||
      isOwnVercelPreview ||
      (env.NODE_ENV !== 'production' && isLocalOrigin);

    callback(null, isAllowed);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'x-operator-token',
    'x-action-passphrase',
    'Idempotency-Key',
  ],
});

const publicWildcardCors = cors({
  origin: '*',
  credentials: false,
  methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'Accept',
    'X-Requested-With',
    'Mcp-Session-Id',
    'MCP-Protocol-Version',
  ],
  exposedHeaders: ['WWW-Authenticate'],
});

// Host-aware SEO header guard & bare origin root redirect
app.use((req, res, next) => {
  const host = (req.get('x-forwarded-host') || req.get('host') || '').toLowerCase();
  const isVercelOrigin = host.endsWith('.vercel.app');

  if (isVercelOrigin) {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  }

  if (req.path === '/' && isVercelOrigin && env.PUBLIC_APP_URL) {
    const publicOrigin = env.PUBLIC_APP_URL.replace(/\/$/, '');
    if (!publicOrigin.includes(host)) {
      const queryString = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      return res.redirect(308, `${publicOrigin}/${queryString}`);
    }
  }

  next();
});

app.use((req, res, next) => {
  if (
    req.path.startsWith('/api/public/town-crier') ||
    req.path.startsWith('/api/transactional/webhooks') ||
    req.path.startsWith('/api/track') ||
    req.path.startsWith('/api/unsubscribe') ||
    req.path.startsWith('/api/oauth') ||
    req.path.startsWith('/api/mcp') ||
    req.path.startsWith('/mcp') ||
    req.path.startsWith('/.well-known/') ||
    req.path.startsWith('/g/') ||
    req.path.startsWith('/p/') ||
    req.path.startsWith('/r/') ||
    req.path.startsWith('/docs') ||
    req.path.startsWith('/developers') ||
    req.path.startsWith('/vs/') ||
    req.path === '/architecture' ||
    req.path === '/overview' ||
    req.path === '/pricing' ||
    req.path === '/deliverability-benchmarks' ||
    req.path === '/llms.txt' ||
    req.path === '/llms-full.txt' ||
    req.path === '/docs.md' ||
    req.path === '/openapi.json' ||
    req.path === '/robots.txt' ||
    req.path === '/sitemap.xml'
  ) {
    return publicWildcardCors(req, res, next);
  }
  return dashboardCors(req, res, next);
});

app.use(requestContext);
app.use(errorEnvelope);

app.get('/api/health', async (req, res) => {
  if (req.query.deep !== '1') return res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
  // Deep check: used by the uptime monitor. Returns 503 and alerts admins when a dependency is failing.
  const report = await runHealthChecks([{ name: 'database', run: async () => { await prisma.$queryRaw`SELECT 1`; } }]);
  if (report.status !== 'ok') void incidentService.report('health:deep', 'Platform health check failed', JSON.stringify(report.checks));
  res.status(report.status === 'ok' ? 200 : 503).json(report);
});

app.use(
  express.json({
    limit: '10mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.use(requestTimeoutGuard(15000));

const publicSubscribeLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  keyPrefix: 'tc_sub',
  message: 'Subscription rate limit exceeded. Please wait a minute before retrying.',
});

const publicTelemetryLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 300,
  keyPrefix: 'pub_tel',
});

// Shared-office NATs can burst many recipient clicks at once, so redirects get a wider ceiling.
const publicArtifactLinkLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 1200,
  keyPrefix: 'pub_art_link',
});

app.use('/r', publicArtifactLinkLimiter, artifactLinkRoutes);
app.use('/', seoRoutes);

app.use('/api/auth', authChallengeRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/transactional/webhooks', transactionalWebhookRoutes);
app.use('/api/cron', cronRoutes);
app.use('/api/config', configRoutes);
app.use('/api/unsubscribe', publicTelemetryLimiter, unsubscribeRoutes);
app.use('/api/track', publicTelemetryLimiter, trackRoutes);

app.post('/api/public/town-crier/subscribe', publicSubscribeLimiter, limitMetadataSize(16384));
app.post('/api/public/town-crier/capture-partial', limitMetadataSize(16384));
app.use('/api/public/town-crier', townCrierPublicRoutes);

// Bulk CSV import is a write action: secret key or dashboard session only (never midas_pk_), on dashboard CORS.
app.post(
  '/api/town-crier/recipients/import',
  requireAuthOrApiKey,
  requireScopeIfApiKey('town_crier:write'),
  idempotencyGuard(),
  ...importRecipients
);

// MCP handles unauthenticated capability discovery (initialize, ping, tools/list)
// and strictly enforces requireAuthOrApiKey inside mcp.routes.ts on tools/call.
app.use('/api/oauth', oauthRoutes);
app.use('/api/mcp', mcpRoutes);
app.use('/mcp', mcpRoutes);

app.use('/api/campaigns', requireAuthOrApiKey, campaignRoutes);
app.use('/api/leads', requireAuthOrApiKey, leadRoutes);
app.use('/api/integrations/pyro', requireAuthOrApiKey, pyroRoutes);
app.use('/api/sandbox', requireAuthOrApiKey, sandboxRoutes);
app.use('/api/artifacts', requireAuthOrApiKey, artifactRoutes);
app.use('/api/domains', requireAuthOrApiKey, domainRoutes);
app.use('/api/inbox', requireAuthOrApiKey, inboxRoutes);
app.use('/api/knowledge', requireAuthOrApiKey, knowledgeRoutes);
app.use('/api/events', requireAuthOrApiKey, eventRoutes);
app.use('/api/signals', requireAuthOrApiKey, signalRoutes);
app.use('/api/github', requireAuthOrApiKey, githubRoutes);
app.use('/api/migrator', requireAuth, migratorRoutes);
app.use('/api/referrals', requireAuth, referralRoutes);

app.use('/api/ai', requireAuth, aiRoutes);
app.use('/api/images', requireAuthOrApiKey, imageRoutes);
app.use('/api/billing', requireAuth, billingRoutes);
app.use('/api/user/webhooks', requireAuthOrApiKey, webhookSubscriptionRoutes);
app.use('/api/user', requireAuth, userRoutes);
app.use('/api/onboarding', requireAuth, onboardingRoutes);
app.use('/api/user/settings', requireAuth, userSettingsRoutes);
app.use('/api/diagnostics', requireAuth, diagnosticRoutes);
app.use('/api/town-crier', requireAuthOrApiKey, townCrierRoutes);
app.use('/api/content', requireAuthOrApiKey, contentRoutes);
app.use('/api/cli', requireAuthOrApiKey, cliRoutes);
app.use('/api/transactional', requireAuthOrApiKey, transactionalRoutes);
app.use('/api/registrar', requireAuthOrApiKey, registrarRoutes);
app.use('/api/catalog', requireAuthOrApiKey, merchandisingRoutes);
app.use('/api/notifications', requireAuth, notificationRoutes);
app.use('/api/push', pushRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/approvals', approvalRoutes);
app.use('/api/api-keys', requireAuth, apiKeyRoutes);
app.use('/api/admin/migration', requireAuth, requireAdmin, migrationRoutes);
app.use('/api/admin', requireAuth, adminRoutes);

// Must stay last: turns any unhandled error into a safe response and alerts admins.
app.use(errorHandler);

// Background failures cannot crash a request, but admins should still hear about them (throttled).
process.on('unhandledRejection', (reason: any) => {
  void incidentService.report('unhandledRejection', 'Unhandled promise rejection', String(reason?.message || reason).slice(0, 400));
});

export default app;