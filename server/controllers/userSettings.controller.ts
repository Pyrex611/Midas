import { Response, NextFunction } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import prisma from '../lib/prisma';
import { encrypt, tryDecrypt } from '../lib/encryption';

export const getSettings = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const settings = await prisma.userSettings.findUnique({
      where: { userId },
    });

    if (!settings) {
      return res.json({
        hasAiApiKey: false,
        aiKeyDecryptionFailed: false,
        brandingEnabled: false,
        digestEnabled: true,
        antiSlopEnabled: true,
        bannedLexicon: [],
        publicHandle: null,
        onboardingPersona: null,
        onboardingCompletedAt: null,
      });
    }

    const { aiApiKeyEncrypted, ...safeSettings } = settings;
    const aiKeyDecryptionFailed = Boolean(aiApiKeyEncrypted) && !tryDecrypt(aiApiKeyEncrypted);

    res.json({
      ...safeSettings,
      hasAiApiKey: Boolean(aiApiKeyEncrypted),
      aiKeyDecryptionFailed,
    });
  } catch (error) {
    next(error);
  }
};

const VALID_PERIODS = ['hour', 'day'] as const;
const VALID_PROVIDERS = ['gemini', 'openrouter', 'aigateway', 'openai', 'deepseek', 'ollama', 'mock'] as const;
const VALID_PERSONAS = ['TOWN_CRIER', 'OUTBOUND', 'HYBRID'] as const;

export const updateSettings = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const {
      sendLimit,
      sendPeriod,
      companyName,
      physicalAddress,
      customOptOutText,
      publicHandle,
      digestEnabled,
      voicePersona,
      antiSlopEnabled,
      bannedLexicon,
      defaultAuthorName,
      onboardingPersona,
      completeOnboarding,
      aiProvider,
      aiModel,
      aiApiKey,
      clearAiApiKey,
      aiGatewayUrl,
      brandColorHex,
      brandInitials,
      logoUrl,
      brandingEnabled,
      dedicatedNewsletterSenderId,
    } = req.body;

    const data: Record<string, any> = {};

    if (sendLimit !== undefined) {
      const n = Number(sendLimit);
      if (sendLimit !== null && (!Number.isInteger(n) || n <= 0)) {
        return res.status(400).json({ error: 'sendLimit must be a positive integer' });
      }
      data.sendLimit = sendLimit === null ? null : n;
    }

    if (sendPeriod !== undefined) {
      if (sendPeriod !== null && !VALID_PERIODS.includes(sendPeriod)) {
        return res.status(400).json({ error: `sendPeriod must be one of: ${VALID_PERIODS.join(', ')}` });
      }
      data.sendPeriod = sendPeriod;
    }

    if (publicHandle !== undefined) {
      if (!publicHandle || !String(publicHandle).trim()) {
        data.publicHandle = null;
      } else {
        const cleanHandle = String(publicHandle).trim().toLowerCase();
        if (!/^[a-z0-9-]{3,40}$/.test(cleanHandle)) {
          return res.status(400).json({
            error: 'Public handle must be 3–40 characters using lowercase letters, numbers, and hyphens only.',
          });
        }
        data.publicHandle = cleanHandle;
      }
    }

    if (digestEnabled !== undefined) {
      data.digestEnabled = Boolean(digestEnabled);
    }

    if (antiSlopEnabled !== undefined) {
      data.antiSlopEnabled = Boolean(antiSlopEnabled);
    }

    if (Array.isArray(bannedLexicon)) {
      data.bannedLexicon = bannedLexicon.map((w) => String(w).trim().toLowerCase()).filter(Boolean).slice(0, 100);
    }

    if (voicePersona !== undefined) {
      data.voicePersona = voicePersona || null;
    }

    if (defaultAuthorName !== undefined) {
      data.defaultAuthorName = typeof defaultAuthorName === 'string' && defaultAuthorName.trim() ? defaultAuthorName.trim() : null;
    }

    if (onboardingPersona !== undefined) {
      if (onboardingPersona !== null && !VALID_PERSONAS.includes(onboardingPersona)) {
        return res.status(400).json({ error: `onboardingPersona must be one of: ${VALID_PERSONAS.join(', ')}` });
      }
      data.onboardingPersona = onboardingPersona;
    }

    if (completeOnboarding === true) {
      data.onboardingCompletedAt = new Date();
    }

    if (companyName !== undefined) {
      data.companyName = typeof companyName === 'string' ? companyName.trim() : null;
    }

    if (physicalAddress !== undefined) {
      data.physicalAddress = typeof physicalAddress === 'string' ? physicalAddress.trim() : null;
    }

    if (customOptOutText !== undefined) {
      data.customOptOutText = typeof customOptOutText === 'string' ? customOptOutText.trim() : null;
    }

    if (brandColorHex !== undefined) {
      data.brandColorHex = typeof brandColorHex === 'string' ? brandColorHex.trim() : null;
    }
    if (brandInitials !== undefined) {
      data.brandInitials = typeof brandInitials === 'string' ? brandInitials.trim().slice(0, 4) : null;
    }
    if (logoUrl !== undefined) {
      data.logoUrl = typeof logoUrl === 'string' ? logoUrl.trim() : null;
    }
    if (brandingEnabled !== undefined) {
      data.brandingEnabled = Boolean(brandingEnabled);
    }

    if (dedicatedNewsletterSenderId !== undefined) {
      if (!dedicatedNewsletterSenderId) {
        data.dedicatedNewsletterSenderId = null;
      } else {
        const sender = await prisma.sender.findFirst({
          where: { id: String(dedicatedNewsletterSenderId).trim(), userId },
          select: { id: true },
        });
        if (!sender) {
          return res.status(404).json({ error: 'Selected dedicated newsletter sender not found on your account' });
        }
        data.dedicatedNewsletterSenderId = sender.id;
      }
    }

    if (aiProvider !== undefined) {
      if (aiProvider !== null && !VALID_PROVIDERS.includes(aiProvider)) {
        return res.status(400).json({ error: `aiProvider must be one of: ${VALID_PROVIDERS.join(', ')}` });
      }
      data.aiProvider = aiProvider;
    }

    if (aiModel !== undefined) {
      data.aiModel = typeof aiModel === 'string' && aiModel.trim() ? aiModel.trim() : null;
    }

    if (aiGatewayUrl !== undefined) {
      data.aiGatewayUrl = typeof aiGatewayUrl === 'string' && aiGatewayUrl.trim() ? aiGatewayUrl.trim() : null;
    }

    if (aiApiKey && typeof aiApiKey === 'string' && aiApiKey.trim()) {
      data.aiApiKeyEncrypted = encrypt(aiApiKey.trim());
    } else if (clearAiApiKey === true) {
      data.aiApiKeyEncrypted = null;
    }

    const settings = await prisma.userSettings.upsert({
      where: { userId },
      update: data,
      create: { userId, ...data },
    });

    const { aiApiKeyEncrypted, ...safeSettings } = settings;
    res.json({
      ...safeSettings,
      hasAiApiKey: Boolean(aiApiKeyEncrypted),
      aiKeyDecryptionFailed: false,
    });
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'This public handle (/g/handle) is already claimed by another workspace.' });
    }
    next(error);
  }
};