import { Router, Request, Response } from 'express';
import { artifactService, AdaptiveRenderResult } from '../services/artifact.service';
import { hashIp } from '../lib/artifactLinks';
import { escapeHtml } from '../lib/adaptiveTemplates';

const router = Router();

function pageShell(title: string, body: string, opts?: { wide?: boolean }): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${title}</title>
<style>
:root{color-scheme:light}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F3EBF6;color:#33183E;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
.card{width:min(560px,calc(100vw - 32px));margin:24px;padding:36px;background:#FCFAFD;border:1px solid rgba(74,37,89,.12);border-radius:20px;box-shadow:0 18px 40px -26px rgba(51,24,62,.35)}
.card.wide{width:min(760px,calc(100vw - 32px));display:block}
.badge{display:inline-block;padding:4px 12px;border-radius:999px;background:#FAF0CA;color:#7A4E7A;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
h1{font-size:24px;line-height:1.25;margin:16px 0 8px;color:#4A2559}
p{margin:0;line-height:1.6;color:#7A4E7A}
.meta{margin-top:12px;font-size:12px;font-weight:600;color:#7A4E7A}
.desc{margin-top:10px;color:#33183E;opacity:.85}
.preview{display:block;max-width:100%;max-height:320px;margin:18px auto 0;border-radius:12px;border:1px solid rgba(74,37,89,.12);background:#fff}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:22px}
.btn{display:inline-flex;align-items:center;justify-content:center;padding:11px 18px;border-radius:12px;font-weight:700;font-size:13px;text-decoration:none;border:1px solid rgba(74,37,89,.14);color:#4A2559;background:#fff}
.btn.primary{background:#4A2559;color:#fff;border-color:#4A2559}
.foot{margin-top:22px;padding-top:14px;border-top:1px solid rgba(74,37,89,.1);font-size:11px;color:#7A4E7A}
.center{text-align:center}
.article{margin-top:22px;padding-top:20px;border-top:1px solid rgba(74,37,89,.1);font-size:15px;line-height:1.7;color:#33183E}
.article h2,.article h3,.article h4,.article h5{margin:22px 0 8px;line-height:1.3;color:#4A2559}
.article h2{font-size:21px}.article h3{font-size:18px}.article h4,.article h5{font-size:16px}
.article p{margin:0 0 14px;color:#33183E}
.article a{color:#4A2559;font-weight:600}
.article ul,.article ol{margin:0 0 14px;padding-left:22px;color:#33183E}
.article li{margin:4px 0}
.article blockquote{margin:16px 0;padding:4px 16px;border-left:3px solid #D8C7E0;color:#7A4E7A}
.article pre{margin:16px 0;padding:12px 14px;border-radius:10px;background:#F3EBF6;overflow:auto;font-size:13px}
.article code{padding:1px 5px;border-radius:5px;background:#F3EBF6;font-size:.92em}
.article pre code{padding:0;background:transparent}
.article img{display:block;max-width:100%;height:auto;margin:16px 0;border-radius:12px}
.article hr{margin:20px 0;border:0;border-top:1px solid rgba(74,37,89,.12)}
</style></head><body><main class="card${opts?.wide ? ' wide' : ''}">${body}</main></body></html>`;
}

function gonePage(): string {
  return pageShell(
    'Link unavailable · MIDAS',
    `<div class="center"><span class="badge">MIDAS</span><h1>This link is no longer available</h1><p>The resource may have been removed by its sender, or the link has expired. Contact the person who shared it with you for a fresh copy.</p></div>`
  );
}

function formatBytes(bytes?: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

function labelForArtifact(artifact: { kind?: string; type?: string; mimeType?: string | null }): string {
  if (artifact.kind === 'TEMPLATE') return 'Personalised page';
  if (artifact.mimeType === 'application/pdf') return 'PDF document';
  if (artifact.mimeType?.startsWith('image/')) return 'Image';
  if (artifact.mimeType?.startsWith('video/')) return 'Video';
  if (artifact.mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'Word document';
  if (artifact.mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'Spreadsheet';
  if (artifact.mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation') return 'Presentation';
  if (artifact.kind === 'FILE' || artifact.type === 'DOCUMENT' || artifact.type === 'IMAGE' || artifact.type === 'VIDEO') return 'Hosted file';
  return 'Shared link';
}

type ResolvedArtifact = NonNullable<Awaited<ReturnType<typeof artifactService.resolveSmartLink>>>;

function readerPage(token: string, artifact: ResolvedArtifact, rendered?: AdaptiveRenderResult): string {
  const safeTitle = escapeHtml(artifact.title || 'Shared resource');
  const description = artifact.description ? `<p class="desc">${escapeHtml(artifact.description)}</p>` : '';
  const isAdaptive = artifact.mode === 'ADAPTIVE';
  const size = formatBytes(artifact.sizeBytes);
  const meta = [labelForArtifact(artifact), size].filter(Boolean).join(' · ');
  const encodedToken = encodeURIComponent(token);

  if (isAdaptive) {
    const content = rendered?.contentHtml || '';
    const openAction = artifact.url
      ? `<div class="actions"><a class="btn primary" href="/r/${encodedToken}/click" rel="noopener noreferrer">Open resource</a></div>`
      : '';
    return pageShell(
      `${safeTitle} · MIDAS`,
      `<span class="badge">MIDAS personalised page</span>
       <h1>${safeTitle}</h1>
       ${description}
       <div class="meta">${escapeHtml(meta)}</div>
       <article class="article">${content}</article>
       ${openAction}
       <p class="foot">This personalised page was shared securely through MIDAS.</p>`,
      { wide: true }
    );
  }

  const isLink = artifact.kind === 'LINK';
  const isImage = Boolean(artifact.mimeType?.startsWith('image/'));
  const preview = isImage
    ? `<img class="preview" src="${escapeHtml(artifact.url)}" alt="${safeTitle}" loading="lazy" referrerpolicy="no-referrer">`
    : '';
  const actions = isLink
    ? `<a class="btn primary" href="/r/${encodedToken}/click" rel="noopener noreferrer">Open resource</a>`
    : `<a class="btn primary" href="/r/${encodedToken}/download" rel="noopener noreferrer">Download file</a>
       <a class="btn" href="/r/${encodedToken}/click" rel="noopener noreferrer">Open file</a>`;

  return pageShell(
    `${safeTitle} · MIDAS`,
    `<span class="badge">MIDAS shared resource</span>
     <h1>${safeTitle}</h1>
     ${description}
     <div class="meta">${escapeHtml(meta)}</div>
     ${preview}
     <div class="actions">${actions}</div>
     <p class="foot">This tracked link was shared securely through MIDAS.</p>`
  );
}

function baseHeaders(res: Response) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; img-src http: https: data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
  );
}

function goneHeaders(res: Response) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

async function track(
  req: Request,
  artifact: ResolvedArtifact,
  type: 'VIEW' | 'CLICK' | 'DOWNLOAD',
  render?: { hash: string; content: string; values: Record<string, string> } | null
) {
  const rawIp = req.ip || req.socket?.remoteAddress || null;
  await artifactService
    .recordEvent({
      artifactId: artifact.artifactId,
      type,
      leadId: artifact.leadId,
      recipientId: artifact.recipientId,
      ipHash: hashIp(rawIp),
      userAgent: req.get('user-agent') || null,
      render: render || undefined,
    })
    .catch(() => undefined);
}

async function handleAction(req: Request, res: Response, type: 'CLICK' | 'DOWNLOAD') {
  try {
    const resolved = await artifactService.resolveSmartLink(req.params.token);
    if (!resolved) {
      goneHeaders(res);
      return res.status(410).type('html').send(gonePage());
    }
    baseHeaders(res);
    if (resolved.mode === 'ADAPTIVE') {
      if (type === 'DOWNLOAD' || !resolved.url) {
        return res.redirect(302, `/r/${encodeURIComponent(req.params.token)}`);
      }
      await track(req, resolved, type);
      return res.redirect(302, resolved.url);
    }
    await track(req, resolved, type);
    return res.redirect(302, resolved.url);
  } catch {
    goneHeaders(res);
    return res.status(410).type('html').send(gonePage());
  }
}

router.get('/:token/click', (req, res) => handleAction(req, res, 'CLICK'));
router.get('/:token/download', (req, res) => handleAction(req, res, 'DOWNLOAD'));

router.get('/:token', async (req: Request, res: Response) => {
  try {
    const resolved = await artifactService.resolveSmartLink(req.params.token);
    if (!resolved) {
      goneHeaders(res);
      return res.status(410).type('html').send(gonePage());
    }

    if (resolved.mode === 'ADAPTIVE') {
      const rendered = await artifactService.renderAdaptiveArtifact({ ...resolved, id: resolved.artifactId });
      await track(req, resolved, 'VIEW', {
        hash: rendered.renderedHash,
        content: rendered.contentHtml,
        values: rendered.values,
      });
      baseHeaders(res);
      return res.status(200).type('html').send(readerPage(req.params.token, resolved, rendered));
    }

    await track(req, resolved, 'VIEW');
    baseHeaders(res);
    return res.status(200).type('html').send(readerPage(req.params.token, resolved));
  } catch {
    goneHeaders(res);
    return res.status(410).type('html').send(gonePage());
  }
});

export default router;
