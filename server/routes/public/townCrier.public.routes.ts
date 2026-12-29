import { Router, Request, Response } from 'express';
import cors from 'cors';
import crypto from 'crypto';
import prisma from '../../lib/prisma';
import { isEmailBlocked } from '../../lib/blocklist';
import { getInfraOrigin, getPublicOrigin } from '../../lib/urls';
import { verifyApiKey } from '../../lib/apiKeys';
import {
  requireApiKey,
  requirePublishableOrApiKey,
  requireApiKeyScope,
  ApiKeyRequest,
} from '../../middleware/apiKeyAuth.middleware';
import { createRateLimiter, limitMetadataSize } from '../../middleware/rateLimit.middleware';
import { emailService } from '../../services/email.service';
import { personalisationService } from '../../services/personalisation.service';
import { senderService } from '../../services/sender.service';
import { newsletterQueueService } from '../../services/newsletterQueue.service';
import { artifactService } from '../../services/artifact.service';
import { planGuardService } from '../../services/billing/planGuard.service';
import { webhookDispatchService } from '../../services/webhookDispatch.service';
import { notificationService } from '../../services/notification.service';
import { reconcileCampaignQueue } from '../../services/queueReconciliation.service';
import { captureRecoveryService, extractEnrichedContext } from '../../services/captureRecovery.service';
import { sequenceService } from '../../services/sequence.service';
import { consentService, resolveConsentText, DEFAULT_CONSENT_TEXT } from '../../services/consent.service';
import { generatePublishableKey } from '../../lib/apiKeys';
import { logger } from '../../config/logger';
import { safeWaitUntil } from '../../lib/waitUntil';
import { resolveBaseUrl, resolveHostedGong, cleanPublicIssueBody } from '../../lib/hostedGong';
import { renderMarkdownToHtml } from '../../lib/adaptiveTemplates';

const router = Router();

interface BulkSubscriberRow {
  email: string;
  name: string | null;
  cadence: string;
  tags: string[];
  userId: string;
  gongId: string | null;
  source: string;
  status: string;
  unsubscribeToken: string;
}

function escHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const partialCaptureLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  keyPrefix: 'tc_partial',
  message: 'Partial capture rate limit reached. Please try again shortly.',
});

const publicArchiveLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  keyPrefix: 'tc_archive',
  message: 'Too many archive requests. Please try again shortly.',
});

router.use(cors({ origin: '*', credentials: false }));

function publicPublicationPayload(resolved: any, baseUrl: string) {
  const { gong, ownerSettings, canonicalPath } = resolved;
  const brandName = ownerSettings?.companyName || ownerSettings?.user?.name || gong.name;
  return {
    publication: {
      id: gong.id,
      name: gong.name,
      slug: gong.slug,
      description: gong.description || null,
      cadence: gong.cadence || null,
      accentColor: gong.accentColor || null,
      path: canonicalPath,
      url: `${baseUrl}${canonicalPath}`,
      rssUrl: `${baseUrl}${canonicalPath}/rss.xml`,
    },
    brand: {
      name: brandName,
      logoUrl: ownerSettings?.logoUrl || null,
      brandColorHex: ownerSettings?.brandColorHex || null,
      brandInitials: ownerSettings?.brandInitials || null,
    },
  };
}

function publicIssueSummary(issue: any, canonicalPath: string, baseUrl: string) {
  const issueSlug = issue.slug || issue.id;
  const path = `${canonicalPath}/issues/${issueSlug}`;
  return {
    id: issue.id,
    slug: issue.slug || null,
    title: issue.subject,
    excerpt: issue.excerpt || null,
    seoDescription: issue.seoDescription || null,
    coverImageUrl: issue.coverImageUrl || null,
    publishedAt: issue.createdAt,
    templateStyle: issue.templateStyle || null,
    deliveryMode: issue.deliveryMode || null,
    path,
    url: `${baseUrl}${path}`,
  };
}

