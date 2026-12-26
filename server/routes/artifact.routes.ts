import { Router, Response } from 'express';
import multer from 'multer';
import { AuthRequest } from '../middleware/auth.middleware';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';
import { idempotencyGuard } from '../middleware/idempotency.middleware';
import { artifactService, MAX_ARTIFACT_UPLOAD_BYTES } from '../services/artifact.service';

const router = Router();
const upload = multer({ limits: { fileSize: MAX_ARTIFACT_UPLOAD_BYTES } });

router.get('/', requireScopeIfApiKey('campaigns:read'), async (req: AuthRequest, res: Response) => {
  try {
    const campaignId = req.query.campaignId as string | undefined;
    const gongId = req.query.gongId as string | undefined;
    const broadcastId = req.query.broadcastId as string | undefined;
    const list = await artifactService.listArtifacts(req.user!.id, { campaignId, gongId, broadcastId });
    res.json(list);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/usage', requireScopeIfApiKey('campaigns:read'), async (req: AuthRequest, res: Response) => {
  try {
    const campaignId = req.query.campaignId as string | undefined;
    const gongId = req.query.gongId as string | undefined;
    const broadcastId = req.query.broadcastId as string | undefined;
    const usage = await artifactService.getArtifactUsage(req.user!.id, { campaignId, gongId, broadcastId });
    res.json(usage);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/link', requireScopeIfApiKey('campaigns:write'), idempotencyGuard(), async (req: AuthRequest, res: Response) => {
  try {
    const {
      title,
      slug,
      description,
      usagePrompt,
      url,
      type,
      attachmentMode,
      isOneTime,
      campaignId,
      gongId,
      broadcastId,
    } = req.body;

    const artifact = await artifactService.createLinkArtifact(req.user!.id, {
      title,
      slug,
      description,
      usagePrompt,
      url,
      type,
      attachmentMode,
      isOneTime,
      campaignId,
      gongId,
      broadcastId,
    });
    res.status(201).json(artifactService.decorateArtifact(artifact));
  } catch (err: any) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'An artifact with this token slug already exists' });
    }
    res.status(400).json({ error: err.message });
  }
});

router.post('/upload-url', requireScopeIfApiKey('campaigns:write'), async (req: AuthRequest, res: Response) => {
  try {
    const {
      filename,
      contentType,
      sizeBytes,
      title,
      slug,
      description,
      usagePrompt,
      attachmentMode,
      isOneTime,
      campaignId,
      gongId,
      broadcastId,
    } = req.body || {};

    const session = await artifactService.createSignedUpload(req.user!.id, {
      filename,
      contentType,
      sizeBytes: sizeBytes !== undefined && sizeBytes !== null ? Number(sizeBytes) : undefined,
      title,
      slug,
      description,
      usagePrompt,
      attachmentMode,
      isOneTime,
      campaignId: campaignId || null,
      gongId: gongId || null,
      broadcastId: broadcastId || null,
    });
    res.status(201).json(session);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

const finalizeHandler = async (req: AuthRequest, res: Response) => {
  try {
    const {
      uploadToken,
      storagePath,
      filename,
      contentType,
      sizeBytes,
      title,
      slug,
      description,
      usagePrompt,
      attachmentMode,
      isOneTime,
      campaignId,
      gongId,
      broadcastId,
    } = req.body || {};

    const artifact = await artifactService.finalizeUploadedArtifact(req.user!.id, {
      uploadToken,
      storagePath,
      filename,
      contentType,
      sizeBytes: sizeBytes !== undefined && sizeBytes !== null ? Number(sizeBytes) : undefined,
      title,
      slug,
      description,
      usagePrompt,
      attachmentMode,
      isOneTime: isOneTime === true || isOneTime === 'true',
      campaignId: campaignId || null,
      gongId: gongId || null,
      broadcastId: broadcastId || null,
    });
    res.status(201).json(artifactService.decorateArtifact(artifact));
  } catch (err: any) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'An artifact with this token slug already exists' });
    }
    res.status(400).json({ error: err.message });
  }
};

router.post('/finalize', requireScopeIfApiKey('campaigns:write'), finalizeHandler);
router.post('/upload/complete', requireScopeIfApiKey('campaigns:write'), finalizeHandler);

