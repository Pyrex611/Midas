import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { merchandisingService, MerchandisingError } from '../services/merchandising.service';

function handle(res: Response, next: NextFunction, err: any) {
  if (err instanceof MerchandisingError) return res.status(err.status).json({ error: err.message, code: err.code });
  return next(err);
}

export const listCatalogSources = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json({ sources: await merchandisingService.listSources(req.user!.id, { userEmail: req.user?.email }) }); } catch (e) { handle(res, next, e); }
};
export const createCatalogSource = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.status(201).json(await merchandisingService.createSource(req.user!.id, req.body || {}, { userEmail: req.user?.email })); } catch (e) { handle(res, next, e); }
};
export const syncCatalogSource = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(await merchandisingService.syncSource(req.user!.id, String(req.params.id), { userEmail: req.user?.email })); } catch (e) { handle(res, next, e); }
};
export const listCatalogItems = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const q = req.query as Record<string, any>;
    const items = await merchandisingService.listItems(
      req.user!.id,
      {
        sourceId: q.sourceId ? String(q.sourceId) : undefined,
        q: q.q ? String(q.q) : undefined,
        category: q.category ? String(q.category) : undefined,
        available: q.available === undefined ? undefined : String(q.available) === 'true',
      },
      { userEmail: req.user?.email }
    );
    res.json({ items });
  } catch (e) { handle(res, next, e); }
};
export const listMediaAssets = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json({ assets: await merchandisingService.listMediaAssets(req.user!.id, { userEmail: req.user?.email }) }); } catch (e) { handle(res, next, e); }
};
