import { Router, Request, Response } from 'express';
import cors from 'cors';
import prisma from '../lib/prisma';
import { env } from '../config/env';
import { seoRendererService } from '../services/seoRenderer.service';
import { mcpService } from '../services/mcp.service';
import { SUPPORTED_MCP_SCOPES } from '../services/oauth.service';
import { APP_VERSION, DEFAULT_MCP_PROTOCOL_VERSION } from '../registry';
import { logger } from '../config/logger';
import { sequenceService } from '../services/sequence.service';

const router = Router();
router.use(cors({ origin: '*', credentials: false }));

function resolveBaseUrl(req: Request): string {
  if (env.PUBLIC_APP_URL) return env.PUBLIC_APP_URL.replace(/\/$/, '');
  if (env.APP_URL) return env.APP_URL.replace(/\/$/, '');
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  return host ? `${proto}://${host}` : 'https://midas.pyrexxai.com';
}

async function resolveHostedGong(handleOrId: string, gongSlug?: string) {
  if (gongSlug) {
    const ownerSettings = await prisma.userSettings.findUnique({
      where: { publicHandle: handleOrId.toLowerCase() },
      include: { user: { select: { name: true } } },
    });
    if (!ownerSettings) return null;
    const gong = await prisma.gong.findFirst({
      where: { userId: ownerSettings.userId, slug: gongSlug.toLowerCase(), archiveEnabled: true },
    });
    if (!gong) return null;
    return { gong, ownerSettings, canonicalPath: `/g/${ownerSettings.publicHandle}/${gong.slug}` };
  }

  const byId = await prisma.gong.findFirst({
    where: { id: handleOrId, archiveEnabled: true },
  });
  if (byId) {
    const ownerSettings = await prisma.userSettings.findUnique({ where: { userId: byId.userId } });
    const canonicalPath = ownerSettings?.publicHandle
      ? `/g/${ownerSettings.publicHandle}/${byId.slug}`
      : `/g/${byId.id}`;
    return { gong: byId, ownerSettings, canonicalPath };
  }

  const bySlug = await prisma.gong.findMany({
    where: { slug: handleOrId.toLowerCase(), archiveEnabled: true },
    take: 2,
  });
  if (bySlug.length === 1) {
    const gong = bySlug[0];
    const ownerSettings = await prisma.userSettings.findUnique({ where: { userId: gong.userId } });
    const canonicalPath = ownerSettings?.publicHandle
      ? `/g/${ownerSettings.publicHandle}/${gong.slug}`
      : `/g/${gong.id}`;
    return { gong, ownerSettings, canonicalPath };
  }

  return null;
}

// Machine-Readable MCP Card & Auth Metadata (RFC 9728 / RFC 8414 / MCP Registry)
router.get('/.well-known/mcp.json', (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(req);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json({
    $schema: 'https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json',
    name: 'io.github.Pyrexx-AI/midas',
    description: 'Cold email outreach, Town Crier newsletters, Shadow-DOM forms & deliverability telemetry.',
    version: APP_VERSION,
    protocolVersion: DEFAULT_MCP_PROTOCOL_VERSION,
    homepage: `${baseUrl}/docs/mcp-server`,
    packages: [
      {
        registryType: 'npm',
        identifier: '@midas-aem/client',
        version: APP_VERSION,
        transport: { type: 'stdio' },
      },
    ],
    remotes: [
      {
        type: 'streamable-http',
        url: `${baseUrl}/mcp`,
      },
      {
        type: 'streamable-http',
        url: `${baseUrl}/api/mcp`,
      },
    ],
    tools: mcpService.listTools(),
  });
});

router.get(
  [
    '/.well-known/oauth-protected-resource',
    '/.well-known/oauth-protected-resource/mcp',
    '/.well-known/oauth-protected-resource/api/mcp',
  ],
  (req: Request, res: Response) => {
    const baseUrl = resolveBaseUrl(req);
    const isApiMcp = req.path.endsWith('/api/mcp');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      resource: isApiMcp ? `${baseUrl}/api/mcp` : `${baseUrl}/mcp`,
      authorization_servers: [baseUrl],
      bearer_methods_supported: ['header'],
      resource_documentation: `${baseUrl}/docs/mcp-server`,
      scopes_supported: [...SUPPORTED_MCP_SCOPES],
    });
  }
);