router.post('/upload', requireScopeIfApiKey('campaigns:write'), idempotencyGuard(), upload.single('file'), async (req: AuthRequest, res: Response) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    const {
      title,
      slug,
      description,
      usagePrompt,
      attachmentMode,
      isOneTime,
      campaignId,
      gongId,
      broadcastId,
    } = req.body;

    const artifact = await artifactService.uploadFileArtifact(req.user!.id, req.file, {
      title,
      slug,
      description,
      usagePrompt,
      attachmentMode,
      isOneTime: isOneTime === 'true' || isOneTime === true,
      campaignId: campaignId || null,
      gongId: gongId || null,
      broadcastId: broadcastId || null,
    });
    res.status(201).json(artifactService.decorateArtifact(artifact));
  } catch (err: any) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'An artifact with this token slug already exists' });
    }
    res.status(400).json({ error: err.message });
  }
});

router.post('/adaptive', requireScopeIfApiKey('campaigns:write'), idempotencyGuard(), async (req: AuthRequest, res: Response) => {
  try {
    const {
      title,
      slug,
      description,
      usagePrompt,
      templateBody,
      format,
      defaults,
      url,
      isOneTime,
      campaignId,
      gongId,
      broadcastId,
    } = req.body || {};
    const artifact = await artifactService.createAdaptiveArtifact(req.user!.id, {
      title,
      slug,
      description,
      usagePrompt,
      templateBody,
      format,
      defaults,
      url,
      isOneTime: isOneTime === true || isOneTime === 'true',
      campaignId: campaignId || null,
      gongId: gongId || null,
      broadcastId: broadcastId || null,
    });
    res.status(201).json(artifactService.decorateArtifact(artifact));
  } catch (err: any) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'An artifact with this token slug already exists' });
    }
    res.status(400).json({ error: err.message });
  }
});

router.put('/adaptive/:id', requireScopeIfApiKey('campaigns:write'), async (req: AuthRequest, res: Response) => {
  try {
    const { title, slug, description, usagePrompt, templateBody, format, defaults, url, isOneTime } = req.body || {};
    const artifact = await artifactService.updateAdaptiveArtifact(req.user!.id, req.params.id, {
      title,
      slug,
      description,
      usagePrompt,
      templateBody,
      format,
      defaults,
      url,
      isOneTime: isOneTime === undefined ? undefined : isOneTime === true || isOneTime === 'true',
    });
    res.json(artifactService.decorateArtifact(artifact));
  } catch (err: any) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: 'An artifact with this token slug already exists' });
    }
    if (err.message === 'Artifact not found') return res.status(404).json({ error: err.message });
    res.status(400).json({ error: err.message });
  }
});

router.post('/adaptive/:id/preview', requireScopeIfApiKey('campaigns:read'), async (req: AuthRequest, res: Response) => {
  try {
    const sample = req.body && typeof req.body === 'object' && req.body.sample && typeof req.body.sample === 'object'
      ? req.body.sample
      : req.body;
    const preview = await artifactService.previewAdaptiveArtifact(req.user!.id, req.params.id, sample);
    res.json(preview);
  } catch (err: any) {
    if (err.message === 'Artifact not found') return res.status(404).json({ error: err.message });
    res.status(400).json({ error: err.message });
  }
});

router.get('/:id/events', requireScopeIfApiKey('campaigns:read'), async (req: AuthRequest, res: Response) => {
  try {
    const take = Number(req.query.limit) || 50;
    const events = await artifactService.listEvents(req.user!.id, req.params.id, take);
    res.json(events);
  } catch (err: any) {
    if (err.message === 'Artifact not found') return res.status(404).json({ error: err.message });
    res.status(400).json({ error: err.message });
  }
});

router.delete('/:id', requireScopeIfApiKey('campaigns:write'), async (req: AuthRequest, res: Response) => {
  try {
    await artifactService.deleteArtifact(req.user!.id, req.params.id);
    res.json({ success: true });
  } catch (err: any) {
    res.status(400).json({ error: err.message });
  }
});

router.use((err: any, _req: AuthRequest, res: Response, next: (e?: any) => void) => {
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      error: 'Inline uploads must be 4MB or smaller. Use direct upload for files up to your plan limit.',
    });
  }
  return next(err);
});

export default router;