/** Public JSON feed of published issues for a Gong archive (no key required; published items only). */
router.get(['/archive/:handleOrId', '/archive/:handle/:gongSlug'], publicArchiveLimiter, async (req: Request, res: Response) => {
  try {
    const baseUrl = resolveBaseUrl(req);
    const resolved = await resolveHostedGong(req.params.handleOrId || req.params.handle, req.params.gongSlug);
    if (!resolved) return res.status(404).json({ error: 'Publication not found' });
    const broadcasts = await prisma.newsletterBroadcast.findMany({
      where: { gongId: resolved.gong.id, status: 'COMPLETED', isPublicArchive: true },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800');
    res.json({
      schemaVersion: '1.0',
      ...publicPublicationPayload(resolved, baseUrl),
      issues: broadcasts.map((b) => publicIssueSummary(b, resolved.canonicalPath, baseUrl)),
    });
  } catch (err: any) {
    logger.error({ err: err?.message }, 'Public archive list error');
    res.status(500).json({ error: 'Could not load publication archive' });
  }
});

router.get(['/archive/:handleOrId/issues/:issueSlug', '/archive/:handle/:gongSlug/issues/:issueSlug'], publicArchiveLimiter, async (req: Request, res: Response) => {
  try {
    const baseUrl = resolveBaseUrl(req);
    const resolved = await resolveHostedGong(req.params.handleOrId || req.params.handle, req.params.gongSlug);
    if (!resolved) return res.status(404).json({ error: 'Publication not found' });
    const issueParam = req.params.issueSlug;
    const broadcast = await prisma.newsletterBroadcast.findFirst({
      where: {
        gongId: resolved.gong.id,
        status: 'COMPLETED',
        isPublicArchive: true,
        OR: [{ id: issueParam }, { slug: issueParam.toLowerCase() }],
      },
    });
    if (!broadcast) return res.status(404).json({ error: 'Issue not found' });
    const brandName = resolved.ownerSettings?.companyName || resolved.ownerSettings?.user?.name || resolved.gong.name;
    const cleanBody = cleanPublicIssueBody(broadcast.body, brandName);
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800');
    res.json({
      schemaVersion: '1.0',
      ...publicPublicationPayload(resolved, baseUrl),
      issue: {
        ...publicIssueSummary(broadcast, resolved.canonicalPath, baseUrl),
        subject: broadcast.subject,
        body: cleanBody,
        contentHtml: renderMarkdownToHtml(cleanBody),
      },
    });
  } catch (err: any) {
    logger.error({ err: err?.message }, 'Public archive detail error');
    res.status(500).json({ error: 'Could not load publication issue' });
  }
});


async function dispatchWelcomeAutoresponder(userId: string, gong: any, recipient: any) {
  if (!gong || !gong.welcomeEmailEnabled || !gong.welcomeSubject || !gong.welcomeBody) return;
  if (await planGuardService.isOverMonthlyEmailLimit(userId)) {
    logger.warn({ userId, gongId: gong.id }, '[GONG] Skipped welcome email: monthly plan limit reached');
    return;
  }

  const userSettings = await prisma.userSettings.findUnique({
    where: { userId },
    include: { dedicatedNewsletterSender: { include: { domain: true } } },
  });

  let eligibleSender: any = null;
  if (
    gong.dedicatedSender &&
    gong.dedicatedSender.status === 'active' &&
    gong.dedicatedSender.domain?.status === 'active'
  ) {
    eligibleSender = gong.dedicatedSender;
  } else if (
    userSettings?.dedicatedNewsletterSender &&
    userSettings.dedicatedNewsletterSender.status === 'active' &&
    userSettings.dedicatedNewsletterSender.domain?.status === 'active'
  ) {
    eligibleSender = userSettings.dedicatedNewsletterSender;
  } else {
    const senders = await prisma.sender.findMany({
      where: { userId, status: 'active', domain: { status: 'active' } },
      include: { domain: true },
    });
    eligibleSender = senders[0] || null;
  }

  if (!eligibleSender) return;
  eligibleSender = await senderService.ensureSenderDailyReset(eligibleSender.id);

  const [artifacts, mimeAttachments] = await Promise.all([
    artifactService.getArtifactMapForUser(userId),
    artifactService.resolveMimeAttachmentsForScope(userId, { gongId: gong.id }),
  ]);

  const infraOrigin = getInfraOrigin();
  const publicOrigin = getPublicOrigin();
  const unsubUrl = `${infraOrigin}/api/public/town-crier/recipients/unsubscribe/${recipient.unsubscribeToken}`;
  const managePreferencesUrl = `${publicOrigin}/p/${recipient.unsubscribeToken}`;

  const { subject, body } = personalisationService.personalise(
    recipient,
    gong.welcomeSubject,
    gong.welcomeBody,
    null,
    eligibleSender.displayName || userSettings?.companyName || 'The Team',
    unsubUrl,
    {
      companyName: userSettings?.companyName,
      physicalAddress: userSettings?.physicalAddress,
      customOptOutText: userSettings?.customOptOutText,
      managePreferencesUrl,
      artifacts,
    }
  );

  const sendRes = await emailService.sendEmailNow(
    { ...eligibleSender.domain, senderLocalPart: eligibleSender.localPart },
    recipient.email,
    subject,
    body.replace(/\n/g, '<br>'),
    body,
    `tc_welcome_${recipient.id}`,
    eligibleSender.displayName || userSettings?.companyName || null,
    undefined,
    unsubUrl,
    undefined,
    {
      brandName: userSettings?.companyName,
      brandInitials: userSettings?.brandInitials,
      brandColorHex: userSettings?.brandColorHex,
      logoUrl: userSettings?.logoUrl,
      brandingEnabled: userSettings?.brandingEnabled ?? true,
      templateStyle: gong.templateStyle || 'card',
    },
    mimeAttachments
  );

  if (sendRes.success) {
    await planGuardService.recordEmailSent(userId, 1);
    logger.info({ recipientId: recipient.id, gongId: gong.id }, '[GONG] Preset welcome email dispatched');
  }
}

router.get('/widget.js', (_req: Request, res: Response) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=1800');
  res.setHeader('Access-Control-Allow-Origin', '*');

  const script = `
(function() {
  window.TownCrier = window.TownCrier || {};
  var configCache = {};

  var defaultBackend = (function() {
    try {
      if (document.currentScript && document.currentScript.src) {
        return new URL(document.currentScript.src).origin;
      }
      var scripts = document.querySelectorAll('script[src*="widget.js"]');
      if (scripts.length > 0) {
        return new URL(scripts[scripts.length - 1].src).origin;
      }
    } catch (e) {}
    return 'https://midas.pyrexxai.com';
  })();

  var TYPO_DOMAINS = {
    'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmal.com': 'gmail.com',
    'gnail.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.cm': 'gmail.com',
    'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yhoo.com': 'yahoo.com',
    'hotnail.com': 'hotmail.com', 'hotmal.com': 'hotmail.com',
    'outlok.com': 'outlook.com', 'outllok.com': 'outlook.com',
    'icloud.cm': 'icloud.com', 'protonmal.com': 'protonmail.com'
  };

  var DISPOSABLE_DOMAINS = {
    'mailinator.com': true, 'guerrillamail.com': true, '10minutemail.com': true,
    'temp-mail.org': true, 'yopmail.com': true, 'throwawaymail.com': true, 'sharklasers.com': true
  };

  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function isValidEmail(val) {
    return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(String(val || '').trim());
  }

  function checkEmailHint(val) {
    var clean = String(val || '').trim().toLowerCase();
    var parts = clean.split('@');
    if (parts.length !== 2) return null;
    if (DISPOSABLE_DOMAINS[parts[1]]) return { type: 'disposable', message: 'Please use a real work or personal email address.' };
    if (TYPO_DOMAINS[parts[1]]) return { type: 'typo', suggested: parts[0] + '@' + TYPO_DOMAINS[parts[1]] };
    return null;
  }

  async function fetchRemoteGongConfig(key, gongId, endpoint) {
    if (!key && !gongId && !endpoint) return null;
    var cacheKey = String(key || gongId || endpoint);
    if (configCache[cacheKey]) return configCache[cacheKey];
    try {
      if (!key && endpoint && endpoint.indexOf('/') === 0) {
        var proxyUrl = endpoint + (endpoint.indexOf('?') === -1 ? '?' : '&') + 'action=config' + (gongId ? '&gong=' + encodeURIComponent(gongId) : '');
        var pRes = await fetch(proxyUrl);
        if (!pRes.ok) return null;
        var pData = await pRes.json();
        configCache[cacheKey] = pData;
        return pData;
      }
      var target = encodeURIComponent((key && key.indexOf('midas_pk_') === 0) ? key : (gongId || 'default'));
      var res = await fetch(defaultBackend + '/api/public/town-crier/gongs/' + target + '/config', {
        headers: key ? { 'Authorization': 'Bearer ' + key } : {}
      });
      if (!res.ok) return null;
      var data = await res.json();
      configCache[cacheKey] = data;
      return data;
    } catch (e) {
      return null;
    }
  }

  function collectUtmAndReferrer() {
    var extra = {};
    try {
      var qs = new URLSearchParams(window.location.search);
      ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'].forEach(function(k) {
        var v = qs.get(k);
        if (v) extra[k] = v;
      });
      if (document.referrer) extra.referrer = document.referrer;
      if (window.location.href) extra.pageUrl = window.location.href;
    } catch (e) {}
    return extra;
  }

  function getClientSessionToken(gongKey) {
    var storeKey = 'midas_cs_' + (gongKey || 'default');
    try {
      var existing = localStorage.getItem(storeKey);
      if (existing) return existing;
      var generated = 'cs_' + Math.random().toString(36).slice(2) + '_' + Date.now().toString(36);
      localStorage.setItem(storeKey, generated);
      return generated;
    } catch (e) {
      return 'cs_' + Date.now().toString(36);
    }
  }

  function clearClientSessionToken(gongKey) {
    try { localStorage.removeItem('midas_cs_' + (gongKey || 'default')); } catch (e) {}
  }

  function parseColorRgb(colorStr) {
    if (!colorStr) return null;
    var c = colorStr.trim();
    if (c === 'transparent' || c === 'rgba(0, 0, 0, 0)') return null;
    var m = c.match(/^rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/i);
    if (m) {
      if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;
      return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
    }
    if (c.charAt(0) === '#') {
      var hex = c.slice(1);
      if (hex.length === 3) hex = hex.split('').map(function(x) { return x + x; }).join('');
      var num = parseInt(hex, 16);
      if (!isNaN(num)) return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }
    return null;
  }

  function getContrastColor(colorStr) {
    var rgb = parseColorRgb(colorStr);
    if (!rgb) return '#FFFFFF';
    var lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
    return lum > 0.55 ? '#18181B' : '#FFFFFF';
  }

  function resolveHostPalette(anchorEl, fallback) {
    var out = {
      accent: fallback.accent || '#4A2559',
      bg: fallback.bg || '#FFFFFF',
      text: fallback.text || '#1F1124',
      btnText: fallback.btnText || '',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
    };

    if (fallback.themeMode !== 'match-host' && fallback.accent !== 'auto') {
      if (!out.btnText) out.btnText = getContrastColor(out.accent);
      return out;
    }

    try {
      var rootStyle = getComputedStyle(document.documentElement);
      var bodyStyle = getComputedStyle(document.body || document.documentElement);
      if (bodyStyle && bodyStyle.fontFamily) out.fontFamily = bodyStyle.fontFamily;

      var curr = anchorEl;
      var foundBg = null;
      while (curr && curr !== document) {
        var cs = getComputedStyle(curr);
        if (parseColorRgb(cs.backgroundColor)) {
          foundBg = cs.backgroundColor;
          break;
        }
        curr = curr.parentElement;
      }
      if (!foundBg && bodyStyle && parseColorRgb(bodyStyle.backgroundColor)) {
        foundBg = bodyStyle.backgroundColor;
      }
      if (foundBg) out.bg = foundBg;

      var hostText = (anchorEl ? getComputedStyle(anchorEl).color : null) || (bodyStyle ? bodyStyle.color : null);
      out.text = parseColorRgb(hostText) ? hostText : getContrastColor(out.bg);

      var anchorBg = anchorEl ? getComputedStyle(anchorEl).backgroundColor : null;
      if (anchorEl && anchorEl.tagName === 'BUTTON' && parseColorRgb(anchorBg)) {
        out.accent = anchorBg;
        var anchorTxt = getComputedStyle(anchorEl).color;
        if (parseColorRgb(anchorTxt)) out.btnText = anchorTxt;
      } else {
        var varNames = ['--primary', '--accent', '--brand', '--color-primary', '--brand-color'];
        for (var i = 0; i < varNames.length; i++) {
          var v = rootStyle.getPropertyValue(varNames[i]).trim();
          if (v && (v.charAt(0) === '#' || v.indexOf('rgb') === 0)) {
            out.accent = v;
            break;
          }
        }
      }
    } catch (e) {}

    if (!out.btnText) out.btnText = getContrastColor(out.accent);
    return out;
  }

  window.TownCrier.subscribe = async function(options) {
    if (!options || !options.email) throw new Error('Email address is required');
    var hint = checkEmailHint(options.email);
    if (hint && hint.type === 'disposable') throw new Error(hint.message);

    var endpoint = options.endpoint || (defaultBackend + '/api/public/town-crier/subscribe');
    var mergedMeta = Object.assign({}, collectUtmAndReferrer(), options.metadata || {});

    var res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + (options.apiKey || '')
      },
      body: JSON.stringify({
        email: options.email,
        name: options.name || undefined,
        cadence: options.cadence || 'weekly',
        tags: options.tags || undefined,
        gongId: options.gongId || options.gong || undefined,
        campaignId: options.campaignId || undefined,
        captureSessionToken: options.captureSessionToken || undefined,
        _hp: options._hp || undefined,
        metadata: Object.keys(mergedMeta).length ? mergedMeta : undefined
      })
    });
    var data = await res.json().catch(function() { return {}; });
    if (!res.ok) throw new Error(data.error || 'Subscription failed');
    clearClientSessionToken(options.gongId || options.gong || options.apiKey);
    return data;
  };

  window.TownCrier.capturePartial = async function(options) {
    if (!options || !options.email || !isValidEmail(options.email)) return;
    if (!options.apiKey && !options.captureEndpoint) return;
    var endpoint = options.captureEndpoint || (defaultBackend + '/api/public/town-crier/capture-partial');
    var mergedMeta = Object.assign({}, collectUtmAndReferrer(), options.metadata || {});
    try {
      await fetch(endpoint, {
        method: 'POST',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': 'Bearer ' + (options.apiKey || '')
        },
        body: JSON.stringify({
          email: options.email,
          gongId: options.gongId || options.gong || undefined,
          clientToken: options.clientToken,
          _hp: options._hp || undefined,
          partialData: Object.assign({}, mergedMeta, {
            name: options.name || undefined,
            cadence: options.cadence || undefined
          })
        })
      });
    } catch (e) {}
  };

  function resolveSchema(schemaAttr, fieldsAttr) {
    var list = null;
    if (schemaAttr) {
      try {
        var parsed = JSON.parse(schemaAttr);
        if (Array.isArray(parsed) && parsed.length > 0) list = parsed;
      } catch (e) {}
    }

    if (!list) {
      var raw = (fieldsAttr || 'name,email,cadence').split(',').map(function(s) { return s.trim().toLowerCase(); }).filter(Boolean);
      if (raw.indexOf('email') === -1) raw.unshift('email');

      var presets = {
        email: { name: 'email', type: 'email', label: 'Email Address', placeholder: 'you@company.com', required: true },
        name: { name: 'name', type: 'text', label: 'Full Name', placeholder: 'Your full name' },
        company: { name: 'company', type: 'text', label: 'Company', placeholder: 'Company / Organization' },
        phone: { name: 'phone', type: 'tel', label: 'Phone Number', placeholder: '+1 (555) 000-0000' },
        cadence: { name: 'cadence', type: 'cadence', label: 'Delivery Cadence' },
        developer: {
          name: 'isDeveloper',
          type: 'boolean',
          label: 'Are you a developer?',
          followUp: { name: 'githubUrl', type: 'url', label: 'GitHub / Portfolio URL', placeholder: 'https://github.com/username' }
        }
      };

      list = raw.map(function(token) {
        return presets[token] || { name: token, type: 'text', label: token.charAt(0).toUpperCase() + token.slice(1), placeholder: 'Enter ' + token };
      });
    }

    var emailFields = list.filter(function(f) { return f.name === 'email' || f.type === 'email'; });
    var otherFields = list.filter(function(f) { return f.name !== 'email' && f.type !== 'email'; });
    if (emailFields.length === 0) {
      emailFields.push({ name: 'email', type: 'email', label: 'Email Address', placeholder: 'you@company.com', required: true });
    }
    return emailFields.concat(otherFields);
  }

  function renderFieldHtml(field, accent) {
    var safeName = escapeHtml(field.name);
    var safeLabel = escapeHtml(field.label || field.name);
    var safePlaceholder = escapeHtml(field.placeholder || safeLabel);
    var reqAttr = field.required ? 'required' : '';

    if (field.type === 'cadence') {
      return '<div class="tc-field-wrap">' +
        '<span class="tc-cadence-label">' + safeLabel + '</span>' +
        '<div class="tc-pills">' +
          '<button type="button" class="tc-pill" data-cadence="daily">Daily</button>' +
          '<button type="button" class="tc-pill active" data-cadence="weekly">Weekly</button>' +
          '<button type="button" class="tc-pill" data-cadence="monthly">Monthly</button>' +
        '</div>' +
      '</div>';
    }

    if (field.type === 'boolean') {
      var followUpHtml = '';
      if (field.followUp) {
        var fName = escapeHtml(field.followUp.name);
        var fType = escapeHtml(field.followUp.type || 'text');
        var fPlaceholder = escapeHtml(field.followUp.placeholder || field.followUp.label || fName);
        followUpHtml = '<div class="tc-bool-expand" data-expand-for="' + safeName + '">' +
          '<input type="' + fType + '" class="tc-input tc-dynamic-input" data-field-name="' + fName + '" placeholder="' + fPlaceholder + '" />' +
        '</div>';
      }

      return '<label class="tc-bool-toggle">' +
        '<span>' + safeLabel + '</span>' +
        '<input type="checkbox" class="tc-dynamic-bool" data-field-name="' + safeName + '" style="cursor:pointer;width:16px;height:16px;accent-color:' + escapeHtml(accent) + ';" />' +
      '</label>' + followUpHtml;
    }

    if (field.type === 'select' && Array.isArray(field.options)) {
      var optsHtml = field.options.map(function(opt) {
        var safeOpt = escapeHtml(opt);
        return '<option value="' + safeOpt + '">' + safeOpt + '</option>';
      }).join('');
      return '<select class="tc-input tc-dynamic-input" data-field-name="' + safeName + '" ' + reqAttr + '>' +
        '<option value="">-- Select ' + safeLabel + ' --</option>' + optsHtml +
      '</select>';
    }

    var safeType = escapeHtml(field.type || 'text');
    return '<input type="' + safeType + '" class="tc-input tc-dynamic-input" data-field-name="' + safeName + '" placeholder="' + safePlaceholder + '" ' + reqAttr + ' />';
  }

  function wireEmailHelperAndCapture(shadow, options) {
    var emailInp = shadow.querySelector('input[data-field-name="email"]');
    var typoBox = shadow.querySelector('#tc-typo-hint');
    var hpInp = shadow.querySelector('#tc-hp-trap');
    var clientToken = getClientSessionToken(options.gongId || options.apiKey);
    var partialTimer = null;

    function collectPartialState() {
      var nameInp = shadow.querySelector('input[data-field-name="name"]');
      var meta = {};
      shadow.querySelectorAll('.tc-dynamic-input').forEach(function(inp) {
        var fName = inp.getAttribute('data-field-name');
        var val = (inp.value || '').trim();
        if (val && fName !== 'email' && fName !== 'name') meta[fName] = val;
      });
      return {
        apiKey: options.apiKey,
        gongId: options.gongId,
        clientToken: clientToken,
        email: emailInp ? emailInp.value.trim() : '',
        name: nameInp ? nameInp.value.trim() : undefined,
        cadence: options.getCadence ? options.getCadence() : 'weekly',
        _hp: hpInp ? hpInp.value : undefined,
        metadata: meta
      };
    }

    function sendPartialNow() {
      var state = collectPartialState();
      if (isValidEmail(state.email)) window.TownCrier.capturePartial(state);
    }

    if (emailInp) {
      emailInp.addEventListener('blur', function() {
        var hint = checkEmailHint(emailInp.value);
        if (typoBox) {
          if (hint && hint.type === 'typo') {
            typoBox.innerHTML = 'Did you mean <button type="button" id="tc-fix-typo" style="background:none;border:none;color:inherit;text-decoration:underline;font-weight:800;cursor:pointer;padding:0;">' + escapeHtml(hint.suggested) + '</button>?';
            typoBox.style.display = 'block';
            var fixBtn = shadow.querySelector('#tc-fix-typo');
            if (fixBtn) {
              fixBtn.onclick = function() {
                emailInp.value = hint.suggested;
                typoBox.style.display = 'none';
                sendPartialNow();
              };
            }
          } else {
            typoBox.style.display = 'none';
          }
        }
        sendPartialNow();
      });
    }

    shadow.querySelectorAll('.tc-dynamic-input, .tc-dynamic-bool').forEach(function(el) {
      if (el === emailInp) return;
      el.addEventListener('change', function() {
        if (partialTimer) clearTimeout(partialTimer);
        partialTimer = setTimeout(sendPartialNow, 600);
      });
    });

    return { clientToken: clientToken, sendPartialNow: sendPartialNow };
  }

  async function hydrateReaderCount(apiKey, gongId, targetEl, prefixText, endpoint) {
    if (!apiKey && !gongId && !endpoint) return;
    try {
      var res;
      if (!apiKey && endpoint && endpoint.indexOf('/') === 0) {
        var proxyCountUrl = endpoint + (endpoint.indexOf('?') === -1 ? '?' : '&') + 'action=count' + (gongId ? '&gong=' + encodeURIComponent(gongId) : '');
        res = await fetch(proxyCountUrl);
      } else {
        var target = encodeURIComponent((apiKey && apiKey.indexOf('midas_pk_') === 0) ? apiKey : (gongId || 'default'));
        res = await fetch(defaultBackend + '/api/public/town-crier/gongs/' + target + '/count', {
          headers: apiKey ? { 'Authorization': 'Bearer ' + apiKey } : {}
        });
      }
      if (!res.ok) return;
      var data = await res.json();
      if (data && data.roundedLabel && targetEl) {
        targetEl.innerText = (prefixText || '') + data.roundedLabel;
        targetEl.style.display = 'inline-block';
      }
    } catch (e) {}
  }

  window.TownCrier.openModal = async function(options) {
    options = options || {};
    var existingBackdrop = document.getElementById('tc-modal-backdrop');
    if (existingBackdrop && existingBackdrop.parentNode) {
      existingBackdrop.parentNode.removeChild(existingBackdrop);
    }

    var key = options.apiKey || options.key || '';
    var gongId = options.gongId || options.gong || '';
    var remoteCfg = await fetchRemoteGongConfig(key, gongId, options.endpoint);

    var endpoint = options.endpoint || (defaultBackend + '/api/public/town-crier/subscribe');
    var headline = escapeHtml(options.headline || (remoteCfg && remoteCfg.headline) || 'Join Our Newsletter');
    var subheadline = escapeHtml(options.subheadline || (remoteCfg && remoteCfg.subheadline) || 'Get high-signal insights and product updates delivered to your inbox.');
    var consentText = escapeHtml(options.consentText || (remoteCfg && remoteCfg.consentText) || "By subscribing, you agree to receive email updates. You can unsubscribe at any time.");
    var radius = options.radius || '20px';
    var btnText = escapeHtml(options.buttonText || (remoteCfg && remoteCfg.buttonText) || 'Subscribe');
    var redirectUrl = options.redirectUrl || '';
    var tags = Array.isArray(options.tags) ? options.tags : (options.tags ? String(options.tags).split(',').map(function(s) { return s.trim(); }).filter(Boolean) : ['modal_embed']);
    var showBranding = options.showBranding !== undefined ? options.showBranding !== false : (remoteCfg ? remoteCfg.showMidasBranding !== false : true);
    var showCount = Boolean(options.showCount);

    var palette = resolveHostPalette(options.anchorEl || document.body, {
      themeMode: options.themeMode || (remoteCfg && remoteCfg.themeMode) || 'custom',
      accent: options.accent || (remoteCfg && remoteCfg.accentColor) || '#4A2559',
      bg: options.bg || (remoteCfg && remoteCfg.bgColor) || '#FFFFFF',
      text: options.text || (remoteCfg && remoteCfg.textColor) || '#1F1124',
      btnText: options.buttonTextColor || (remoteCfg && remoteCfg.buttonTextColor) || ''
    });

    var schema = Array.isArray(options.schema) && options.schema.length > 0
      ? resolveSchema(JSON.stringify(options.schema), null)
      : resolveSchema(null, Array.isArray(options.fields) ? options.fields.join(',') : (options.fields || 'email,name,cadence'));

    var emailField = schema[0];
    var step2Fields = schema.slice(1);
    var effectiveProgressive = options.progressiveSteps !== undefined ? Boolean(options.progressiveSteps) : true;
    var useProgressiveSteps = effectiveProgressive && step2Fields.length > 0;

    sendBeaconMetric(key, gongId, endpoint, 'modal_open');
    if (typeof options.onOpen === 'function') options.onOpen();

    var backdrop = document.createElement('div');
    backdrop.id = 'tc-modal-backdrop';
    backdrop.style.cssText = 'position:fixed;inset:0;background:rgba(31,17,36,0.72);backdrop-filter:blur(6px);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';

    var host = document.createElement('div');
    var shadow = host.attachShadow({ mode: 'open' });

    var css = \`
      * { box-sizing: border-box; font-family: \${palette.fontFamily}; }
      .tc-card { background: \${palette.bg}; border-radius: \${radius}; padding: 32px; max-width: 440px; width: 100%; box-shadow: 0 25px 50px -12px rgba(31,17,36,0.35); border: 1px solid rgba(212,175,55,0.45); position: relative; color: \${palette.text}; max-height: 90vh; overflow-y: auto; }
      .tc-close { position: absolute; top: 16px; right: 16px; background: transparent; border: none; color: \${palette.text}; opacity: 0.6; font-size: 16px; cursor: pointer; padding: 4px; }
      .tc-count-badge { display: none; font-size: 11px; font-weight: 800; padding: 3px 9px; border-radius: 999px; background: rgba(212,175,55,0.16); color: \${palette.accent}; margin-bottom: 8px; }
      .tc-head { font-size: 18px; font-weight: 900; margin: 0 0 4px 0; letter-spacing: -0.02em; }
      .tc-sub { font-size: 13px; opacity: 0.78; margin: 0 0 18px 0; line-height: 1.45; }
      .tc-input { width: 100%; padding: 10px 14px; border-radius: 10px; border: 1px solid rgba(128,128,140,0.35); font-size: 13px; outline: none; margin-bottom: 10px; background: rgba(255,255,255,0.94); color: #18181b; }
      .tc-input:focus { border-color: \${palette.accent}; }
      .tc-btn { width: 100%; padding: 11px; border-radius: 10px; border: 1px solid rgba(212,175,55,0.4); background: \${palette.accent}; color: \${palette.btnText}; font-size: 13px; font-weight: 700; cursor: pointer; transition: opacity 0.15s; margin-top: 4px; }
      .tc-btn:hover { opacity: 0.92; }
      .tc-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .tc-field-wrap { margin-bottom: 12px; }
      .tc-cadence-label { font-size: 11px; font-weight: 700; text-transform: uppercase; margin-bottom: 6px; opacity: 0.72; display: block; }
      .tc-pills { display: flex; gap: 6px; }
      .tc-pill { flex: 1; padding: 6px; border-radius: 8px; border: 1px solid rgba(128,128,140,0.35); background: #fff; font-size: 11px; font-weight: 600; cursor: pointer; color: #18181b; }
      .tc-pill.active { border-color: \${palette.accent}; background: \${palette.accent}; color: \${palette.btnText}; font-weight: 700; }
      .tc-bool-toggle { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; background: rgba(128,128,140,0.1); border-radius: 10px; margin-bottom: 10px; cursor: pointer; font-size: 12px; font-weight: 600; user-select: none; }
      .tc-bool-expand { max-height: 0; overflow: hidden; transition: max-height 0.25s ease-out; }
      .tc-bool-expand.open { max-height: 80px; }
      .tc-typo { display: none; font-size: 11px; color: #9a3412; background: #fff7ed; border: 1px solid #fed7aa; padding: 6px 10px; border-radius: 8px; margin-bottom: 10px; }
      .tc-error { display: none; padding: 10px 12px; background: #fff1f2; border: 1px solid #fecdd3; border-radius: 10px; color: #9f1239; font-size: 12px; font-weight: 600; margin-top: 10px; }
      .tc-success { display: none; padding: 14px; background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; text-align: center; color: #065f46; font-size: 13px; font-weight: 700; margin-top: 10px; }
      .tc-consent { font-size: 11px; opacity: 0.74; margin-bottom: 10px; line-height: 1.45; }
      .tc-powered { margin-top: 14px; text-align: center; font-size: 10px; opacity: 0.65; }
      .tc-powered a { color: inherit; text-decoration: none; font-weight: 700; }
    \`;

    var step1Html = renderFieldHtml(emailField, palette.accent) + '<div class="tc-typo" id="tc-typo-hint"></div>';
    var step2Html = step2Fields.map(function(f) { return renderFieldHtml(f, palette.accent); }).join('');

    shadow.innerHTML = \`
      <style>\${css}</style>
      <div class="tc-card">
        <button class="tc-close" id="close-btn" aria-label="Close">✕</button>
        <div class="tc-count-badge" id="tc-count-pill"></div>
        <div class="tc-head">\${headline}</div>
        <div class="tc-sub">\${subheadline}</div>
        <form id="tc-form">
          <input type="text" id="tc-hp-trap" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;opacity:0;height:0;width:0;" />
          <div id="tc-step-1">\${step1Html}</div>
          <div id="tc-step-2" style="\${useProgressiveSteps ? 'display:none;' : ''}">\${step2Html}</div>
          <div class="tc-consent" id="tc-consent">\${consentText}</div>
          \${useProgressiveSteps
            ? '<button type="button" class="tc-btn" id="btn-continue">Continue →</button><button type="submit" class="tc-btn" id="btn-submit" style="display:none;">' + btnText + '</button>'
            : '<button type="submit" class="tc-btn" id="btn-submit">' + btnText + '</button>'
          }
        </form>
        <div class="tc-error" id="box-error"></div>
        <div class="tc-success" id="box-success">✓ Thank you for subscribing!</div>
        \${showBranding ? '<div class="tc-powered">Powered by <a href="' + escapeHtml(defaultBackend) + '/?ref=' + escapeHtml(gongId || 'modal') + '" target="_blank" rel="noopener">MIDAS</a></div>' : ''}
      </div>
    \`;

    backdrop.appendChild(host);
    document.body.appendChild(backdrop);
    document.body.style.overflow = 'hidden';

    if (showCount) hydrateReaderCount(key, gongId, shadow.querySelector('#tc-count-pill'), '', endpoint);

    var chosenCadence = (remoteCfg && remoteCfg.cadence) || 'weekly';
    shadow.querySelectorAll('.tc-pill').forEach(function(p) {
      p.onclick = function() {
        shadow.querySelectorAll('.tc-pill').forEach(function(x) { x.classList.remove('active'); });
        p.classList.add('active');
        chosenCadence = p.getAttribute('data-cadence') || 'weekly';
      };
    });

    shadow.querySelectorAll('.tc-dynamic-bool').forEach(function(chk) {
      var fName = chk.getAttribute('data-field-name');
      var expandBox = shadow.querySelector('[data-expand-for="' + fName + '"]');
      if (expandBox) {
        chk.onchange = function() {
          if (chk.checked) expandBox.classList.add('open');
          else expandBox.classList.remove('open');
        };
      }
    });

    var helper = wireEmailHelperAndCapture(shadow, {
      apiKey: key,
      endpoint: options.endpoint,
      gongId: gongId,
      getCadence: function() { return chosenCadence; }
    });

    var errBox = shadow.querySelector('#box-error');
    var continueBtn = shadow.querySelector('#btn-continue');
    var submitBtn = shadow.querySelector('#btn-submit');
    var step2El = shadow.querySelector('#tc-step-2');

    if (continueBtn) {
      continueBtn.onclick = function() {
        errBox.style.display = 'none';
        var emailVal = (shadow.querySelector('input[data-field-name="email"]') || {}).value || '';
        if (!isValidEmail(emailVal)) {
          errBox.innerText = 'Please enter a valid email address.';
          errBox.style.display = 'block';
          return;
        }
        var hint = checkEmailHint(emailVal);
        if (hint && hint.type === 'disposable') {
          errBox.innerText = hint.message;
          errBox.style.display = 'block';
          return;
        }
        helper.sendPartialNow();
        if (step2El) step2El.style.display = 'block';
        continueBtn.style.display = 'none';
        if (submitBtn) submitBtn.style.display = 'block';
        if (typeof options.onStepChange === 'function') options.onStepChange(2);
      };
    }

    function pageHideHandler() { helper.sendPartialNow(); }
    window.addEventListener('pagehide', pageHideHandler);

    function escHandler(e) { if (e.key === 'Escape') closeModal(); }
    function closeModal() {
      document.removeEventListener('keydown', escHandler);
      window.removeEventListener('pagehide', pageHideHandler);
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      document.body.style.overflow = '';
      if (typeof options.onClose === 'function') options.onClose();
    }

    document.addEventListener('keydown', escHandler);
    shadow.querySelector('#close-btn').onclick = closeModal;
    backdrop.onclick = function(e) { if (e.target === backdrop) closeModal(); };

    var form = shadow.querySelector('#tc-form');
    var firstEmail = shadow.querySelector('input[type="email"]');
    if (firstEmail) firstEmail.focus();

    form.onsubmit = async function(e) {
      e.preventDefault();
      errBox.style.display = 'none';
      submitBtn.disabled = true;
      submitBtn.innerText = 'Subscribing...';

      var emailVal = '';
      var nameVal = undefined;
      var meta = {};

      shadow.querySelectorAll('.tc-dynamic-input').forEach(function(inp) {
        var fName = inp.getAttribute('data-field-name');
        var val = (inp.value || '').trim();
        if (!val) return;
        if (fName === 'email') emailVal = val;
        else if (fName === 'name') nameVal = val;
        else meta[fName] = val;
      });

      shadow.querySelectorAll('.tc-dynamic-bool').forEach(function(chk) {
        meta[chk.getAttribute('data-field-name')] = Boolean(chk.checked);
      });

      var hpEl = shadow.querySelector('#tc-hp-trap');

      try {
        var resData = await window.TownCrier.subscribe({
          endpoint: endpoint,
          apiKey: key,
          email: emailVal,
          name: nameVal,
          cadence: chosenCadence,
          gongId: gongId || undefined,
          captureSessionToken: helper.clientToken,
          _hp: hpEl ? hpEl.value : undefined,
          metadata: Object.keys(meta).length ? meta : undefined,
          tags: tags
        });
        form.style.display = 'none';
        shadow.querySelector('#box-success').style.display = 'block';
        if (typeof options.onSuccess === 'function') options.onSuccess(resData);
        if (redirectUrl) {
          setTimeout(function() { window.location.href = redirectUrl; }, 650);
        } else {
          setTimeout(closeModal, 1800);
        }
      } catch (err) {
        errBox.innerText = err.message || 'Subscription failed. Please try again.';
        errBox.style.display = 'block';
        submitBtn.disabled = false;
        submitBtn.innerText = btnText;
        if (typeof options.onError === 'function') options.onError(err);
      }
    };
  };

  document.addEventListener('click', function(e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-town-crier-modal]') : null;
    if (!btn) return;
    e.preventDefault();

    var gongIdentifier = btn.getAttribute('data-gong') || btn.getAttribute('data-gong-id') || btn.getAttribute('data-gong-slug') || '';
    var schema = resolveSchema(btn.getAttribute('data-schema'), btn.getAttribute('data-fields') || 'email,name,cadence');
    var rawTags = btn.getAttribute('data-tags');

    window.TownCrier.openModal({
      anchorEl: btn,
      endpoint: btn.getAttribute('data-endpoint') || undefined,
      apiKey: btn.getAttribute('data-key') || '',
      gongId: gongIdentifier,
      schema: schema,
      themeMode: btn.getAttribute('data-theme-mode') || undefined,
      headline: btn.getAttribute('data-headline') || undefined,
      subheadline: btn.getAttribute('data-subheadline') || undefined,
      accent: btn.getAttribute('data-accent') || undefined,
      bg: btn.getAttribute('data-bg') || undefined,
      text: btn.getAttribute('data-text') || undefined,
      buttonTextColor: btn.getAttribute('data-btn-text') || undefined,
      radius: btn.getAttribute('data-radius') || undefined,
      buttonText: btn.getAttribute('data-button') || undefined,
      redirectUrl: btn.getAttribute('data-redirect-url') || '',
      progressiveSteps: btn.hasAttribute('data-progressive-steps') ? btn.getAttribute('data-progressive-steps') === 'true' : undefined,
      showBranding: btn.hasAttribute('data-branding') ? btn.getAttribute('data-branding') !== 'false' : undefined,
      showCount: btn.getAttribute('data-show-count') === 'true',
      tags: rawTags ? rawTags.split(',').map(function(s) { return s.trim(); }).filter(Boolean) : undefined
    });
  });

  function initInlineWidgets() {
    document.querySelectorAll('[data-town-crier-count]').forEach(function(el) {
      if (el.getAttribute('data-tc-count-ready')) return;
      el.setAttribute('data-tc-count-ready', 'true');
      hydrateReaderCount(
        el.getAttribute('data-key') || '',
        el.getAttribute('data-gong') || '',
        el,
        el.getAttribute('data-prefix') || ''
      );
    });

    document.querySelectorAll('[data-town-crier-embed], [data-town-crier-widget]').forEach(async function(el) {
      if (el.getAttribute('data-tc-ready')) return;
      el.setAttribute('data-tc-ready', 'true');

      var key = el.getAttribute('data-key') || '';
      var gongId = el.getAttribute('data-gong') || el.getAttribute('data-gong-id') || '';
      var inlineEndpoint = el.getAttribute('data-endpoint') || undefined;
      var remoteCfg = await fetchRemoteGongConfig(key, gongId, inlineEndpoint);

      var endpoint = el.getAttribute('data-endpoint') || (defaultBackend + '/api/public/town-crier/subscribe');
      var radius = el.getAttribute('data-radius') || '14px';
      var layout = el.getAttribute('data-layout') || el.getAttribute('data-theme') || 'card';
      var btnText = escapeHtml(el.getAttribute('data-button') || (remoteCfg && remoteCfg.buttonText) || 'Subscribe');
      var headline = escapeHtml(el.getAttribute('data-headline') || (remoteCfg && remoteCfg.headline) || 'Join our newsletter');
      var subheadline = escapeHtml(el.getAttribute('data-subheadline') || (remoteCfg && remoteCfg.subheadline) || 'Get updates in your inbox.');
      var consentText = escapeHtml(el.getAttribute('data-consent') || (remoteCfg && remoteCfg.consentText) || "By subscribing, you agree to receive email updates. You can unsubscribe at any time.");
      var redirectUrl = el.getAttribute('data-redirect-url') || '';
      var rawTags = el.getAttribute('data-tags');
      var tags = rawTags ? rawTags.split(',').map(function(s) { return s.trim(); }).filter(Boolean) : ['embed_inline'];
      var showBranding = el.hasAttribute('data-branding') ? el.getAttribute('data-branding') !== 'false' : (remoteCfg ? remoteCfg.showMidasBranding !== false : true);
      var showCount = el.getAttribute('data-show-count') === 'true';

      var palette = resolveHostPalette(el, {
        themeMode: el.getAttribute('data-theme-mode') || (remoteCfg && remoteCfg.themeMode) || 'custom',
        accent: el.getAttribute('data-accent') || (remoteCfg && remoteCfg.accentColor) || '#4A2559',
        bg: el.getAttribute('data-bg') || (remoteCfg && remoteCfg.bgColor) || '#FFFFFF',
        text: el.getAttribute('data-text') || (remoteCfg && remoteCfg.textColor) || '#1F1124',
        btnText: el.getAttribute('data-btn-text') || (remoteCfg && remoteCfg.buttonTextColor) || ''
      });

      var schema = resolveSchema(el.getAttribute('data-schema'), el.getAttribute('data-fields') || 'email');
      var shadow = el.attachShadow({ mode: 'open' });
      var isHorizontal = layout === 'horizontal';

      var css = \`
        * { box-sizing: border-box; font-family: \${palette.fontFamily}; }
        .tc-embed-box { width: 100%; max-width: \${isHorizontal ? '100%' : '440px'}; background: \${isHorizontal ? 'transparent' : palette.bg}; color: \${palette.text}; border-radius: \${radius}; padding: \${isHorizontal ? '0' : '24px'}; \${isHorizontal ? '' : 'box-shadow: 0 4px 20px -2px rgba(31,17,36,0.08); border: 1px solid rgba(212,175,55,0.4);'} }
        .tc-count-badge { display: none; font-size: 11px; font-weight: 800; padding: 3px 9px; border-radius: 999px; background: rgba(212,175,55,0.16); color: \${palette.accent}; margin-bottom: 8px; }
        .tc-form-col { display: flex; flex-direction: column; gap: 8px; }
        .tc-form-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: stretch; }
        .tc-input { width: 100%; padding: 10px 14px; border-radius: 10px; border: 1px solid rgba(128,128,140,0.35); font-size: 13px; outline: none; background: #fff; color: #18181b; }
        .tc-form-row .tc-input { flex: 1 1 170px; width: auto; min-width: 0; }
        .tc-btn-sub { padding: 10px 18px; border-radius: 10px; border: 1px solid rgba(212,175,55,0.4); background: \${palette.accent}; color: \${palette.btnText}; font-size: 13px; font-weight: 700; cursor: pointer; white-space: nowrap; }
        .tc-field-wrap { margin-bottom: 4px; width: 100%; }
        .tc-cadence-label { font-size: 11px; font-weight: 700; text-transform: uppercase; margin-bottom: 6px; opacity: 0.72; display: block; }
        .tc-pills { display: flex; gap: 6px; margin-bottom: 4px; }
        .tc-pill { flex: 1; padding: 6px; border-radius: 8px; border: 1px solid rgba(128,128,140,0.35); background: #fff; font-size: 11px; font-weight: 600; cursor: pointer; color: #18181b; }
        .tc-pill.active { border-color: \${palette.accent}; background: \${palette.accent}; color: \${palette.btnText}; font-weight: 700; }
        .tc-bool-toggle { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; background: rgba(128,128,140,0.1); border-radius: 10px; cursor: pointer; font-size: 12px; font-weight: 600; }
        .tc-bool-expand { max-height: 0; overflow: hidden; transition: max-height 0.25s ease-out; }
        .tc-bool-expand.open { max-height: 80px; }
        .tc-typo { display: none; font-size: 11px; color: #9a3412; background: #fff7ed; border: 1px solid #fed7aa; padding: 6px 10px; border-radius: 8px; width: 100%; }
        .tc-error { display: none; padding: 8px 10px; background: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; color: #9f1239; font-size: 11px; font-weight: 600; margin-top: 6px; }
        .tc-consent { font-size: 11px; opacity: 0.74; margin: 2px 0 6px 0; line-height: 1.45; width: 100%; }
        .tc-powered { margin-top: 10px; font-size: 10px; opacity: 0.65; }
        .tc-powered a { color: inherit; text-decoration: none; font-weight: 700; }
      \`;

      var fieldsMarkup = schema.map(function(f, idx) {
        return renderFieldHtml(f, palette.accent) + (idx === 0 ? '<div class="tc-typo" id="tc-typo-hint"></div>' : '');
      }).join('');

      shadow.innerHTML = \`
        <style>\${css}</style>
        <div class="tc-embed-box">
          <div class="tc-count-badge" id="tc-count-pill"></div>
          \${isHorizontal ? '' : '<h4 style="margin:0 0 4px 0;font-size:15px;font-weight:900;">' + headline + '</h4><p style="margin:0 0 14px 0;font-size:12px;opacity:0.78;">' + subheadline + '</p>'}
          <form class="\${isHorizontal ? 'tc-form-row' : 'tc-form-col'}" id="tc-form">
            <input type="text" id="tc-hp-trap" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px;opacity:0;height:0;width:0;" />
            \${fieldsMarkup}
            <div class="tc-consent">\${consentText}</div>
            <button type="submit" class="tc-btn-sub">\${btnText}</button>
          </form>
          <div class="tc-error" id="tc-err"></div>
          <p id="tc-ok" style="display:none;color:#059669;font-size:12px;font-weight:700;margin-top:8px;">✓ You are subscribed!</p>
          \${showBranding ? '<div class="tc-powered">Powered by <a href="' + escapeHtml(defaultBackend) + '/?ref=' + escapeHtml(gongId || 'embed') + '" target="_blank" rel="noopener">MIDAS</a></div>' : ''}
        </div>
      \`;

      if (showCount) hydrateReaderCount(key, gongId, shadow.querySelector('#tc-count-pill'), '', inlineEndpoint);

      try {
        var impKey = 'midas_imp_' + (gongId || key || 'default');
        if (!sessionStorage.getItem(impKey) && window.IntersectionObserver) {
          var obs = new IntersectionObserver(function(entries) {
            if (entries[0] && entries[0].isIntersecting) {
              sessionStorage.setItem(impKey, '1');
              sendBeaconMetric(key, gongId, inlineEndpoint, 'impression');
              obs.disconnect();
            }
          }, { threshold: 0.25 });
          obs.observe(el);
        }
      } catch (e) {}

      var chosenCadence = (remoteCfg && remoteCfg.cadence) || 'weekly';
      shadow.querySelectorAll('.tc-pill').forEach(function(p) {
        p.onclick = function() {
          shadow.querySelectorAll('.tc-pill').forEach(function(x) { x.classList.remove('active'); });
          p.classList.add('active');
          chosenCadence = p.getAttribute('data-cadence') || 'weekly';
        };
      });

      shadow.querySelectorAll('.tc-dynamic-bool').forEach(function(chk) {
        var fName = chk.getAttribute('data-field-name');
        var expandBox = shadow.querySelector('[data-expand-for="' + fName + '"]');
        if (expandBox) {
          chk.onchange = function() {
            if (chk.checked) expandBox.classList.add('open');
            else expandBox.classList.remove('open');
          };
        }
      });

      var helper = wireEmailHelperAndCapture(shadow, {
        apiKey: key,
        endpoint: inlineEndpoint,
        gongId: gongId,
        getCadence: function() { return chosenCadence; }
      });

      var form = shadow.querySelector('#tc-form');
      var errEl = shadow.querySelector('#tc-err');
      form.onsubmit = async function(e) {
        e.preventDefault();
        errEl.style.display = 'none';
        var emailVal = '';
        var nameVal = undefined;
        var meta = {};

        shadow.querySelectorAll('.tc-dynamic-input').forEach(function(inp) {
          var fName = inp.getAttribute('data-field-name');
          var val = (inp.value || '').trim();
          if (!val) return;
          if (fName === 'email') emailVal = val;
          else if (fName === 'name') nameVal = val;
          else meta[fName] = val;
        });

        shadow.querySelectorAll('.tc-dynamic-bool').forEach(function(chk) {
          meta[chk.getAttribute('data-field-name')] = Boolean(chk.checked);
        });

        var hpEl = shadow.querySelector('#tc-hp-trap');

        try {
          var subRes = await window.TownCrier.subscribe({
            endpoint: endpoint,
            apiKey: key,
            email: emailVal,
            name: nameVal,
            cadence: chosenCadence,
            gongId: gongId || undefined,
            captureSessionToken: helper.clientToken,
            _hp: hpEl ? hpEl.value : undefined,
            metadata: Object.keys(meta).length ? meta : undefined,
            tags: tags
          });
          form.style.display = 'none';
          shadow.querySelector('#tc-ok').style.display = 'block';
          el.dispatchEvent(new CustomEvent('midas:success', { detail: subRes }));
          if (redirectUrl) setTimeout(function() { window.location.href = redirectUrl; }, 650);
        } catch (err) {
          errEl.innerText = err.message || 'Subscription failed';
          errEl.style.display = 'block';
          el.dispatchEvent(new CustomEvent('midas:error', { detail: err }));
        }
      };
    });
  }

  function sendBeaconMetric(apiKey, gongId, endpoint, type) {
    if (!apiKey && !gongId && !endpoint) return;
    try {
      var url = (!apiKey && endpoint && endpoint.indexOf('/') === 0)
        ? endpoint + (endpoint.indexOf('?') === -1 ? '?' : '&') + 'action=beacon'
        : defaultBackend + '/api/public/town-crier/gongs/' + encodeURIComponent((apiKey && apiKey.indexOf('midas_pk_') === 0) ? apiKey : (gongId || 'default')) + '/beacon';
      var body = JSON.stringify({ type: type, gongId: gongId || undefined });
      if (navigator.sendBeacon) {
        var blob = new Blob([body], { type: 'application/json' });
        navigator.sendBeacon(url, blob);
      } else {
        fetch(url, {
          method: 'POST',
          keepalive: true,
          headers: Object.assign({ 'Content-Type': 'application/json' }, apiKey ? { 'Authorization': 'Bearer ' + apiKey } : {}),
          body: body
        }).catch(function() {});
      }
    } catch (e) {}
  }

  function setupSpaObserver() {
    initInlineWidgets();
    if (window.MutationObserver) {
      var observer = new MutationObserver(function(mutations) {
        for (var i = 0; i < mutations.length; i++) {
          if (mutations[i].addedNodes.length > 0) {
            initInlineWidgets();
            break;
          }
        }
      });

      function attach() {
        if (document.body) observer.observe(document.body, { childList: true, subtree: true });
        else document.addEventListener('DOMContentLoaded', function() { observer.observe(document.body, { childList: true, subtree: true }); });
      }
      attach();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupSpaObserver);
  else setupSpaObserver();
})();
  `.trim();

  res.send(script);
});

async function resolveSecretKeyUserId(authHeader: string): Promise<string | null> {
  if (!authHeader.startsWith('Bearer midas_live_') && !authHeader.startsWith('Bearer tc_live_')) return null;
  const rawKey = authHeader.replace(/^Bearer\s+/i, '').trim();
  const prefix = rawKey.startsWith('midas_live_') ? rawKey.slice(0, 19) : rawKey.slice(0, 16);
  const keyRecord = await prisma.apiKey.findFirst({ where: { keyPrefix: prefix, revokedAt: null } });
  if (!keyRecord || !verifyApiKey(rawKey, keyRecord.keyHash)) return null;
  return keyRecord.userId;
}

router.get('/gongs/:identifier/config', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization || '';
    const identifier = decodeURIComponent(req.params.identifier || '').trim();
    const pk = authHeader.startsWith('Bearer midas_pk_')
      ? authHeader.replace(/^Bearer\s+/i, '').trim()
      : identifier.startsWith('midas_pk_')
      ? identifier
      : null;

    let gong: any = null;
    if (pk) {
      gong = await prisma.gong.findUnique({
        where: { publishableKey: pk },
      select: {
        slug: true,
        name: true,
        cadence: true,
        themeMode: true,
        accentColor: true,
        bgColor: true,
        textColor: true,
        buttonTextColor: true,
        headline: true,
        subheadline: true,
        buttonText: true,
        showMidasBranding: true,
        cartRecoveryEnabled: true,
        consentText: true,
      },
      });
    } else {
      const secretUserId = await resolveSecretKeyUserId(authHeader);
      if (!secretUserId) {
        return res.status(401).json({ error: 'Publishable key (midas_pk_) or secret key required' });
      }
      gong = await prisma.gong.findFirst({
        where: { userId: secretUserId, OR: [{ id: identifier }, { slug: identifier.toLowerCase() }] },
        select: {
          slug: true,
          name: true,
          cadence: true,
          themeMode: true,
          accentColor: true,
          bgColor: true,
          textColor: true,
          buttonTextColor: true,
          headline: true,
          subheadline: true,
          buttonText: true,
          showMidasBranding: true,
          cartRecoveryEnabled: true,
          consentText: true,
        },
      });
    }

    if (!gong) return res.status(404).json({ error: 'Gong configuration not found' });

    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({ ...gong, consentText: resolveConsentText(gong) });
  } catch {
    res.status(500).json({ error: 'Could not load Gong configuration' });
  }
});

