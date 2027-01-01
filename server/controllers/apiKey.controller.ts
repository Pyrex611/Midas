import { Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { generateApiKey } from '../lib/apiKeys';
import { encrypt, tryDecrypt } from '../lib/encryption';
import { recordWorkspaceAudit } from '../lib/workspaceAudit';

const MAX_KEYS_PER_WORKSPACE = 15;

export const listWorkspaceApiKeys = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const [keys, workspace] = await Promise.all([
      prisma.apiKey.findMany({
        where: { userId, revokedAt: null },
        select: {
          id: true,
          label: true,
          keyPrefix: true,
          scopes: true,
          projectId: true,
          lastUsedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.workspace.findUnique({
        where: { ownerId: userId },
        select: { id: true, projects: { select: { id: true, slug: true, name: true } } },
      }),
    ]);
    const projectById = new Map((workspace?.projects || []).map((p) => [p.id, p]));
    res.json(
      keys.map((k) => {
        const project = k.projectId ? projectById.get(k.projectId) : null;
        return { ...k, projectSlug: project?.slug || null, projectName: project?.name || null };
      })
    );
  } catch (error) {
    next(error);
  }
};

export const createWorkspaceApiKey = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { label, scopes, projectId: rawProjectId, projectSlug: rawProjectSlug } = req.body || {};

    if (!label || typeof label !== 'string' || !label.trim()) {
      return res.status(400).json({ error: 'A label is required for this API Key' });
    }

    const currentCount = await prisma.apiKey.count({
      where: { userId, revokedAt: null },
    });

    if (currentCount >= MAX_KEYS_PER_WORKSPACE) {
      return res.status(400).json({
        error: `Workspace limit reached: You can have a maximum of ${MAX_KEYS_PER_WORKSPACE} active API keys. Revoke unused keys before creating new ones.`,
      });
    }

    const validatedScopes = Array.isArray(scopes) && scopes.length > 0 ? scopes : ['*'];

    const workspace = await prisma.workspace.findUnique({ where: { ownerId: userId }, select: { id: true } });
    let projectId: string | null = null;
    const projectRef = typeof rawProjectId === 'string' && rawProjectId.trim() ? rawProjectId.trim() : typeof rawProjectSlug === 'string' && rawProjectSlug.trim() ? rawProjectSlug.trim() : '';
    if (projectRef) {
      const project = workspace
        ? await prisma.project.findFirst({ where: { workspaceId: workspace.id, OR: [{ id: projectRef }, { slug: projectRef.toLowerCase() }] }, select: { id: true } })
        : null;
      if (!project) return res.status(404).json({ error: 'Project not found in your workspace' });
      projectId = project.id;
    }

    const { plaintextKey, keyPrefix, keyHash } = generateApiKey('midas');

    const created = await prisma.apiKey.create({
      data: {
        userId,
        label: label.trim(),
        keyPrefix,
        keyHash,
        keyEncrypted: encrypt(plaintextKey),
        scopes: validatedScopes,
        projectId,
      },
    });
    if (workspace?.id) {
      await recordWorkspaceAudit({
        workspaceId: workspace.id,
        actorId: userId,
        action: 'api_key.created',
        targetType: 'api_key',
        targetId: created.id,
        metadata: { label: created.label, scopes: created.scopes, projectId: created.projectId || null },
      });
    }

    res.status(201).json({
      id: created.id,
      label: created.label,
      keyPrefix: created.keyPrefix,
      scopes: created.scopes,
      projectId: created.projectId || null,
      plaintextKey,
      createdAt: created.createdAt,
      message: 'Save this API key safely. You can copy it again from the list later.',
    });
  } catch (error) {
    next(error);
  }
};

export const revokeWorkspaceApiKey = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const key = await prisma.apiKey.findFirst({ where: { id, userId } });
    if (!key) return res.status(404).json({ error: 'API Key not found' });

    await prisma.apiKey.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    const workspace = await prisma.workspace.findUnique({ where: { ownerId: userId }, select: { id: true } });
    if (workspace?.id) {
      await recordWorkspaceAudit({
        workspaceId: workspace.id,
        actorId: userId,
        action: 'api_key.revoked',
        targetType: 'api_key',
        targetId: key.id,
        metadata: { label: key.label, keyPrefix: key.keyPrefix },
      });
    }

    res.json({ success: true, message: 'API key revoked successfully' });
  } catch (error) {
    next(error);
  }
};
export const revealWorkspaceApiKey = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;
    const key = await prisma.apiKey.findFirst({ where: { id, userId, revokedAt: null } });
    if (!key) return res.status(404).json({ error: 'API Key not found' });
    if (!key.keyEncrypted) {
      return res.status(409).json({
        error: 'This API key was created before copy-after-creation was enabled and cannot be shown again. Create a new key to enable copying.',
      });
    }
    const plaintextKey = tryDecrypt(key.keyEncrypted);
    if (!plaintextKey) {
      return res.status(409).json({ error: 'This API key could not be decrypted with the current server encryption key. Create a new key to enable copying.' });
    }
    res.json({ id: key.id, plaintextKey });
  } catch (error) {
    next(error);
  }
};
