import { Router, Request, Response } from 'express';
import { artifactService } from '../services/artifact.service';
import { hashIp } from '../lib/artifactLinks';

const router = Router();

function gonePage(): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Link unavailable · MIDAS</title>
<style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F3EBF6;color:#33183E;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif}
.card{max-width:440px;margin:24px;padding:40px;background:#FCFAFD;border:1px solid rgba(74,37,89,.12);border-radius:20px;text-align:center}
.badge{display:inline-block;padding:4px 12px;border-radius:999px;background:#FAF0CA;color:#7A4E7A;font-size:12px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}
h1{font-size:24px;margin:16px 0 8px;color:#4A2559}
p{margin:0;line-height:1.55;color:#7A4E7A}
</style></head><body><main class="card"><span class="badge">MIDAS</span><h1>This link is no longer available</h1><p>The resource may have been removed by its sender, or the link has expired. Contact the person who shared it with you for a fresh copy.</p></main></body></html>`;
}

router.get('/:token', async (req: Request, res: Response) => {
  try {
    const resolved = await artifactService.resolveSmartLink(req.params.token);
    if (!resolved) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      return res.status(410).type('html').send(gonePage());
    }

    const rawIp = req.ip || req.socket?.remoteAddress || null;
    // Never let a logging failure block the recipient's click.
    void artifactService
      .recordEvent({
        artifactId: resolved.artifactId,
        type: 'CLICK',
        leadId: resolved.leadId,
        recipientId: resolved.recipientId,
        ipHash: hashIp(rawIp),
        userAgent: req.get('user-agent') || null,
      })
      .catch(() => undefined);

    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    return res.redirect(302, resolved.url);
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(410).type('html').send(gonePage());
  }
});

export default router;