router.get('/gongs/:identifier/count', async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization || '';
    const identifier = decodeURIComponent(req.params.identifier || '').trim();
    let gong: { id: string; slug: string; name: string } | null = null;

    if (authHeader.startsWith('Bearer midas_pk_')) {
      const pk = authHeader.replace(/^Bearer\s+/i, '').trim();
      gong = await prisma.gong.findUnique({ where: { publishableKey: pk }, select: { id: true, slug: true, name: true } });
    } else if (identifier.startsWith('midas_pk_')) {
      gong = await prisma.gong.findUnique({ where: { publishableKey: identifier }, select: { id: true, slug: true, name: true } });
    } else {
      const secretUserId = await resolveSecretKeyUserId(authHeader);
      if (secretUserId) {
        gong = await prisma.gong.findFirst({
          where: { userId: secretUserId, OR: [{ id: identifier }, { slug: identifier.toLowerCase() }] },
          select: { id: true, slug: true, name: true },
        });
      }
    }

    if (!gong) return res.status(404).json({ error: 'Gong publishable key not found' });

    const subscriberCount = await prisma.newsletterRecipient.count({
      where: {
        status: 'SUBSCRIBED',
        OR: [{ gongId: gong.id }, { gongSubscriptions: { some: { gongId: gong.id, status: 'SUBSCRIBED' } } }],
      },
    });

    const roundedLabel =
      subscriberCount >= 1000
        ? `${(subscriberCount / 1000).toFixed(1).replace(/\.0$/, '')}k+ readers`
        : subscriberCount >= 50
        ? `${Math.floor(subscriberCount / 10) * 10}+ readers`
        : `${subscriberCount} subscriber${subscriberCount === 1 ? '' : 's'}`;

    res.setHeader('Cache-Control', 'public, max-age=120');
    res.json({ gongSlug: gong.slug, subscriberCount, roundedLabel });
  } catch {
    res.status(500).json({ error: 'Could not resolve reader count' });
  }
});

