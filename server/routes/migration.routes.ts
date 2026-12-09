import { Router, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { migrationService, MIGRATION_TABLE_ORDER } from '../services/migration.service';

const router = Router();

router.get('/tables', (_req: AuthRequest, res: Response) => {
  res.json({ tables: MIGRATION_TABLE_ORDER });
});

router.post('/neon-to-supabase', async (req: AuthRequest, res: Response) => {
  try {
    const { sourceDatabaseUrl, tables } = req.body || {};
    if (!sourceDatabaseUrl || typeof sourceDatabaseUrl !== 'string') {
      return res.status(400).json({ error: 'sourceDatabaseUrl is required' });
    }

    const report = await migrationService.migrateFromNeon(
      sourceDatabaseUrl,
      Array.isArray(tables) ? tables.map(String) : undefined
    );
    res.json(report);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Database migration failed' });
  }
});

export default router;