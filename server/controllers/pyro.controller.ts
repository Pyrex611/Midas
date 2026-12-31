import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { importPyroExport, PyroImportPayload } from '../services/pyroImport.service';

export const importPyroLeads = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const payload = (req.body || {}) as PyroImportPayload;
    if (!Array.isArray(payload.leads) && !Array.isArray(payload.rows)) {
      return res.status(400).json({ error: 'Provide a Pyro export payload with a leads[] (or rows[]) array.' });
    }
    if ((payload.leads?.length || 0) + (payload.rows?.length || 0) > 2000) {
      return res.status(400).json({ error: 'Pyro exports are limited to 2000 leads per request. Split the export and retry.' });
    }
    if (payload.roleAddressMode && !['skip', 'allow'].includes(payload.roleAddressMode)) {
      return res.status(400).json({ error: 'roleAddressMode must be "skip" or "allow"' });
    }
    const result = await importPyroExport(req.user!.id, payload);
    res.status(result.imported > 0 ? 201 : 200).json(result);
  } catch (error: any) {
    if (error?.message && !error?.status) return res.status(400).json({ error: error.message });
    next(error);
  }
};