async function incrementGongDailyMetric(gongId: string, field: 'impressions' | 'modal_opens' | 'step1_starts' | 'completions') {
  const metricDate = new Date().toISOString().split('T')[0];
  const rowId = `gmd_${gongId}_${metricDate}`;
  try {
    if (field === 'impressions') {
      await prisma.$executeRaw`
        INSERT INTO "GongMetricDaily" (id, gong_id, metric_date, impressions, updated_at)
        VALUES (${rowId}, ${gongId}, ${metricDate}, 1, NOW())
        ON CONFLICT (gong_id, metric_date) DO UPDATE SET impressions = "GongMetricDaily".impressions + 1, updated_at = NOW()
      `;
    } else if (field === 'modal_opens') {
      await prisma.$executeRaw`
        INSERT INTO "GongMetricDaily" (id, gong_id, metric_date, modal_opens, updated_at)
        VALUES (${rowId}, ${gongId}, ${metricDate}, 1, NOW())
        ON CONFLICT (gong_id, metric_date) DO UPDATE SET modal_opens = "GongMetricDaily".modal_opens + 1, updated_at = NOW()
      `;
    } else if (field === 'step1_starts') {
      await prisma.$executeRaw`
        INSERT INTO "GongMetricDaily" (id, gong_id, metric_date, step1_starts, updated_at)
        VALUES (${rowId}, ${gongId}, ${metricDate}, 1, NOW())
        ON CONFLICT (gong_id, metric_date) DO UPDATE SET step1_starts = "GongMetricDaily".step1_starts + 1, updated_at = NOW()
      `;
    } else if (field === 'completions') {
      await prisma.$executeRaw`
        INSERT INTO "GongMetricDaily" (id, gong_id, metric_date, completions, updated_at)
        VALUES (${rowId}, ${gongId}, ${metricDate}, 1, NOW())
        ON CONFLICT (gong_id, metric_date) DO UPDATE SET completions = "GongMetricDaily".completions + 1, updated_at = NOW()
      `;
    }
  } catch {}
}