router.get(['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration'], (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(req);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    issuer: baseUrl,
    authorization_endpoint: `${baseUrl}/api/oauth/authorize`,
    token_endpoint: `${baseUrl}/api/oauth/token`,
    registration_endpoint: `${baseUrl}/api/oauth/register`,
    revocation_endpoint: `${baseUrl}/api/oauth/revoke`,
    scopes_supported: [...SUPPORTED_MCP_SCOPES],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post'],
    code_challenge_methods_supported: ['S256'],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${baseUrl}/docs/mcp-server`,
  });
});

router.get('/.well-known/mcp-registry-auth', (_req: Request, res: Response) => {
  const token = process.env.MCP_REGISTRY_AUTH_TXT;
  if (!token || !token.trim()) {
    return res.status(404).send('Not configured');
  }
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(token.trim());
});

router.get('/robots.txt', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(seoRendererService.buildRobotsTxt(resolveBaseUrl(req)));
});

router.get('/sitemap.xml', async (req: Request, res: Response) => {
  try {
    const gongs = await prisma.gong.findMany({
      where: { archiveEnabled: true },
      select: {
        id: true,
        slug: true,
        user: { select: { settings: { select: { publicHandle: true } } } },
        broadcasts: {
          where: { status: 'COMPLETED', isPublicArchive: true },
          select: { id: true },
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
      take: 50,
    });

    const dynamicPaths: string[] = [];
    for (const g of gongs) {
      const handle = g.user?.settings?.publicHandle;
      const baseGongPath = handle ? `/g/${handle}/${g.slug}` : `/g/${g.id}`;
      dynamicPaths.push(baseGongPath);
      for (const b of g.broadcasts) {
        dynamicPaths.push(`${baseGongPath}/issues/${b.id}`);
      }
    }

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=1800');
    res.send(seoRendererService.buildSitemapXml(resolveBaseUrl(req), dynamicPaths));
  } catch {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(seoRendererService.buildSitemapXml(resolveBaseUrl(req), []));
  }
});

router.get('/llms.txt', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(seoRendererService.buildLlmsTxt(resolveBaseUrl(req)));
});

router.get('/llms-full.txt', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(seoRendererService.buildLlmsFullTxt(resolveBaseUrl(req)));
});

router.get('/docs.md', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(seoRendererService.buildDocsMarkdown(resolveBaseUrl(req)));
});

router.get('/openapi.json', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.json(seoRendererService.buildOpenApiSpec(resolveBaseUrl(req)));
});

router.get('/overview', (req: Request, res: Response) => {
  const targetBase = resolveBaseUrl(req);
  res.redirect(301, `${targetBase}/#overview`);
});

router.get('/architecture', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(seoRendererService.renderArchitectureHtml(resolveBaseUrl(req)));
});

router.get('/pricing', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(seoRendererService.renderPricingHtml(resolveBaseUrl(req)));
});

router.get('/deliverability-benchmarks', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(seoRendererService.renderBenchmarksHtml(resolveBaseUrl(req)));
});

router.get('/vs/:competitor', (req: Request, res: Response) => {
  const slug = req.params.competitor.toLowerCase();
  const baseUrl = resolveBaseUrl(req);
  const html = seoRendererService.renderComparisonHtml(baseUrl, slug);
  if (!html) return res.status(404).send('Comparison page not found');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(html);
});

router.get(['/docs', '/developers'], (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(seoRendererService.renderDocsHtml(resolveBaseUrl(req)));
});

router.get('/docs/mcp-server', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(seoRendererService.renderDocsMcpHtml(resolveBaseUrl(req)));
});

router.get('/docs/shadow-dom-embeds', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(seoRendererService.renderDocsShadowDomHtml(resolveBaseUrl(req)));
});

router.get('/docs/outbound-api', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(seoRendererService.renderDocsOutboundHtml(resolveBaseUrl(req)));
});

router.get('/docs/events-and-webhooks', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
  res.send(seoRendererService.renderDocsEventsHtml(resolveBaseUrl(req)));
});

