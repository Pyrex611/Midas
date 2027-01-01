import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { ApiKeyRequest } from '../middleware/apiKeyAuth.middleware';
import { transactionalService, TxError, TxContext } from '../services/transactional.service';

function txOpts(req: AuthRequest & Partial<ApiKeyRequest>) {
  return {
    userEmail: req.user?.email,
    keyId: (req as ApiKeyRequest).apiUser?.keyId,
  };
}

function handleTxError(res: Response, next: NextFunction, err: any) {
  if (err instanceof TxError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
    });
  }
  return next(err);
}

async function contextFor(req: AuthRequest & Partial<ApiKeyRequest>, projectSlug?: string): Promise<TxContext> {
  return transactionalService.resolveContext(req.user!.id, {
    ...txOpts(req),
    projectSlug: projectSlug || (req.body?.projectSlug as string) || (req.query?.project as string) || undefined,
  });
}

export const sendTransactional = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const headerKey = typeof req.headers['idempotency-key'] === 'string' ? req.headers['idempotency-key'] : undefined;
    const result = await transactionalService.send(req.user!.id, req.body || {}, {
      ...txOpts(req),
      headerIdempotencyKey: headerKey,
    });
    const status = result.status === 'failed' ? 502 : result.status === 'duplicate' ? 200 : 201;
    res.status(status).json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const sendTransactionalTest = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const result = await transactionalService.sendTest(req.user!.id, req.body || {}, txOpts(req));
    const status = result.status === 'failed' ? 502 : 201;
    res.status(status).json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const getTransactionalUsage = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const usage = await transactionalService.usage(req.user!.id);
    res.json(usage);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const listTransactionalProjects = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const data = await transactionalService.listProjects(req.user!.id, req.user?.email);
    res.json(data);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const createTransactionalProject = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const project = await transactionalService.createProject(req.user!.id, req.body || {}, req.user?.email);
    res.status(201).json(project);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const listTransactionalTemplates = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const templates = await transactionalService.listTemplates(ctx);
    res.json({ project: { slug: ctx.project.slug, name: ctx.project.name }, templates });
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const getTransactionalTemplate = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const template = await transactionalService.getTemplate(ctx, String(req.params.slug));
    res.json(template);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const createTransactionalTemplate = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const template = await transactionalService.createTemplate(ctx, req.body || {});
    res.status(201).json(template);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const updateTransactionalTemplate = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const template = await transactionalService.updateTemplate(ctx, String(req.params.slug), req.body || {});
    res.json(template);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const deleteTransactionalTemplate = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const result = await transactionalService.deleteTemplate(ctx, String(req.params.slug));
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const seedTransactionalTemplates = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const result = await transactionalService.seedTemplates(ctx.workspaceId, ctx.project.id, ctx.userId);
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const previewTransactionalTemplate = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const result = await transactionalService.previewTemplate(ctx, String(req.params.slug), req.body?.variables || req.body || {});
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const sendTransactionalTemplateTest = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const result = await transactionalService.sendTemplateTest(ctx, String(req.params.slug), req.body?.variables || req.body || {}, req.user?.email);
    const status = result.status === 'failed' ? 502 : 201;
    res.status(status).json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const listRecipientGroups = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const groups = await transactionalService.listGroups(ctx);
    res.json({ project: { slug: ctx.project.slug, name: ctx.project.name }, groups });
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const createRecipientGroup = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const group = await transactionalService.createGroup(ctx, req.body || {});
    res.status(201).json(group);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const updateRecipientGroup = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const group = await transactionalService.updateGroup(ctx, String(req.params.slug), req.body || {});
    res.json(group);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const deleteRecipientGroup = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const result = await transactionalService.deleteGroup(ctx, String(req.params.slug));
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const listTransactionalLogs = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const q = req.query as Record<string, string | undefined>;
    const result = await transactionalService.listLogs(ctx, {
      status: q.status,
      to: q.to,
      template: q.template,
      correlationId: q.correlationId,
      from: q.from,
      toDate: q.to_date || q.toDate,
      limit: q.limit ? Number(q.limit) : undefined,
      cursor: q.cursor,
    });
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const getTransactionalLog = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const message = await transactionalService.getLog(ctx, String(req.params.id));
    res.json(message);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const retryTransactionalLog = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const result = await transactionalService.retryMessage(ctx, String(req.params.id));
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const connectTransactionalBrevo = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const result = await transactionalService.connectBrevo(req.user!.id, req.body || {}, txOpts(req));
    res.status(201).json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const getTransactionalBrevoStatus = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const domainName = typeof req.query.domain === 'string' ? req.query.domain : undefined;
    const result = await transactionalService.getBrevoStatus(req.user!.id, domainName, req.user?.email);
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const verifyTransactionalBrevo = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const result = await transactionalService.verifyBrevo(req.user!.id, req.body || {}, txOpts(req));
    res.status(result.verified ? 200 : 422).json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const handleTransactionalBrevoWebhook = async (req: any, res: Response, next: NextFunction) => {
  try {
    const token = (typeof req.query?.token === 'string' ? req.query.token : undefined) || req.headers['x-midas-brevo-token'];
    const result = await transactionalService.handleBrevoWebhook(req.body, typeof token === 'string' ? token : undefined);
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const updateTransactionalProject = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const project = await transactionalService.updateProject(req.user!.id, String(req.params.slug), req.body || {}, { userEmail: req.user?.email });
    res.json(project);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const listWorkspaceMembers = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const result = await transactionalService.listMembers(ctx);
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const addWorkspaceMember = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const member = await transactionalService.addMember(ctx, req.body || {});
    res.status(201).json(member);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const updateWorkspaceMember = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const member = await transactionalService.updateMember(ctx, String(req.params.id), req.body || {});
    res.json(member);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const removeWorkspaceMember = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const result = await transactionalService.removeMember(ctx, String(req.params.id));
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};

export const listWorkspaceAuditLogs = async (req: AuthRequest & Partial<ApiKeyRequest>, res: Response, next: NextFunction) => {
  try {
    const ctx = await contextFor(req);
    const limit = req.query?.limit ? Number(req.query.limit) : undefined;
    const result = await transactionalService.listAuditLogs(ctx, limit);
    res.json(result);
  } catch (error) {
    handleTxError(res, next, error);
  }
};