router.post('/gongs/:identifier/beacon', partialCaptureLimiter, async (req: Request, res: Response) => {
  try {
    const authHeader = req.headers.authorization || '';
    const identifier = decodeURIComponent(req.params.identifier || '').trim();
    const metricType = String(req.body?.type || 'impression');
    const paramPk = identifier.startsWith('midas_pk_') ? identifier : null;
    const bearerPk = authHeader.startsWith('Bearer midas_pk_') ? authHeader.replace(/^Bearer\s+/i, '').trim() : null;
    const pk = paramPk || bearerPk;
    if (!pk || (paramPk && bearerPk && paramPk !== bearerPk)) return res.status(204).send();
    const gong = await prisma.gong.findUnique({ where: { publishableKey: pk }, select: { id: true } });

    if (!gong) return res.status(204).send();
    const field = metricType === 'modal_open' ? 'modal_opens' : 'impressions';
    safeWaitUntil(incrementGongDailyMetric(gong.id, field));
    res.status(204).send();
  } catch {
    res.status(204).send();
  }
});

router.post(
  '/capture-partial',
  partialCaptureLimiter,
  requirePublishableOrApiKey,
  async (req: Request, res: Response) => {
    const apiReq = req as ApiKeyRequest;
    const userId = apiReq.apiUser!.id;
    const payload = req.body || {};

    if (payload._hp && String(payload._hp).trim().length > 0) {
      return res.status(200).json({ success: true, status: 'IGNORED' });
    }

    try {
      let targetGongId = apiReq.apiUser?.pinnedGongId || null;

      if (!targetGongId && (payload.gongId || payload.gong)) {
        const identifier = String(payload.gongId || payload.gong).trim();
        const gong = await prisma.gong.findFirst({
          where: { userId, OR: [{ id: identifier }, { slug: identifier.toLowerCase() }] },
          select: { id: true },
        });
        targetGongId = gong?.id || null;
      }

      if (!targetGongId) {
        return res.status(400).json({ error: 'A valid gongId or publishable key is required for partial capture' });
      }

      const enrichedPartial = extractEnrichedContext(req, payload.partialData || payload.metadata);
      const result = await captureRecoveryService.capturePartial({
        userId,
        gongId: targetGongId,
        clientToken: String(payload.clientToken || crypto.randomUUID()),
        email: String(payload.email || ''),
        partialData: enrichedPartial,
      });
      safeWaitUntil(incrementGongDailyMetric(targetGongId, 'step1_starts'));

      res.status(200).json({ success: true, ...result });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Partial capture failed' });
    }
  }
);

