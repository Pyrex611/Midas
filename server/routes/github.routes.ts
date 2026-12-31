import { Router, Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { requireScopeIfApiKey, requireSessionOnly } from '../middleware/dualAuth.middleware';
import { githubAppService } from '../services/githubApp.service';
import { getGithubJob, startGithubOpenPr, startGithubPlanPr } from '../controllers/github.controller';

const router = Router();
const read = requireScopeIfApiKey('integrations:read');
const write = requireScopeIfApiKey('integrations:write');

router.get('/status', read, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const status = await githubAppService.getStatus(req.user!.id, req.query.verify === '1');
    res.json(status);
  } catch (err: any) {
    next(err);
  }
});

router.post('/connect-pat', requireSessionOnly, async (req: AuthRequest, res: Response) => {
  try {
    const { token, selectedRepo } = req.body || {};
    if (!token || typeof token !== 'string') {
      return res.status(400).json({ error: 'GitHub token is required' });
    }
    const result = await githubAppService.connectWithPat(req.user!.id, token, selectedRepo);
    res.json(result);
  } catch (err: any) {
    res.status(Number(err?.status) === 403 || err?.message?.includes('Chief') ? 403 : 400).json({ error: err?.message });
  }
});

router.post('/connect-installation', requireSessionOnly, async (req: AuthRequest, res: Response) => {
  try {
    const { installationId } = req.body || {};
    if (!installationId) return res.status(400).json({ error: 'installationId is required' });
    const result = await githubAppService.connectInstallation(req.user!.id, String(installationId));
    res.json(result);
  } catch (err: any) {
    res.status(Number(err?.status) === 403 || err?.message?.includes('Chief') ? 403 : 400).json({ error: err?.message });
  }
});

router.delete('/disconnect', requireSessionOnly, async (req: AuthRequest, res: Response) => {
  await githubAppService.disconnect(req.user!.id);
  res.json({ success: true });
});

router.get('/repos', read, async (req: AuthRequest, res: Response) => {
  try {
    const repos = await githubAppService.listRepos(req.user!.id);
    res.json(repos);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Could not list repositories' });
  }
});

router.get('/repo-tree', read, async (req: AuthRequest, res: Response) => {
  try {
    const repo = String(req.query.repo || '').trim();
    if (!repo) return res.status(400).json({ error: 'repo (owner/repo) is required' });
    const tree = await githubAppService.getRepoTree(req.user!.id, repo);
    res.json(tree);
  } catch (err: any) {
    res.status(Number(err?.status) === 404 ? 404 : 400).json({ error: err?.message || 'Could not read repository tree' });
  }
});

router.get('/pr-status', read, async (req: AuthRequest, res: Response) => {
  try {
    const repo = String(req.query.repo || '').trim();
    const number = String(req.query.number || '').trim();
    if (!repo || !number) return res.status(400).json({ error: 'repo and number are required' });
    const status = await githubAppService.getPullRequestStatus(req.user!.id, repo, number);
    res.json(status);
  } catch (err: any) {
    res.status(Number(err?.status) === 404 ? 404 : 400).json({ error: err?.message || 'Could not read pull request status' });
  }
});

router.post('/plan-pr', write, startGithubPlanPr);

router.get('/jobs', read, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const limit = Number(req.query.limit) || 8;
    const jobs = await githubAppService.listRecentJobs(req.user!.id, limit);
    res.json({ jobs });
  } catch (err: any) {
    next(err);
  }
});

router.get('/jobs/:id', read, getGithubJob);

// Pull requests change a user's repository, so only a signed-in dashboard session can open them here.
router.post('/open-pr', requireSessionOnly, startGithubOpenPr);

export default router;
