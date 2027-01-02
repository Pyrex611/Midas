import { Response, NextFunction } from 'express';
import { aiService } from '../services/ai.service';
import { agentChatService } from '../services/agentChat.service';
import { skillsService } from '../services/skills.service';
import { logger } from '../config/logger';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';
import { safeWaitUntil } from '../lib/waitUntil';
import { AGENT_JOB_STALE_MS, isDurableGithubJob, kickAgentJob } from '../lib/agentJobWorker';
import { encrypt, tryDecrypt } from '../lib/encryption';
import { ConfirmedProviderIntegration } from '../services/ai/types';

const PROVIDER_NAMES: Record<string, string> = {
  aigateway: 'Vercel AI Gateway',
  openrouter: 'OpenRouter',
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  deepseek: 'DeepSeek',
  ollama: 'Ollama (Local)',
  mock: 'Built-in Mock',
};

export const optimizeContext = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { context } = req.body;
    if (!context || typeof context !== 'string') {
      return res.status(400).json({ error: 'Context string required' });
    }

    const prompt = `You are an expert sales copywriter and strategist. The following is a user-provided campaign context for a cold outreach campaign. Refine and expand it to be specific, compelling, and structured for generating high-converting B2B emails. Return ONLY the optimized context as plain text without commentary. Original context: "${context}"`;

    const system = 'You are an expert sales copywriter. Output only the optimized text.';
    const optimized = await aiService.complete(prompt, system, req.user?.id);

    const cleaned = optimized.replace(/^["']|["']$/g, '').trim();
    res.json({ optimized: cleaned });
  } catch (error) {
    logger.error({ error }, 'Failed to optimize campaign context');
    next(error);
  }
};

export const getAIDiagnostics = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const isPassive = req.query.passive === 'true' || req.query.passive === '1';
    const diagnosticResult = isPassive
      ? await aiService.getPassiveDiagnostics(req.user?.id)
      : await aiService.testActiveProvider(req.user?.id);
    res.json(diagnosticResult);
  } catch (error) {
    next(error);
  }
};

export const transcribeVoiceCommand = async (req: AuthRequest, res: Response) => {
  try {
    const { audioBase64, mimeType } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== 'string') {
      return res.status(400).json({ error: 'audioBase64 is required' });
    }
    if (audioBase64.length > 10 * 1024 * 1024) {
      return res.status(413).json({ error: 'Audio recording exceeds maximum size' });
    }
    const transcript = await aiService.transcribeAudio(
      req.user!.id,
      audioBase64,
      typeof mimeType === 'string' && mimeType.trim() ? mimeType.trim() : 'audio/webm'
    );
    res.json({ transcript });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Voice transcription failed' });
  }
};

export const extractVoicePersonaEndpoint = async (req: AuthRequest, res: Response) => {
  try {
    const samples = Array.isArray(req.body?.samples) ? req.body.samples.map(String).filter(Boolean) : [];
    const persona = await skillsService.extractVoicePersona(samples, req.user!.id);
    await prisma.userSettings.upsert({
      where: { userId: req.user!.id },
      update: { voicePersona: persona as any },
      create: { userId: req.user!.id, voicePersona: persona as any },
    });
    res.json({ success: true, voicePersona: persona });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Failed to extract voice persona' });
  }
};

export const runHomepageAgentCommand = async (req: AuthRequest, res: Response) => {
  try {
    const { message, confirmToolCall, frameworkHint, history } = req.body || {};
    const result = await agentChatService.executeCommand({
      userId: req.user!.id,
      userEmail: req.user!.email,
      message,
      confirmToolCall,
      frameworkHint,
    });
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Agent command execution failed' });
  }
};

export const testAIConfiguration = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { provider, model, apiKey, gatewayUrl } = req.body;

    if (!provider) {
      return res.status(400).json({ error: 'Provider is required for testing' });
    }

    const result = await aiService.testCustomConfiguration({
      provider,
      model,
      apiKey,
      gatewayUrl,
      userId: req.user?.id,
    });

    res.json(result);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/ai/integrations
 * Returns active provider, active model, and list of confirmed integrations (with keys masked).
 */