async function executeConfirm(token: string, req: Request, res: Response) {
  try {
    const rec = await prisma.newsletterRecipient.findUnique({
      where: { confirmationToken: token },
      include: { gong: { include: { dedicatedSender: { include: { domain: true } } } } },
    });
    if (!rec) return res.status(404).send('<h2>Confirmation Link Invalid or Expired</h2>');
    if (rec.status === 'UNSUBSCRIBED' || rec.status === 'BOUNCED') {
      return res.status(410).send('<h2>This address can no longer be confirmed.</h2>');
    }

    await prisma.newsletterRecipient.update({
      where: { id: rec.id },
      data: { status: 'SUBSCRIBED', confirmedAt: new Date(), confirmationToken: null },
    });
    if (rec.gongId) {
      await prisma.gongSubscription.upsert({
        where: { gongId_recipientId: { gongId: rec.gongId, recipientId: rec.id } },
        update: { status: 'SUBSCRIBED', cadence: rec.cadence },
        create: { gongId: rec.gongId, recipientId: rec.id, cadence: rec.cadence, status: 'SUBSCRIBED' },
      });
      await sequenceService
        .enrolForGongRecipient(rec.userId, rec.gongId, rec.id)
        .catch((err) => logger.warn({ err: err?.message, gongId: rec.gongId, recipientId: rec.id }, '[SEQUENCES] Enrolment on confirmation failed'));
    }
    try {
      await consentService.recordConsent({
        userId: rec.userId,
        gongId: rec.gongId || null,
        recipientId: rec.id,
        email: rec.email,
        phone: consentService.extractPhone({ metadata: rec.metadata }),
        consentText: resolveConsentText(rec.gong),
        source: 'double_opt_in_confirmed',
        formFields: consentService.buildConsentFormFields({
          metadata: rec.metadata,
          name: rec.name,
          cadence: rec.cadence,
        }),
        ip: consentService.extractRequestIp(req),
        userAgent: consentService.extractRequestUserAgent(req),
      });
    } catch (consentErr: any) {
      logger.warn({ err: consentErr?.message, recipientId: rec.id }, '[CONSENT] Failed to record consent on confirmation');
    }
    safeWaitUntil(
      webhookDispatchService.dispatch({
        userId: rec.userId,
        event: 'magnet.completed',
        payload: {
          recipientId: rec.id,
          email: rec.email,
          name: rec.name,
          cadence: rec.cadence,
          gongId: rec.gongId || null,
          gongSlug: rec.gong?.slug || null,
          source: 'double_opt_in_confirmed',
          status: 'SUBSCRIBED',
          tags: rec.tags,
        },
      })
    );
    if (rec.gong?.welcomeEmailEnabled) {
      safeWaitUntil(dispatchWelcomeAutoresponder(rec.userId, rec.gong, rec));
    }
    res.send(`<html><body style="font-family:sans-serif;max-width:480px;margin:80px auto;text-align:center;"><h2>Subscription Confirmed!</h2><p>${escHtml(rec.email)} is now verified and subscribed.</p></body></html>`);
  } catch {
    res.status(500).send('Unable to confirm subscription.');
  }
}

router.get('/confirm/:token', async (req: Request, res: Response) => {
  try {
    // GET only renders: link scanners and prefetchers must never confirm anyone.
    const rec = await prisma.newsletterRecipient.findUnique({
      where: { confirmationToken: req.params.token },
      select: { email: true, status: true },
    });
    if (!rec) return res.status(404).send('<h2>Confirmation Link Invalid or Expired</h2>');
    if (rec.status === 'UNSUBSCRIBED' || rec.status === 'BOUNCED') {
      return res.status(410).send('<h2>This address can no longer be confirmed.</h2>');
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<html><body style="font-family:sans-serif;max-width:480px;margin:80px auto;text-align:center;"><h2>Confirm your subscription</h2><p>${escHtml(rec.email)} &mdash; click below to confirm you want to receive these emails.</p><form method="POST"><button type="submit" style="padding:12px 22px;border:0;border-radius:10px;background:#4A2559;color:#fff;font-weight:700;cursor:pointer;">Confirm subscription</button></form></body></html>`);
  } catch {
    res.status(500).send('Unable to load confirmation.');
  }
});

router.post('/confirm/:token', async (req: Request, res: Response) => {
  await executeConfirm(req.params.token, req, res);
});

router.get('/recover/:resumeToken', async (req: Request, res: Response) => {
  try {
    const { resumeToken } = req.params;

    // GET only renders: link scanners and prefetchers must never subscribe anyone.
    const outcome = await captureRecoveryService.recoverByToken(resumeToken);
    if (!outcome) {
      return res.status(404).send(`<html><body style="font-family:sans-serif;text-align:center;margin:80px auto;"><h2>Recovery Link Expired</h2></body></html>`);
    }

    const wantsHtml = (req.headers.accept || '').includes('text/html') && req.query.format !== 'json';
    if (wantsHtml) {
      const partial = (outcome.session.partialData as Record<string, any>) || {};
      const accent = escHtml(outcome.gong.accentColor || '#4A2559');
      const bg = escHtml(outcome.gong.bgColor || '#FFFFFF');
      const text = escHtml(outcome.gong.textColor || '#1F1124');
      const prefillName = escHtml(typeof partial.name === 'string' ? partial.name : '');
      const originUrl = getPublicOrigin(req);

      return res.send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<title>Finish Subscribing — ${escHtml(outcome.gong.name)}</title></head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#F3EBF6;font-family:-apple-system,sans-serif;color:${text};">
  <div style="max-width:440px;width:100%;background:${bg};border:1px solid rgba(212,175,55,0.45);border-radius:20px;padding:32px;box-shadow:0 20px 45px rgba(31,17,36,0.12);">
    <h2 style="margin:0 0 6px 0;font-size:20px;">Finish joining ${escHtml(outcome.gong.name)}</h2>
    <p style="margin:0 0 18px 0;font-size:13px;opacity:0.8;">Confirm your details below or complete signup in one click.</p>
    <script src="${escHtml(originUrl)}/api/public/town-crier/widget.js" async></script>
    <form id="tc-recover-form" style="display:flex;flex-direction:column;gap:10px;">
      <input type="email" id="rec-email" value="${escHtml(outcome.session.email)}" readonly style="padding:10px 14px;border-radius:10px;border:1px solid rgba(128,128,140,0.35);background:#f9f5fa;font-size:13px;" />
      <input type="text" id="rec-name" value="${prefillName}" placeholder="Full Name" style="padding:10px 14px;border-radius:10px;border:1px solid rgba(128,128,140,0.35);font-size:13px;" />
      <button type="submit" style="padding:11px;border-radius:10px;border:none;background:${accent};color:#fff;font-size:13px;font-weight:700;cursor:pointer;">Complete Subscription</button>
    </form>
    <p id="rec-ok" style="display:none;color:#059669;font-size:13px;font-weight:700;margin-top:12px;">✓ Subscription confirmed!</p>
    <p style="margin-top:14px;font-size:12px;text-align:center;"><button type="button" id="rec-oneclick" style="border:none;background:transparent;color:${accent};font-weight:700;cursor:pointer;font-size:12px;">Or finish in 1 click without editing &rarr;</button></p>
    <script>
      document.getElementById('rec-oneclick').onclick = async function() {
        var res = await fetch('/api/public/town-crier/recover/${encodeURIComponent(resumeToken)}/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}'
        });
        if (res.ok) {
          document.getElementById('tc-recover-form').style.display = 'none';
          document.getElementById('rec-ok').style.display = 'block';
        } else {
          alert('Could not complete subscription. Please confirm using the form.');
        }
      };
      document.getElementById('tc-recover-form').onsubmit = async function(e) {
        e.preventDefault();
        var res = await fetch('/api/public/town-crier/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ${escHtml(outcome.gong.publishableKey || '')}' },
          body: JSON.stringify({
            email: document.getElementById('rec-email').value,
            name: document.getElementById('rec-name').value || undefined,
            captureSessionToken: ${JSON.stringify(String(outcome.session.clientToken || '')).replace(/</g, '\\u003c')}
          })
        });
        if (res.ok) {
          document.getElementById('tc-recover-form').style.display = 'none';
          document.getElementById('rec-ok').style.display = 'block';
        }
      };
    </script>
  </div>
</body></html>`);
    }

    res.json({
      success: true,
      gong: { id: outcome.gong.id, slug: outcome.gong.slug, name: outcome.gong.name, publishableKey: outcome.gong.publishableKey },
      email: outcome.session.email,
      partialData: outcome.session.partialData,
      completeUrl: `/api/public/town-crier/recover/${resumeToken}/complete`,
    });
  } catch (error: any) {
    logger.error({ error: error?.message }, '[CART-RECOVERY] Token recovery failed');
    res.status(500).send('Unable to render signup recovery.');
  }
});

router.post('/recover/:resumeToken/complete', async (req: Request, res: Response) => {
  try {
    const { resumeToken } = req.params;
    const outcome = await captureRecoveryService.completeRecoveryByToken(resumeToken, {
      name: typeof req.body?.name === 'string' ? req.body.name : undefined,
    });
    if (!outcome) return res.status(404).json({ error: 'Recovery link expired' });
    if (outcome.suppressed) {
      return res.status(400).json({ error: 'This address cannot be subscribed.' });
    }
    if (outcome.completed && 'recipient' in outcome && outcome.recipient) {
      try {
        const partialData = (outcome.session.partialData as Record<string, any>) || {};
        await consentService.recordConsent({
          userId: outcome.session.userId,
          gongId: outcome.gong.id,
          recipientId: outcome.recipient.id,
          email: outcome.recipient.email,
          phone: consentService.extractPhone({ partialData, metadata: partialData }),
          consentText: resolveConsentText(outcome.gong),
          source: 'cart_recovery',
          formFields: consentService.buildConsentFormFields({
            partialData,
            name: outcome.recipient.name,
            cadence: outcome.recipient.cadence,
          }),
          ip: consentService.extractRequestIp(req),
          userAgent: consentService.extractRequestUserAgent(req),
        });
      } catch (consentErr: any) {
        logger.warn({ err: consentErr?.message, recipientId: outcome.recipient.id }, '[CONSENT] Failed to record consent on recovery completion');
      }
      if (outcome.needsConfirmation) {
        return res.json({ success: true, needsConfirmation: true });
      }
      safeWaitUntil(
        webhookDispatchService.dispatch({
          userId: outcome.session.userId,
          event: 'magnet.completed',
          payload: {
            recipientId: outcome.recipient.id,
            email: outcome.recipient.email,
            name: outcome.recipient.name,
            cadence: outcome.recipient.cadence,
            gongId: outcome.gong.id,
            gongSlug: outcome.gong.slug || null,
            source: 'cart_recovery',
            status: outcome.recipient.status,
            tags: outcome.recipient.tags,
          },
        })
      );
      safeWaitUntil(dispatchWelcomeAutoresponder(outcome.session.userId, outcome.gong, outcome.recipient));
      safeWaitUntil(incrementGongDailyMetric(outcome.gong.id, 'completions'));
      return res.json({ success: true, completed: true });
    }
    if (outcome.completed && 'alreadyCompleted' in outcome && outcome.alreadyCompleted) {
      return res.json({ success: true, completed: true, alreadyCompleted: true });
    }
    res.json({ success: true });
  } catch (error: any) {
    logger.error({ error: error?.message }, '[CART-RECOVERY] Token completion failed');
    res.status(500).json({ error: 'Unable to complete signup recovery.' });
  }
});

async function executeUnsubscribe(token: string, res: Response) {
  try {
    const recipient = await prisma.newsletterRecipient.findFirst({ where: { unsubscribeToken: token } });
    if (!recipient) return res.status(404).send('<h2>Unsubscribe Link Expired</h2>');

    if (recipient.status !== 'UNSUBSCRIBED') {
      await prisma.newsletterRecipient.update({ where: { id: recipient.id }, data: { status: 'UNSUBSCRIBED' } });
      await prisma.gongSubscription.updateMany({ where: { recipientId: recipient.id }, data: { status: 'UNSUBSCRIBED' } });
      await prisma.newsletterQueueItem.deleteMany({ where: { recipientId: recipient.id, status: 'PENDING' } });
      await sequenceService
        .cancelPendingForRecipient(recipient.id, 'unsubscribed')
        .catch((err) => logger.warn({ err: err?.message, recipientId: recipient.id }, '[SEQUENCES] Cancel pending on unsubscribe failed'));
      safeWaitUntil(
        webhookDispatchService.dispatch({
          userId: recipient.userId,
          event: 'gong.unsubscribed',
          payload: { recipientId: recipient.id, email: recipient.email, gongId: recipient.gongId },
        })
      );
    }

    res.send(`<html><body style="font-family:sans-serif;max-width:480px;margin:80px auto;text-align:center;"><h2>You Have Been Unsubscribed</h2><p>${escHtml(recipient.email)} will no longer receive broadcast newsletters.</p></body></html>`);
  } catch {
    res.status(500).send('Unsubscribe failed.');
  }
}

