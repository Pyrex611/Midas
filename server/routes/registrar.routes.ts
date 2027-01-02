import { Router } from 'express';
import { requireScopeIfApiKey, requireSessionOnly } from '../middleware/dualAuth.middleware';
import {
  searchDomains,
  getContactSchema,
  buyDomain,
  listDomainOrders,
  getDomainOrder,
  renewDomain,
  listDomainDnsRecords,
  createDomainDnsRecord,
  updateDomainDnsRecord,
  deleteDomainDnsRecord,
} from '../controllers/registrar.controller';

const router = Router();
const read = requireScopeIfApiKey('domains:read');
const write = requireScopeIfApiKey('domains:write');

router.post('/search', read, searchDomains);
router.get('/search', read, searchDomains);
router.get('/contact-schema', read, getContactSchema);

router.get('/orders', read, listDomainOrders);
router.get('/orders/:id', read, getDomainOrder);

// Purchases/renewals spend platform money, so they stay dashboard-session only (no API keys/OAuth).
router.post('/domains/:domain/buy', requireSessionOnly, buyDomain);
router.post('/domains/:domain/renew', requireSessionOnly, renewDomain);

router.get('/domains/:domain/records', read, listDomainDnsRecords);
router.post('/domains/:domain/records', write, createDomainDnsRecord);
router.patch('/domains/:domain/records/:recordId', write, updateDomainDnsRecord);
router.delete('/domains/:domain/records/:recordId', write, deleteDomainDnsRecord);

export default router;
