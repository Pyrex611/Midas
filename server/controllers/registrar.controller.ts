import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { ApiKeyRequest } from '../middleware/apiKeyAuth.middleware';
import { registrarService, RegistrarError, domainMarkupConfig } from '../services/registrar.service';

function handleError(res: Response, next: NextFunction, err: any) {
  if (err instanceof RegistrarError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
  }
  return next(err);
}

export const searchDomains = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const body = req.body?.domains ?? req.body?.names ?? req.body?.domain ?? req.query?.domains ?? req.query?.name;
    const domains = typeof body === 'string' ? body.split(',').map((s) => s.trim()).filter(Boolean) : body;
    res.json({ results: await registrarService.search(domains), currency: 'USD', markup: domainMarkupConfig() });
  } catch (err) {
    handleError(res, next, err);
  }
};

export const getContactSchema = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await registrarService.contactSchema(req.query?.domain || req.query?.name));
  } catch (err) {
    handleError(res, next, err);
  }
};

export const buyDomain = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const headerKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;
    const result = await registrarService.buy(
      req.user!.id,
      { ...(req.body || {}), domain: req.params.domain || req.body?.domain },
      { isAdmin: req.user?.isAdmin, headerIdempotencyKey: headerKey }
    );
    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (err) {
    handleError(res, next, err);
  }
};

export const listDomainOrders = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ orders: await registrarService.listOrders(req.user!.id) });
  } catch (err) {
    handleError(res, next, err);
  }
};

export const getDomainOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await registrarService.getOrder(req.user!.id, String(req.params.id || ''), { sync: req.query?.sync !== '0' });
    res.json(result);
  } catch (err) {
    handleError(res, next, err);
  }
};

export const renewDomain = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const result = await registrarService.renew(req.user!.id, req.params.domain, req.body || {}, { isAdmin: req.user?.isAdmin });
    res.status(201).json(result);
  } catch (err) {
    handleError(res, next, err);
  }
};

export const listDomainDnsRecords = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ records: await registrarService.listDnsRecords(req.user!.id, req.params.domain) });
  } catch (err) {
    handleError(res, next, err);
  }
};

export const createDomainDnsRecord = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.status(201).json(await registrarService.createDnsRecord(req.user!.id, req.params.domain, req.body || {}));
  } catch (err) {
    handleError(res, next, err);
  }
};

export const updateDomainDnsRecord = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await registrarService.updateDnsRecord(req.user!.id, req.params.domain, req.params.recordId, req.body || {}));
  } catch (err) {
    handleError(res, next, err);
  }
};

export const deleteDomainDnsRecord = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await registrarService.deleteDnsRecord(req.user!.id, req.params.domain, req.params.recordId));
  } catch (err) {
    handleError(res, next, err);
  }
};