router.get(['/g/:handleOrId/rss.xml', '/g/:handle/:gongSlug/rss.xml'], async (req: Request, res: Response) => {
  const resolved = await resolveHostedGong(
    req.params.handleOrId || req.params.handle,
    req.params.gongSlug
  );
  if (!resolved) return res.status(404).send('Feed not found');

  const broadcasts = await prisma.newsletterBroadcast.findMany({
    where: { gongId: resolved.gong.id, status: 'COMPLETED', isPublicArchive: true },
    orderBy: { createdAt: 'desc' },
    take: 25,
  });

  const brandName = resolved.ownerSettings?.companyName || resolved.gong.name;
  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.send(
    seoRendererService.buildRssXml({
      baseUrl: resolveBaseUrl(req),
      archivePath: resolved.canonicalPath,
      gong: resolved.gong,
      brandName,
      broadcasts,
    })
  );
});

router.get(
  ['/g/:handleOrId/issues/:broadcastId', '/g/:handle/:gongSlug/issues/:broadcastId'],
  async (req: Request, res: Response) => {
    const resolved = await resolveHostedGong(
      req.params.handleOrId || req.params.handle,
      req.params.gongSlug
    );
    if (!resolved) return res.status(404).send('Publication not found');

    const issueParam = req.params.broadcastId;
    const broadcast = await prisma.newsletterBroadcast.findFirst({
      where: {
        gongId: resolved.gong.id,
        status: 'COMPLETED',
        isPublicArchive: true,
        OR: [{ id: issueParam }, { slug: issueParam.toLowerCase() }],
      },
    });
    if (!broadcast) return res.status(404).send('Issue not found');

    const brandName = resolved.ownerSettings?.companyName || resolved.gong.name;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800');
    res.send(
      seoRendererService.renderIssuePermalinkHtml({
        baseUrl: resolveBaseUrl(req),
        archivePath: resolved.canonicalPath,
        issuePath: `${resolved.canonicalPath}/issues/${broadcast.id}`,
        gong: resolved.gong,
        broadcast,
        brandName,
        brandInitials: resolved.ownerSettings?.brandInitials,
        brandColorHex: resolved.ownerSettings?.brandColorHex,
        logoUrl: resolved.ownerSettings?.logoUrl,
      })
    );
  }
);

router.get('/blog/:handle/:gongSlug/:issueSlug', (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(req);
  res.redirect(301, `${baseUrl}/g/${req.params.handle}/${req.params.gongSlug}/issues/${req.params.issueSlug}`);
});

router.get(['/g/:handleOrId', '/g/:handle/:gongSlug'], async (req: Request, res: Response) => {
  const baseUrl = resolveBaseUrl(req);

  if (!req.params.gongSlug) {
    const dirOwner = await prisma.userSettings.findUnique({
      where: { publicHandle: req.params.handleOrId.toLowerCase() },
      include: { user: { select: { name: true } } },
    });

    if (dirOwner) {
      const gongs = await prisma.gong.findMany({
        where: { userId: dirOwner.userId, archiveEnabled: true },
        orderBy: { createdAt: 'desc' },
      });
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(
        seoRendererService.renderWorkspaceDirectoryHtml({
          baseUrl,
          handle: dirOwner.publicHandle!,
          brandName: dirOwner.companyName || dirOwner.user?.name || dirOwner.publicHandle!,
          gongs,
        })
      );
    }
  }

  const resolved = await resolveHostedGong(
    req.params.handleOrId || req.params.handle,
    req.params.gongSlug
  );
  if (!resolved) return res.status(404).send('Newsletter channel not found');

  const broadcasts = await prisma.newsletterBroadcast.findMany({
    where: { gongId: resolved.gong.id, status: 'COMPLETED', isPublicArchive: true },
    orderBy: { createdAt: 'desc' },
    take: 30,
  });

  const brandName = resolved.ownerSettings?.companyName || resolved.gong.name;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=180, s-maxage=600');
  res.send(
    seoRendererService.renderGongArchiveHtml({
      baseUrl,
      canonicalPath: resolved.canonicalPath,
      gong: resolved.gong,
      brandName,
      broadcasts,
    })
  );
});

