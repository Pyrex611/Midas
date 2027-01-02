import { Router } from 'express';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';
import {
  listCatalogSources,
  createCatalogSource,
  syncCatalogSource,
  listCatalogItems,
  listMediaAssets,
} from '../controllers/merchandising.controller';

const router = Router();
const read = requireScopeIfApiKey('town_crier:read');
const write = requireScopeIfApiKey('town_crier:write');

router.get('/sources', read, listCatalogSources);
router.post('/sources', write, createCatalogSource);
router.post('/sources/:id/sync', write, syncCatalogSource);
router.get('/items', read, listCatalogItems);
router.get('/media', read, listMediaAssets);

export default router;
