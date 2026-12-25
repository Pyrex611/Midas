import { Router, Response } from 'express';
import { AuthRequest } from '../middleware/auth.middleware';
import { requireScopeIfApiKey } from '../middleware/dualAuth.middleware';
import { idempotencyGuard } from '../middleware/idempotency.middleware';
import { imageGenerationService, ImageGenerationContext } from '../services/imageGeneration.service';

const router = Router();

router.post('/generate', requireScopeIfApiKey('campaigns:write'), idempotencyGuard(), async (req: AuthRequest, res: Response) => {
  try {
    const body = req.body || {};
    const context: ImageGenerationContext = {
      title: typeof body.title === 'string' ? body.title : undefined,
      summary: typeof body.summary === 'string' ? body.summary : undefined,
      sectionHeading: typeof body.sectionHeading === 'string' ? body.sectionHeading : undefined,
      audience: typeof body.audience === 'string' ? body.audience : undefined,
      niche: typeof body.niche === 'string' ? body.niche : undefined,
      keywords: Array.isArray(body.keywords) ? body.keywords.slice(0, 8).map(String) : undefined,
      brandColors: Array.isArray(body.brandColors) ? body.brandColors.slice(0, 4).map(String) : undefined,
      style: body.style,
      aspectRatio: body.aspectRatio,
      variant: body.variant,
    };
    const image = await imageGenerationService.generate(req.user!.id, context);
    res.status(201).json(image);
  } catch (err: any) {
    const message = String(err?.message || 'Image generation failed');
    const status = /credit/i.test(message) ? 402 : /needs GEMINI_API_KEY|No Gemini|No OpenAI/i.test(message) ? 503 : 400;
    res.status(status).json({ error: message });
  }
});

export default router;