router.get('/p/:token', async (req: Request, res: Response) => {
  const recipient = await prisma.newsletterRecipient.findUnique({
    where: { unsubscribeToken: req.params.token },
    include: { gongSubscriptions: true },
  });
  if (!recipient) return res.status(404).send('Preference link invalid or expired');

  const [gongs, settings] = await Promise.all([
    prisma.gong.findMany({ where: { userId: recipient.userId }, orderBy: { name: 'asc' } }),
    prisma.userSettings.findUnique({ where: { userId: recipient.userId } }),
  ]);

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    seoRendererService.renderPreferenceCenterHtml({
      baseUrl: resolveBaseUrl(req),
      token: req.params.token,
      recipient,
      gongs,
      subscriptions: recipient.gongSubscriptions,
      brandName: settings?.companyName || 'MIDAS',
    })
  );
});

router.post('/p/:token', async (req: Request, res: Response) => {
  const recipient = await prisma.newsletterRecipient.findUnique({
    where: { unsubscribeToken: req.params.token },
  });
  if (!recipient) return res.status(404).send('Preference link invalid or expired');

  const action = req.body?.action;
  const gongs = await prisma.gong.findMany({ where: { userId: recipient.userId }, orderBy: { name: 'asc' } });
  const settings = await prisma.userSettings.findUnique({ where: { userId: recipient.userId } });

  let savedMessage = 'Your email preferences have been updated.';

  if (action === 'unsubscribe_all') {
    await prisma.newsletterRecipient.update({
      where: { id: recipient.id },
      data: { status: 'UNSUBSCRIBED' },
    });
    await prisma.gongSubscription.updateMany({
      where: { recipientId: recipient.id },
      data: { status: 'UNSUBSCRIBED' },
    });
    await prisma.newsletterQueueItem.deleteMany({
      where: { recipientId: recipient.id, status: 'PENDING' },
    });
    await sequenceService
      .cancelPendingForRecipient(recipient.id, 'unsubscribed')
      .catch((err) => logger.warn({ err: err?.message, recipientId: recipient.id }, '[SEQUENCES] Cancel pending on preference unsubscribe failed'));
    savedMessage = 'You have been unsubscribed from all publications.';
  } else {
    const rawCadence = String(req.body?.cadence || recipient.cadence || 'weekly');
    const cadence = ['daily', 'weekly', 'biweekly', 'monthly'].includes(rawCadence) ? rawCadence : 'weekly';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() || null : recipient.name;
    const rawGongIds = req.body?.gongIds;
    const chosenGongIds: string[] = Array.isArray(rawGongIds)
      ? rawGongIds.map(String)
      : rawGongIds
      ? [String(rawGongIds)]
      : [];

    await prisma.newsletterRecipient.update({
      where: { id: recipient.id },
      data: {
        name,
        cadence,
        status: chosenGongIds.length > 0 ? 'SUBSCRIBED' : 'UNSUBSCRIBED',
        gongId: chosenGongIds[0] || recipient.gongId,
      },
    });

    for (const g of gongs) {
      const subStatus = chosenGongIds.includes(g.id) ? 'SUBSCRIBED' : 'UNSUBSCRIBED';
      await prisma.gongSubscription.upsert({
        where: { gongId_recipientId: { gongId: g.id, recipientId: recipient.id } },
        update: { cadence, status: subStatus },
        create: { gongId: g.id, recipientId: recipient.id, cadence, status: subStatus },
      });
      if (subStatus === 'SUBSCRIBED') {
        await sequenceService
          .enrolForGongRecipient(recipient.userId, g.id, recipient.id)
          .catch((err) => logger.warn({ err: err?.message, gongId: g.id, recipientId: recipient.id }, '[SEQUENCES] Enrolment on preference update failed'));
      } else {
        await sequenceService
          .cancelPendingForGong(recipient.id, g.id, 'unsubscribed')
          .catch((err) => logger.warn({ err: err?.message, gongId: g.id, recipientId: recipient.id }, '[SEQUENCES] Cancel pending on preference update failed'));
      }
    }
  }

  const freshRecipient = await prisma.newsletterRecipient.findUnique({
    where: { id: recipient.id },
    include: { gongSubscriptions: true },
  });

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(
    seoRendererService.renderPreferenceCenterHtml({
      baseUrl: resolveBaseUrl(req),
      token: req.params.token,
      recipient: freshRecipient!,
      gongs,
      subscriptions: freshRecipient?.gongSubscriptions || [],
      brandName: settings?.companyName || 'MIDAS',
      savedMessage,
    })
  );
});

export default router;