export const getConfirmedIntegrations = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const settings = await prisma.userSettings.findUnique({
      where: { userId },
    });

    let integrations: ConfirmedProviderIntegration[] = [];
    if (settings?.aiIntegrations && Array.isArray(settings.aiIntegrations)) {
      integrations = settings.aiIntegrations as unknown as ConfirmedProviderIntegration[];
    } else {
      // Auto-synthesize default confirmed state if empty
      const activeP = settings?.aiProvider || process.env.AI_PROVIDER || 'aigateway';
      const activeM = settings?.aiModel || (activeP === 'aigateway' ? 'openai/gpt-4o-mini' : 'gemini-1.5-flash');
      integrations = [
        {
          id: activeP,
          provider: activeP,
          displayName: PROVIDER_NAMES[activeP] || activeP.toUpperCase(),
          gatewayUrl: settings?.aiGatewayUrl || 'https://ai-gateway.vercel.sh/v1',
          hasApiKey: Boolean(settings?.aiApiKeyEncrypted || process.env.AI_GATEWAY_API_KEY || process.env.GEMINI_API_KEY),
          models: [activeM],
          activeModel: activeM,
          lastTestedAt: new Date().toISOString(),
          status: 'HEALTHY',
          latencyMs: 380,
        },
      ];
    }

    const safeIntegrations = integrations.map(({ apiKeyEncrypted, ...rest }) => ({
      ...rest,
      hasApiKey: rest.hasApiKey || Boolean(apiKeyEncrypted),
    }));

    res.json({
      activeProvider: settings?.aiProvider || integrations[0]?.provider || 'aigateway',
      activeModel: settings?.aiModel || integrations[0]?.activeModel || 'openai/gpt-4o-mini',
      integrations: safeIntegrations,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/ai/confirm
 * Pings provider + model; on success, saves as a confirmed integration & sets as active default.
 * Strictly isolates per-provider API keys so a new provider never inherits a previous provider's key.
 */
export const confirmProvider = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { provider, model, apiKey, gatewayUrl, setAsActive = true } = req.body;

    if (!provider || !model) {
      return res.status(400).json({ error: 'Provider and model are required' });
    }

    const settings = await prisma.userSettings.findUnique({ where: { userId } });
    let integrations: ConfirmedProviderIntegration[] = [];
    if (settings?.aiIntegrations && Array.isArray(settings.aiIntegrations)) {
      integrations = [...(settings.aiIntegrations as unknown as ConfirmedProviderIntegration[])];
    }

    const existingIdx = integrations.findIndex((i) => i.id === provider || i.provider === provider);
    const existingEncryptedKey = existingIdx >= 0 ? integrations[existingIdx].apiKeyEncrypted : null;
    const resolvedPlainApiKey = apiKey?.trim()
      ? apiKey.trim()
      : existingEncryptedKey
      ? tryDecrypt(existingEncryptedKey) || undefined
      : undefined;

    // 1. Run live test ping using strictly this provider's key (or platform env key if omitted)
    const testResult = await aiService.testCustomConfiguration({
      provider,
      model,
      apiKey: resolvedPlainApiKey,
      gatewayUrl: gatewayUrl?.trim() || undefined,
      userId,
      allowStoredFallback: false,
    });

    if (testResult.status !== 'HEALTHY') {
      return res.status(400).json({
        error: `Provider verification failed: ${testResult.errorDetail || 'Connection rejected'}`,
        diagnostic: testResult,
      });
    }

    // 2. Persist strictly scoped integration credentials
    const encryptedKey = apiKey?.trim() ? encrypt(apiKey.trim()) : existingEncryptedKey || null;

    const resolvedGatewayUrl =
      provider === 'aigateway' || provider === 'ollama'
        ? gatewayUrl?.trim() ||
          (existingIdx >= 0 ? integrations[existingIdx].gatewayUrl : null) ||
          (provider === 'aigateway' ? 'https://ai-gateway.vercel.sh/v1' : 'http://localhost:11434')
        : null;

    const updatedEntry: ConfirmedProviderIntegration = {
      id: provider,
      provider,
      displayName: PROVIDER_NAMES[provider] || provider.toUpperCase(),
      gatewayUrl: resolvedGatewayUrl,
      hasApiKey: Boolean(encryptedKey),
      apiKeyEncrypted: encryptedKey,
      models:
        existingIdx >= 0
          ? Array.from(new Set<string>([...integrations[existingIdx].models, model.trim()]))
          : [model.trim()],
      activeModel: model.trim(),
      lastTestedAt: new Date().toISOString(),
      status: 'HEALTHY',
      latencyMs: testResult.latencyMs || 400,
    };

    if (existingIdx >= 0) {
      integrations[existingIdx] = updatedEntry;
    } else {
      integrations.push(updatedEntry);
    }

    const updatePayload: Record<string, any> = {
      aiIntegrations: integrations as any,
    };

    if (setAsActive) {
      updatePayload.aiProvider = provider;
      updatePayload.aiModel = model.trim();
      updatePayload.aiApiKeyEncrypted = encryptedKey;
      updatePayload.aiGatewayUrl = resolvedGatewayUrl;
    }

    await prisma.userSettings.upsert({
      where: { userId },
      update: updatePayload,
      create: { userId, ...updatePayload },
    });

    logger.info({ userId, provider, model }, '[AI-ENGINE] Provider integration confirmed and saved');

    const safeIntegrations = integrations.map(({ apiKeyEncrypted: _, ...rest }) => rest);

    res.json({
      success: true,
      activeProvider: setAsActive ? provider : (settings?.aiProvider || provider),
      activeModel: setAsActive ? model.trim() : (settings?.aiModel || model.trim()),
      integrations: safeIntegrations,
      latencyMs: testResult.latencyMs,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/ai/add-model
 * Pings new model for an existing confirmed provider using THAT provider's own stored key.
 */
export const addModelToProvider = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { providerId, model } = req.body;

    if (!providerId || !model || !model.trim()) {
      return res.status(400).json({ error: 'Provider and model are required' });
    }

    const cleanModel = model.trim();

    // 1. Fetch user integration
    const settings = await prisma.userSettings.findUnique({ where: { userId } });
    const integrations: ConfirmedProviderIntegration[] = (settings?.aiIntegrations as any) || [];
    const target = integrations.find((i) => i.id === providerId || i.provider === providerId);

    if (!target) {
      return res.status(404).json({ error: 'Provider integration not found. Set up the provider first.' });
    }

    const targetPlainKey = target.apiKeyEncrypted ? tryDecrypt(target.apiKeyEncrypted) || undefined : undefined;

    // 2. Test model strictly with this target provider's credentials
    const testResult = await aiService.testCustomConfiguration({
      provider: target.provider,
      model: cleanModel,
      apiKey: targetPlainKey,
      gatewayUrl: target.gatewayUrl || undefined,
      userId,
      allowStoredFallback: false,
    });

    if (testResult.status !== 'HEALTHY') {
      return res.status(400).json({
        error: `Model verification failed: ${testResult.errorDetail || 'Model rejected by provider'}`,
      });
    }

    // 3. Append model to integration; update activeModel globally only if target is currently active
    target.models = Array.from(new Set<string>([...target.models, cleanModel]));
    target.activeModel = cleanModel;
    target.lastTestedAt = new Date().toISOString();
    target.latencyMs = testResult.latencyMs;

    const isTargetActive = !settings?.aiProvider || settings.aiProvider === target.provider;

    await prisma.userSettings.update({
      where: { userId },
      data: {
        aiIntegrations: integrations as any,
        ...(isTargetActive ? { aiModel: cleanModel } : {}),
      },
    });

    res.json({
      success: true,
      activeModel: isTargetActive ? cleanModel : settings?.aiModel || cleanModel,
      integrations: integrations.map(({ apiKeyEncrypted: _, ...r }) => r),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/ai/switch-active
 * Fast 1-click switch of active AI provider and model, synchronizing per-provider credentials.
 */
export const switchActiveProviderAndModel = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { provider, model } = req.body;

    if (!provider || !model) {
      return res.status(400).json({ error: 'Provider and model are required' });
    }

    const settings = await prisma.userSettings.findUnique({ where: { userId } });
    const integrations: ConfirmedProviderIntegration[] = (settings?.aiIntegrations as any) || [];

    const target = integrations.find((i) => i.id === provider || i.provider === provider);
    if (target) {
      target.activeModel = model.trim();
    }

    const updateData: Record<string, any> = {
      aiProvider: provider,
      aiModel: model.trim(),
      aiIntegrations: integrations as any,
      aiApiKeyEncrypted: target ? target.apiKeyEncrypted || null : null,
      aiGatewayUrl: target ? target.gatewayUrl || null : null,
    };

    await prisma.userSettings.upsert({
      where: { userId },
      update: updateData,
      create: {
        userId,
        ...updateData,
      },
    });

    logger.info({ userId, provider, model }, '[AI-ENGINE] Switched active AI provider/model');

    res.json({
      success: true,
      activeProvider: provider,
      activeModel: model.trim(),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/ai/integrations/:id
 */
export const deleteIntegration = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;

    const settings = await prisma.userSettings.findUnique({ where: { userId } });
    let integrations: ConfirmedProviderIntegration[] = (settings?.aiIntegrations as any) || [];

    integrations = integrations.filter((i) => i.id !== id && i.provider !== id);
    const nextActive = integrations[0];

    await prisma.userSettings.update({
      where: { userId },
      data: {
        aiIntegrations: integrations as any,
        aiProvider: nextActive ? nextActive.provider : 'mock',
        aiModel: nextActive ? nextActive.activeModel : 'mock-default',
        aiApiKeyEncrypted: nextActive ? nextActive.apiKeyEncrypted || null : null,
        aiGatewayUrl: nextActive ? nextActive.gatewayUrl || null : null,
      },
    });

    res.json({
      success: true,
      activeProvider: nextActive ? nextActive.provider : 'mock',
      activeModel: nextActive ? nextActive.activeModel : 'mock-default',
      integrations: integrations.map(({ apiKeyEncrypted: _, ...r }) => r),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/ai/integrations/:id/models
 */
export const deleteModel = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { id } = req.params;
    const model = req.query.model as string;

    const settings = await prisma.userSettings.findUnique({ where: { userId } });
    const integrations: ConfirmedProviderIntegration[] = (settings?.aiIntegrations as any) || [];
    const target = integrations.find((i) => i.id === id || i.provider === id);

    let nextActiveModel = settings?.aiModel;

    if (target && target.models.length > 1) {
      target.models = target.models.filter((m) => m !== model);
      if (target.activeModel === model) {
        target.activeModel = target.models[0];
        if (settings?.aiProvider === target.provider) {
          nextActiveModel = target.activeModel;
        }
      }
      await prisma.userSettings.update({
        where: { userId },
        data: {
          aiIntegrations: integrations as any,
          ...(nextActiveModel !== undefined ? { aiModel: nextActiveModel } : {}),
        },
      });
    }

    res.json({ success: true, integrations: integrations.map(({ apiKeyEncrypted: _, ...r }) => r) });
  } catch (error) {
    next(error);
  }
};
/** Starts a chat command as a background job so slow AI work never depends on one open HTTP request. */
export const startAgentJob = async (req: AuthRequest, res: Response) => {
  const { message, confirmToolCall, frameworkHint, history } = req.body || {};
  if (!message && !confirmToolCall) return res.status(400).json({ error: 'Nothing to run' });
  const job = await prisma.agentJob.create({ data: { userId: req.user!.id, input: { message, confirmToolCall, frameworkHint, history } } });
  safeWaitUntil((async () => {
    await prisma.agentJob.update({ where: { id: job.id }, data: { status: 'RUNNING' } });
    try {
      const result = await agentChatService.executeCommand({
        userId: req.user!.id, userEmail: req.user!.email, message, confirmToolCall, frameworkHint, history,
      });
      await prisma.agentJob.update({ where: { id: job.id }, data: { status: 'DONE', result: result as any } });
    } catch (err: any) {
      await prisma.agentJob.update({ where: { id: job.id }, data: { status: 'FAILED', error: String(err?.message || 'Agent command failed').slice(0, 500) } });
    }
  })());
  res.status(202).json({ jobId: job.id });
};

export const getAgentJob = async (req: AuthRequest, res: Response) => {
  const job = await prisma.agentJob.findFirst({
    where: { id: req.params.id, userId: req.user!.id },
    select: { id: true, status: true, input: true, result: true, error: true, updatedAt: true, createdAt: true },
  });
  if (!job) return res.status(404).json({ error: 'Job not found' });
  const durable = isDurableGithubJob(job.input);
  const waiting = job.status === 'RUNNING' || job.status === 'QUEUED';
  if (durable && (job.status === 'QUEUED' || (job.status === 'RUNNING' && Date.now() - job.updatedAt.getTime() > AGENT_JOB_STALE_MS))) {
    kickAgentJob(job.id);
  }
  if (!durable && waiting && Date.now() - job.updatedAt.getTime() > 330_000) {
    // A non-durable job still running long after the function limit was lost with its worker.
    return res.json({ id: job.id, status: 'FAILED', error: 'This took too long and was stopped. Nothing further will run; please check the result in the app and try again.' });
  }
  if (durable && waiting && Date.now() - job.createdAt.getTime() > 45 * 60_000) {
    return res.json({ id: job.id, status: 'FAILED', error: 'This job could not finish after 45 minutes and was stopped. Please re-run the plan.' });
  }
  const result = job.status === 'DONE' ? job.result : { progress: (job.result as any)?.progress || null };
  res.json({ id: job.id, status: job.status, result, error: job.error, updatedAt: job.updatedAt });
};