router.get('/recipients/unsubscribe/:token', async (req: Request, res: Response) => {
  try {
    // GET only renders: link scanners and prefetchers must never unsubscribe anyone.
    const recipient = await prisma.newsletterRecipient.findFirst({
      where: { unsubscribeToken: req.params.token },
      select: { email: true },
    });
    if (!recipient) return res.status(404).send('<h2>Unsubscribe Link Expired</h2>');
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<html><body style="font-family:sans-serif;max-width:480px;margin:80px auto;text-align:center;"><h2>Unsubscribe from these broadcasts?</h2><p>${escHtml(recipient.email)} will no longer receive these broadcast newsletters.</p><form method="POST"><button type="submit" style="padding:12px 22px;border:0;border-radius:10px;background:#4A2559;color:#fff;font-weight:700;cursor:pointer;">Unsubscribe</button></form></body></html>`);
  } catch {
    res.status(500).send('Unsubscribe failed.');
  }
});

router.post('/recipients/unsubscribe/:token', async (req: Request, res: Response) => {
  await executeUnsubscribe(req.params.token, res);
});

router.post('/subscribe', requirePublishableOrApiKey, async (req: Request, res: Response) => {
  const apiReq = req as ApiKeyRequest;
  const userId = apiReq.apiUser!.id;
  const isPublishableKey = Boolean(apiReq.apiUser?.isPublishableKey);
  const payload = req.body || {};

  if (!isPublishableKey) {
    const scopes = apiReq.apiUser?.scopes || [];
    if (!scopes.includes('*') && !scopes.includes('town_crier:*') && !scopes.includes('town_crier:write')) {
      return res.status(403).json({ error: 'Forbidden: API Key lacks required permission "town_crier:write"' });
    }
  }

  if (payload._hp && String(payload._hp).trim().length > 0) {
    return res.status(201).json({ success: true, ignored: true });
  }

  try {
    const blocklist = await prisma.blocklist.findMany({ where: { userId } });

    if (Array.isArray(payload.subscribers)) {
      if (isPublishableKey) {
        return res.status(403).json({ error: 'Forbidden: Bulk subscriber ingestion requires a secret midas_live_ API key.' });
      }

      const userGongs = await prisma.gong.findMany({ where: { userId }, select: { id: true, slug: true } });
      const gongLookup = new Map<string, { id: string; slug: string }>();
      for (const g of userGongs) {
        gongLookup.set(g.id, g);
        gongLookup.set(g.slug.toLowerCase(), g);
      }

      const defaultIdentifier = (payload.gongId || payload.gong || '').trim();
      const defaultGong = defaultIdentifier
        ? gongLookup.get(defaultIdentifier) || gongLookup.get(defaultIdentifier.toLowerCase()) || null
        : null;

      const validSubscribers: BulkSubscriberRow[] = (payload.subscribers as any[])
        .map((s: any): BulkSubscriberRow => {
          const itemIdentifier = String(s.gongId || s.gong || '').trim();
          const resolvedGong = itemIdentifier
            ? gongLookup.get(itemIdentifier) || gongLookup.get(itemIdentifier.toLowerCase()) || defaultGong
            : defaultGong;

          const baseTags: string[] = Array.isArray(s.tags) ? s.tags.map((t: any) => String(t).trim()) : ['api_bulk'];
          if (resolvedGong && !baseTags.includes(`gong:${resolvedGong.slug}`)) {
            baseTags.push(`gong:${resolvedGong.slug}`);
          }

          return {
            email: String(s.email || '').trim().toLowerCase(),
            name: s.name ? String(s.name).trim() : null,
            cadence: String(s.cadence || 'weekly'),
            tags: baseTags,
            userId,
            gongId: resolvedGong?.id || null,
            source: 'api_bulk',
            status: 'SUBSCRIBED',
            unsubscribeToken: crypto.randomBytes(16).toString('hex'),
          };
        })
        .filter((s: BulkSubscriberRow) => Boolean(s.email) && s.email.includes('@') && !isEmailBlocked(s.email, blocklist, 'newsletter'));

      const uniqueEmails: string[] = Array.from(new Set<string>(validSubscribers.map((s) => s.email)));
      const existingRows = uniqueEmails.length > 0
        ? await prisma.newsletterRecipient.findMany({ where: { userId, email: { in: uniqueEmails } }, select: { email: true } })
        : [];
      const existingSet = new Set<string>(existingRows.map(r => r.email));
      const netNewCount = uniqueEmails.filter((e: string) => !existingSet.has(e)).length;

      if (netNewCount > 0) {
        try {
          await planGuardService.assertSubscriberCapacity(userId, netNewCount);
        } catch (guardErr: any) {
          return res.status(403).json({ error: guardErr.message });
        }
      }

      let insertedCount = 0;
      const CHUNK = 500;
      for (let i = 0; i < validSubscribers.length; i += CHUNK) {
        const batch = validSubscribers.slice(i, i + CHUNK);
        const r = await prisma.newsletterRecipient.createMany({ data: batch, skipDuplicates: true });
        insertedCount += r.count;
      }

      safeWaitUntil(
        webhookDispatchService.dispatch({
          userId,
          event: 'gong.subscribed',
          payload: { bulk: true, processed: payload.subscribers.length, inserted: insertedCount, gongSlug: defaultGong?.slug || null },
        })
      );

      return res.status(201).json({ success: true, processed: payload.subscribers.length, inserted: insertedCount });
    }

    const cleanEmail = (payload.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'A valid email address is required' });
    }

    if (isEmailBlocked(cleanEmail, blocklist, 'newsletter')) {
      return res.status(400).json({ error: 'This email is suppressed by workspace blocklist rules.' });
    }

    const existingSub = await prisma.newsletterRecipient.findUnique({
      where: { userId_email: { userId, email: cleanEmail } },
      select: { id: true, tags: true, status: true },
    });
    // Opted-out or bounced addresses are never revived by a fresh public form submission.
    if (existingSub?.status === 'UNSUBSCRIBED' || existingSub?.status === 'BOUNCED') {
      return res.status(201).json({ success: true });
    }
    if (!existingSub) {
      try {
        await planGuardService.assertSubscriberCapacity(userId, 1);
      } catch (guardErr: any) {
        return res.status(403).json({ error: guardErr.message });
      }
    }

    let targetGong: any = null;
    if (isPublishableKey) {
      targetGong = apiReq.apiUser!.pinnedGong;
    } else {
      const gongIdentifier = (payload.gongId || payload.gong || '').trim();
      if (gongIdentifier) {
        targetGong = await prisma.gong.findFirst({
          where: { userId, OR: [{ id: gongIdentifier }, { slug: gongIdentifier.toLowerCase() }] },
          include: { dedicatedSender: { include: { domain: true } } },
        });
      }
    }

    const unsubToken = crypto.randomBytes(16).toString('hex');
    const incomingTags = Array.isArray(payload.tags) ? payload.tags.map((t: any) => String(t).trim()).filter(Boolean) : [];
    const gongTags = Array.isArray(targetGong?.tags) ? targetGong.tags : [];

    const mergedTags = Array.from(
      new Set<string>([
        ...(existingSub?.tags || []),
        ...(incomingTags.length > 0 ? incomingTags : ['website_form']),
        ...gongTags,
        ...(targetGong ? [`gong:${targetGong.slug}`] : []),
      ])
    );

    const requestedCadence = payload.cadence || targetGong?.cadence || 'weekly';
    const enrichedMeta = extractEnrichedContext(req, payload.metadata);

    // An already-confirmed subscriber is never downgraded back to pending confirmation.
    const needsDoi = Boolean(targetGong?.doubleOptInEnabled) && existingSub?.status !== 'SUBSCRIBED';
    const confirmToken = needsDoi ? crypto.randomBytes(16).toString('hex') : null;
    const initialSubStatus = needsDoi ? 'PENDING_CONFIRMATION' : 'SUBSCRIBED';

    const recipient = await prisma.newsletterRecipient.upsert({
      where: { userId_email: { userId, email: cleanEmail } },
      update: {
        name: payload.name ? String(payload.name).trim() : undefined,
        cadence: requestedCadence,
        status: initialSubStatus,
        ...(confirmToken ? { confirmationToken: confirmToken } : {}),
        gongId: targetGong?.id || undefined,
        tags: mergedTags,
        metadata: enrichedMeta,
      },
      create: {
        userId,
        email: cleanEmail,
        name: payload.name ? String(payload.name).trim() : null,
        cadence: requestedCadence,
        gongId: targetGong?.id || null,
        source: isPublishableKey ? 'publishable_embed' : 'website_form',
        status: initialSubStatus,
        tags: mergedTags,
        metadata: enrichedMeta,
        unsubscribeToken: unsubToken,
        confirmationToken: confirmToken,
      },
    });

    if (targetGong) {
      await prisma.gongSubscription.upsert({
        where: { gongId_recipientId: { gongId: targetGong.id, recipientId: recipient.id } },
        update: { cadence: requestedCadence, status: 'SUBSCRIBED' },
        create: { gongId: targetGong.id, recipientId: recipient.id, cadence: requestedCadence, status: 'SUBSCRIBED' },
      });
      if (!needsDoi) {
        await sequenceService
          .enrolForGongRecipient(userId, targetGong.id, recipient.id)
          .catch((err) => logger.warn({ err: err?.message, gongId: targetGong.id, recipientId: recipient.id }, '[SEQUENCES] Enrolment on subscribe failed'));
      }

      await captureRecoveryService.markCompletedForSubscription(
        targetGong.id,
        userId,
        cleanEmail,
        typeof payload.captureSessionToken === 'string' ? payload.captureSessionToken : undefined
      );
      safeWaitUntil(incrementGongDailyMetric(targetGong.id, 'completions'));
    }

    const subscribeSource =
      typeof payload.source === 'string' && payload.source.trim()
        ? payload.source.trim().slice(0, 80)
        : isPublishableKey
        ? 'publishable_embed'
        : 'website_form';

    try {
      const consentFields = consentService.buildConsentFormFields({
        ...payload,
        name: recipient.name,
        cadence: recipient.cadence,
        metadata: enrichedMeta,
      });
      await consentService.recordConsent({
        userId,
        gongId: targetGong?.id || null,
        recipientId: recipient.id,
        email: recipient.email,
        phone: consentService.extractPhone(payload) || consentService.extractPhone({ metadata: enrichedMeta }),
        consentText: resolveConsentText(targetGong),
        source: subscribeSource,
        formFields: consentFields,
        ip: consentService.extractRequestIp(req),
        userAgent: consentService.extractRequestUserAgent(req),
      });
    } catch (consentErr: any) {
      logger.warn({ err: consentErr?.message, userId, gongId: targetGong?.id || null }, '[CONSENT] Failed to record consent on subscribe');
    }

    if (needsDoi && confirmToken && targetGong) {
      const confirmUrl = `${getInfraOrigin()}/api/public/town-crier/confirm/${confirmToken}`;
      const doiBody = `Hi ${recipient.name || 'there'},\n\nPlease confirm your subscription to ${targetGong.name} by clicking below:\n\n${confirmUrl}`;
      const activeDoiSender = targetGong.dedicatedSender?.status === 'active'
        ? targetGong.dedicatedSender
        : await prisma.sender.findFirst({ where: { userId, status: 'active', domain: { status: 'active' } }, include: { domain: true } });

      if (activeDoiSender) {
        safeWaitUntil(
          emailService.sendEmailNow(
            { ...activeDoiSender.domain, senderLocalPart: activeDoiSender.localPart },
            recipient.email,
            `Confirm your subscription to ${targetGong.name}`,
            doiBody.replace(/\n/g, '<br>'),
            doiBody,
            `tc_doi_${recipient.id}`,
            activeDoiSender.displayName || targetGong.name
          )
        );
      }
    } else if (targetGong && targetGong.welcomeEmailEnabled && targetGong.welcomeSubject && targetGong.welcomeBody) {
      safeWaitUntil(dispatchWelcomeAutoresponder(userId, targetGong, recipient));
    }

    safeWaitUntil(
      (async () => {
        try {
          const activeLead = await prisma.lead.findUnique({
            where: { userId_email: { userId, email: cleanEmail } },
            include: { campaign: { select: { id: true, name: true, status: true, pauseOnNewsletterSignup: true } } },
          });

          if (activeLead) {
            const shouldPause =
              Boolean(activeLead.campaignId) &&
              activeLead.campaign?.status === 'ACTIVE' &&
              activeLead.campaign?.pauseOnNewsletterSignup !== false;

            await prisma.lead.update({
              where: { id: activeLead.id },
              data: {
                engagedViaNewsletter: true,
                ...(shouldPause ? { outreachStatus: 'PAUSED_NEWSLETTER' } : {}),
              },
            });

            if (shouldPause && activeLead.campaignId) {
              await prisma.pendingEmail.deleteMany({
                where: { leadId: activeLead.id, campaignId: activeLead.campaignId },
              });
              await prisma.leadActivityEvent.create({
                data: {
                  leadId: activeLead.id,
                  campaignId: activeLead.campaignId,
                  eventType: 'NEWSLETTER_ENGAGED_PAUSED',
                  metadata: { gongId: targetGong?.id || null, gongSlug: targetGong?.slug || null },
                },
              });
              await notificationService.create({
                userId,
                title: `Cross-Engine Shield: ${activeLead.name} Joined ${targetGong?.name || 'Newsletter'}`,
                message: `Paused active cold sequence "${activeLead.campaign?.name}" automatically to avoid awkward double-emailing.`,
                type: 'INFO',
                link: '/inbox',
              });
            }
          }
        } catch {}
      })()
    );

    safeWaitUntil(
      webhookDispatchService.dispatch({
        userId,
        event: 'gong.subscribed',
        payload: {
          recipientId: recipient.id,
          email: recipient.email,
          name: recipient.name,
          cadence: recipient.cadence,
          gongId: targetGong?.id || null,
          gongSlug: targetGong?.slug || null,
          tags: recipient.tags,
          metadata: recipient.metadata,
        },
      })
    );

    if (!needsDoi) {
      safeWaitUntil(
        webhookDispatchService.dispatch({
          userId,
          event: 'magnet.completed',
          payload: {
            recipientId: recipient.id,
            email: recipient.email,
            name: recipient.name,
            cadence: recipient.cadence,
            gongId: targetGong?.id || null,
            gongSlug: targetGong?.slug || null,
            source: subscribeSource,
            status: recipient.status,
            tags: recipient.tags,
          },
        })
      );
    }

    if (targetGong?.id) safeWaitUntil(notificationService.notifyNewSubscriber(userId, targetGong.id, targetGong.name || 'your newsletter', recipient.email));

    if (payload.campaignId && typeof payload.campaignId === 'string') {
      if (isPublishableKey) {
        return res.status(403).json({ error: 'Forbidden: Cold campaign enrollment requires a secret midas_live_ API key.' });
      }
      const campaign = await prisma.campaign.findFirst({ where: { id: payload.campaignId.trim(), userId } });
      if (campaign) {
        await prisma.lead.upsert({
          where: { userId_email: { userId, email: cleanEmail } },
          update: { campaignId: campaign.id, outreachStatus: 'PENDING' },
          create: {
            userId,
            email: cleanEmail,
            name: payload.name ? String(payload.name).trim() : cleanEmail.split('@')[0],
            campaignId: campaign.id,
            outreachStatus: 'PENDING',
          },
        });
        safeWaitUntil(reconcileCampaignQueue(campaign.id, userId));
      }
    }

    res.status(201).json({
      success: true,
      status: recipient.status,
      gong: targetGong ? { id: targetGong.id, name: targetGong.name, slug: targetGong.slug } : null,
    });
  } catch (error: any) {
    logger.error({ error: error.message }, 'Failed to ingest newsletter subscriber');
    res.status(500).json({ error: 'Failed to process subscription' });
  }
});

router.use(requireApiKey);

router.get('/subscribers/status', requireApiKeyScope('town_crier:read'), async (req: Request, res: Response) => {
  const apiReq = req as ApiKeyRequest;
  const userId = apiReq.apiUser!.id;
  const cleanEmail = String(req.query.email || '').trim().toLowerCase();
  const gongFilter = String(req.query.gong || '').trim().toLowerCase();

  if (!cleanEmail || !cleanEmail.includes('@')) {
    return res.status(400).json({ error: 'Valid email query parameter is required' });
  }

  const recipient = await prisma.newsletterRecipient.findUnique({
    where: { userId_email: { userId, email: cleanEmail } },
    include: {
      gong: { select: { id: true, name: true, slug: true } },
      gongSubscriptions: {
        include: { gong: { select: { id: true, name: true, slug: true } } },
      },
    },
  });

  if (!recipient) {
    return res.json({ exists: false, subscribed: false, status: null });
  }

  let gongMatched = recipient.status === 'SUBSCRIBED';
  if (gongFilter) {
    gongMatched =
      recipient.status === 'SUBSCRIBED' &&
      (recipient.gong?.slug === gongFilter ||
        recipient.gong?.id === gongFilter ||
        recipient.gongSubscriptions.some(
          (gs) => gs.status === 'SUBSCRIBED' && (gs.gong.slug === gongFilter || gs.gong.id === gongFilter)
        ));
  }

  res.json({
    exists: true,
    subscribed: gongMatched,
    status: recipient.status,
    cadence: recipient.cadence,
    tags: recipient.tags,
    primaryGong: recipient.gong,
    gongSubscriptions: recipient.gongSubscriptions.map((gs) => ({
      gongId: gs.gongId,
      slug: gs.gong.slug,
      name: gs.gong.name,
      status: gs.status,
      cadence: gs.cadence,
    })),
    updatedAt: recipient.updatedAt,
  });
});

router.patch('/subscribers/preferences', requireApiKeyScope('town_crier:write'), async (req: Request, res: Response) => {
  const apiReq = req as ApiKeyRequest;
  const userId = apiReq.apiUser!.id;
  const { email, name, cadence, tags, gongIds } = req.body || {};

  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return res.status(400).json({ error: 'Valid email is required' });
  }

  const recipient = await prisma.newsletterRecipient.findUnique({
    where: { userId_email: { userId, email: cleanEmail } },
  });
  if (!recipient) return res.status(404).json({ error: 'Subscriber not found' });

  const cleanCadence =
    cadence && ['daily', 'weekly', 'biweekly', 'monthly'].includes(String(cadence))
      ? String(cadence)
      : recipient.cadence;

  const updated = await prisma.newsletterRecipient.update({
    where: { id: recipient.id },
    data: {
      ...(name !== undefined ? { name: name ? String(name).trim() : null } : {}),
      cadence: cleanCadence,
      ...(Array.isArray(tags) ? { tags: tags.map((t: any) => String(t).trim()).filter(Boolean) } : {}),
    },
  });

  if (Array.isArray(gongIds)) {
    const userGongs = await prisma.gong.findMany({ where: { userId }, select: { id: true, slug: true } });
    const chosenSet = new Set<string>(gongIds.map(String));
    for (const g of userGongs) {
      const st = chosenSet.has(g.id) || chosenSet.has(g.slug) ? 'SUBSCRIBED' : 'UNSUBSCRIBED';
      await prisma.gongSubscription.upsert({
        where: { gongId_recipientId: { gongId: g.id, recipientId: recipient.id } },
        update: { status: st, cadence: cleanCadence },
        create: { gongId: g.id, recipientId: recipient.id, status: st, cadence: cleanCadence },
      });
      if (st === 'SUBSCRIBED') {
        await sequenceService
          .enrolForGongRecipient(userId, g.id, recipient.id)
          .catch((err) => logger.warn({ err: err?.message, gongId: g.id, recipientId: recipient.id }, '[SEQUENCES] Enrolment on preference update failed'));
      } else {
        await sequenceService
          .cancelPendingForGong(recipient.id, g.id, 'unsubscribed')
          .catch((err) => logger.warn({ err: err?.message, gongId: g.id, recipientId: recipient.id }, '[SEQUENCES] Cancel pending on preference update failed'));
      }
    }
  }

  res.json({ success: true, subscriber: updated });
});

router.get('/stats', requireApiKeyScope('analytics:read'), async (req: Request, res: Response) => {
  const apiReq = req as ApiKeyRequest;
  const userId = apiReq.apiUser!.id;

  try {
    const [totalSubscribers, activeGongs, totalSent, broadcastsCount] = await Promise.all([
      prisma.newsletterRecipient.count({ where: { userId, status: 'SUBSCRIBED' } }),
      prisma.gong.count({ where: { userId } }),
      prisma.newsletterQueueItem.count({ where: { userId, status: 'SENT' } }),
      prisma.newsletterBroadcast.count({ where: { userId } }),
    ]);

    res.json({ totalSubscribers, activeGongs, totalSent, broadcastsCount, timestamp: new Date().toISOString() });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch stats' });
  }
});

router.get('/gongs', requireApiKeyScope('town_crier:read'), async (req: Request, res: Response) => {
  const apiReq = req as ApiKeyRequest;
  const userId = apiReq.apiUser!.id;

  try {
    const gongs = await prisma.gong.findMany({
      where: { userId },
      include: { _count: { select: { recipients: true, broadcasts: true } } },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ gongs });
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to fetch gongs' });
  }
});

router.post('/gongs', requireApiKeyScope('town_crier:write'), async (req: Request, res: Response) => {
  const apiReq = req as ApiKeyRequest;
  const userId = apiReq.apiUser!.id;
  const {
    name, slug, description, cadence = 'weekly', templateStyle = 'card',
    welcomeEmailEnabled = false, welcomeSubject, welcomeBody,
    embedTheme = 'minimal', themeMode = 'custom', accentColor = '#4A2559',
    bgColor = '#FFFFFF', textColor = '#1F1124', buttonTextColor,
    headline = 'Join our newsletter', buttonText = 'Subscribe',
  } = req.body;

  if (!name?.trim()) return res.status(400).json({ error: 'Gong channel name is required' });

  try {
    await planGuardService.assertGongCapacity(userId);
  } catch (guardErr: any) {
    return res.status(403).json({ error: guardErr.message });
  }

  const generatedSlug = (slug || name).toLowerCase().trim().replace(/[^a-z0-9_-]/g, '-');

  try {
    const gong = await prisma.gong.create({
      data: {
        userId,
        name: name.trim(),
        slug: generatedSlug,
        publishableKey: generatePublishableKey(),
        description: description?.trim() || null,
        cadence: ['daily', 'weekly', 'biweekly', 'monthly'].includes(cadence) ? cadence : 'weekly',
        templateStyle: ['card', 'editorial', 'minimal', 'plain'].includes(templateStyle) ? templateStyle : 'card',
        welcomeEmailEnabled: Boolean(welcomeEmailEnabled),
        welcomeSubject: welcomeSubject?.trim() || null,
        welcomeBody: welcomeBody?.trim() || null,
        embedTheme,
        themeMode,
        accentColor,
        bgColor,
        textColor,
        buttonTextColor: buttonTextColor?.trim() || null,
        headline,
        buttonText,
      },
    });
    res.status(201).json({ success: true, gong });
  } catch (error: any) {
    res.status(400).json({ error: error.message || 'Failed to create Gong channel' });
  }
});

router.post('/gongs/:id/broadcast', requireApiKeyScope('town_crier:send'), async (req: Request, res: Response) => {
  const apiReq = req as ApiKeyRequest;
  const userId = apiReq.apiUser!.id;
  const { id } = req.params;
  const { subject, body, templateStyle, tagFilter, isPublicArchive } = req.body;

  if (!subject?.trim() || !body?.trim()) {
    return res.status(400).json({ error: 'Subject and body are required' });
  }

  try {
    const gong = await prisma.gong.findFirst({
      where: { userId, OR: [{ id }, { slug: id.toLowerCase().trim() }] },
    });
    if (!gong) return res.status(404).json({ error: 'Gong channel not found' });

    const cleanTag = tagFilter?.trim() || null;

    const broadcast = await prisma.newsletterBroadcast.create({
      data: {
        userId,
        gongId: gong.id,
        subject: subject.trim(),
        body: body.trim(),
        templateStyle: templateStyle || gong.templateStyle || 'card',
        isPublicArchive: isPublicArchive === undefined ? true : Boolean(isPublicArchive),
        tagFilter: cleanTag,
        status: 'DRAFT',
      },
    });

    try {
      const queued = await newsletterQueueService.queueBroadcast(broadcast.id, userId);
      res.status(201).json({
        success: true,
        broadcastId: broadcast.id,
        queuedSubscribers: queued.queuedCount,
        message: `Broadcast staged into bounded queue drainer for ${queued.queuedCount} subscriber(s).`,
      });
    } catch (queueErr: any) {
      await prisma.newsletterBroadcast.delete({ where: { id: broadcast.id } }).catch(() => {});
      res.status(400).json({ error: queueErr.message || 'Failed to queue broadcast' });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message || 'Failed to publish headless broadcast' });
  }
});

router.get('/recipients', requireApiKeyScope('town_crier:read'), async (req: Request, res: Response) => {
  const apiReq = req as ApiKeyRequest;
  const userId = apiReq.apiUser!.id;
  const page = parseInt((req.query.page as string) || '1', 10);
  const pageSize = parseInt((req.query.pageSize as string) || '50', 10);

  try {
    const [recipients, total] = await Promise.all([
      prisma.newsletterRecipient.findMany({ where: { userId }, skip: (page - 1) * pageSize, take: pageSize, orderBy: { createdAt: 'desc' } }),
      prisma.newsletterRecipient.count({ where: { userId } }),
    ]);

    res.json({ data: recipients, pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } });
  } catch {
    res.status(500).json({ error: 'Failed to fetch recipients' });
  }
});

export default router;