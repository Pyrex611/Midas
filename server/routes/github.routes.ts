import { Router, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { githubAppService } from '../services/githubApp.service';

const router = Router();

router.get('/status', async (req: AuthRequest, res: Response) => {
  try {
    const status = await githubAppService.getStatus(req.user!.id, req.query.verify === '1');
    res.json(status);
  } catch (err: any) {
    res.status(500).json({ error: err?.message });
  }
});

router.post('/connect-pat', async (req: AuthRequest, res: Response) => {
  try {
    const { token, selectedRepo } = req.body || {};
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'GitHub token is required' });
    }
    const result = await githubAppService.connectWithPat(req.user!.id, token, selectedRepo);
    res.json(result);
  } catch (err: any) {
    res.status(err?.message?.includes('Chief') ? 403 : 400).json({ error: err?.message });
  }
});

router.post('/connect-installation', async (req: AuthRequest, res: Response) => {
  try {
    const { installationId } = req.body || {};
    if (!installationId) return res.status(400).json({ error: 'installationId is required' });
    const result = await githubAppService.connectInstallation(req.user!.id, String(installationId));
    res.json(result);
  } catch (err: any) {
    res.status(err?.message?.includes('Chief') ? 403 : 400).json({ error: err?.message });
  }
});

router.delete('/disconnect', async (req: AuthRequest, res: Response) => {
  await githubAppService.disconnect(req.user!.id);
  res.json({ success: true });
});

router.get('/repos', async (req: AuthRequest, res: Response) => {
  try {
    const repos = await githubAppService.listRepos(req.user!.id);
    res.json(repos);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not list repositories' });
  }
});

router.post('/plan-pr', async (req: AuthRequest, res: Response) => {
  try {
    const { repoFullName, preset = 'newsletter_modal', goal, gongSlug } = req.body || {};
    if (!repoFullName) return res.status(400).json({ error: 'repoFullName (owner/repo) is required' });
    const plan = await githubAppService.generateIntegrationFiles({
      userId: req.user!.id,
      repoFullName: String(repoFullName).trim(),
      preset,
      goal,
      gongSlug,
    });
    res.json(plan);
  } catch (err: any) {
    res.status(err?.message?.includes('Chief') ? 403 : 400).json({ error: err?.message });
  }
});

router.post('/open-pr', async (req: AuthRequest, res: Response) => {
  try {
    const { repoFullName, baseBranch, branchName, prTitle, prBody, files } = req.body || {};
    if (!repoFullName || !Array.isArray(files)) {
      return res.status(400).json({ error: 'repoFullName and files[] are required' });
    }
    const pr = await githubAppService.openIntegrationPullRequest({
      userId: req.user!.id,
      repoFullName: String(repoFullName).trim(),
      baseBranch,
      branchName,
      prTitle: String(prTitle || 'feat: integrate MIDAS'),
      prBody: String(prBody || ''),
      files,
    });
    res.status(201).json(pr);
  } catch (err: any) {
    res.status(err?.message?.includes('Chief') ? 403 : 400).json({ error: err?.message });
  }
});

export default router;