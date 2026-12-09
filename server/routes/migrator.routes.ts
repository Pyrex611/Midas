import { Router, Response } from 'express';
import multer from 'multer';
import { AuthRequest } from '../middleware/auth.middleware';
import { refugeeMigratorService, CompetitorSource } from '../services/refugeeMigrator.service';

const router = Router();
const upload = multer({ limits: { fileSize: 10 * 1024 * 1024 } });

router.post('/csv', upload.single('file'), async (req: AuthRequest, res: Response) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'CSV file is required' });
    const source = (req.body?.source || 'mailchimp').toLowerCase() as CompetitorSource;
    if (!['mailchimp', 'beehiiv', 'kit', 'instantly'].includes(source)) {
      return res.status(400).json({ error: 'source must be mailchimp, beehiiv, kit, or instantly' });
    }
    const targetMode = req.body?.targetMode === 'CAMPAIGN_LEADS' ? 'CAMPAIGN_LEADS' : 'TOWN_CRIER';
    const result = await refugeeMigratorService.importFromCsv({
      userId: req.user!.id,
      source,
      csvText: req.file.buffer.toString('utf8'),
      targetMode,
      gongId: req.body?.gongId || undefined,
      campaignId: req.body?.campaignId || undefined,
    });
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Migration failed' });
  }
});

router.post('/beehiiv-api', async (req: AuthRequest, res: Response) => {
  try {
    const { apiKey, publicationId, gongId } = req.body || {};
    if (!apiKey || !publicationId) {
      return res.status(400).json({ error: 'Beehiiv apiKey and publicationId are required' });
    }
    const result = await refugeeMigratorService.importViaBeehiivApi({
      userId: req.user!.id,
      apiKey,
      publicationId,
      gongId,
    });
    res.status(201).json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Beehiiv API sync failed' });
  }
});

export default router;