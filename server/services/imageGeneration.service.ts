import crypto from 'crypto';
import { blobService } from './blob.service';
import { planGuardService } from './billing/planGuard.service';
import { aiService } from './ai.service';
import { inspectUploadBytes, stripImageMetadata } from './fileSafety.service';

export type ImageStyle = 'editorial-photo' | 'editorial-illustration' | 'minimal-3d';
export type ImageAspectRatio = '16:9' | '4:3' | '1:1' | '3:4' | '9:16';

export interface ImageGenerationContext {
  title?: string;
  summary?: string;
  sectionHeading?: string;
  audience?: string;
  niche?: string;
  keywords?: string[];
  brandColors?: string[];
  style?: ImageStyle;
  aspectRatio?: ImageAspectRatio;
  variant?: number;
}

export interface GeneratedImage {
  url: string;
  alt: string;
  prompt: string;
  provider: 'gemini' | 'openai';
  model: string;
  style: ImageStyle;
  aspectRatio: ImageAspectRatio;
  mimeType: string;
  bytes: number;
  creditsUsed: number;
}

export const IMAGE_GENERATION_CREDITS = 5;

const STYLES: ImageStyle[] = ['editorial-photo', 'editorial-illustration', 'minimal-3d'];
const ASPECTS: ImageAspectRatio[] = ['16:9', '4:3', '1:1', '3:4', '9:16'];

const STYLE_DIRECTIVES: Record<ImageStyle, string> = {
  'editorial-photo':
    'Photorealistic editorial photograph shot on a 35mm lens with soft natural light, shallow depth of field, believable textures and a calm, premium magazine feel.',
  'editorial-illustration':
    'Refined editorial illustration with clean vector-like shapes, subtle paper grain, layered depth and a restrained two-tone color story.',
  'minimal-3d':
    'Minimalist 3D render with matte materials, soft studio lighting, gentle grounded shadows and generous negative space.',
};

const HARD_RULES = [
  'Create a single, self-contained, full-frame scene with one clear focal point and natural depth.',
  'Absolutely no text, letters, numbers, captions, logos, watermarks, signatures or user-interface elements.',
  'No charts, dashboards or screens showing legible data.',
  'Do not depict any real or identifiable person, celebrity or brand.',
  'If humans appear, show only distant silhouettes, people seen from behind, or hands at work.',
  'Avoid hospitals, patients, syringes, injuries or distressing medical imagery.',
  'No collage, split panels, borders or picture frames.',
].join(' ');

function sanitizeFragment(value: unknown, max = 220): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function sanitizeList(values: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(values)) return [];
  return values
    .map((v) => sanitizeFragment(v, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function normalizeContext(input: ImageGenerationContext) {
  const style: ImageStyle = STYLES.includes(input.style as ImageStyle) ? (input.style as ImageStyle) : 'editorial-photo';
  const aspectRatio: ImageAspectRatio = ASPECTS.includes(input.aspectRatio as ImageAspectRatio)
    ? (input.aspectRatio as ImageAspectRatio)
    : '16:9';
  const variant = Math.min(8, Math.max(0, Math.floor(Number(input.variant) || 0)));
  return {
    title: sanitizeFragment(input.title, 160),
    summary: sanitizeFragment(input.summary, 320),
    sectionHeading: sanitizeFragment(input.sectionHeading, 160),
    audience: sanitizeFragment(input.audience, 120),
    niche: sanitizeFragment(input.niche, 120),
    keywords: sanitizeList(input.keywords, 8, 48),
    brandColors: sanitizeList(input.brandColors, 4, 24),
    style,
    aspectRatio,
    variant,
  };
}

export function buildImagePrompt(input: ImageGenerationContext): string {
  const ctx = normalizeContext(input);
  const subject = ctx.sectionHeading
    ? `It illustrates the section "${ctx.sectionHeading}".`
    : ctx.title
      ? `It is concept imagery for "${ctx.title}".`
      : 'It illustrates the central idea of the story.';
  const audience = ctx.audience ? ` The intended reader is ${ctx.audience}.` : '';
  const niche = ctx.niche ? ` Field: ${ctx.niche}.` : '';
  const story = ctx.summary ? ` Story context: ${ctx.summary}.` : '';
  const themes = ctx.keywords.length
    ? ` Themes to express visually (never as words): ${ctx.keywords.join(', ')}.`
    : '';
  const palette = ctx.brandColors.length
    ? ` Lean the color palette toward ${ctx.brandColors.join(', ')} without making it look like a flat brand template.`
    : '';
  const variant = ctx.variant > 0
    ? ` Variant ${ctx.variant}: change the camera angle, lighting and composition from earlier attempts while keeping the same subject.`
    : '';

  return `${STYLE_DIRECTIVES[ctx.style]}${niche}${audience} ${subject}${story}${themes}${palette} ${HARD_RULES}${variant}`.trim();
}

export function buildImageAltText(input: ImageGenerationContext): string {
  const ctx = normalizeContext(input);
  const prefix =
    ctx.style === 'editorial-photo'
      ? 'Editorial photo'
      : ctx.style === 'editorial-illustration'
        ? 'Editorial illustration'
        : 'Minimal 3D illustration';
  const focus = ctx.sectionHeading || ctx.title || ctx.keywords[0] || 'the article topic';
  const subject = ctx.title && ctx.sectionHeading ? ` for "${ctx.title}"` : '';
  const keywordNote = ctx.keywords.length > 1 ? `, evoking ${ctx.keywords.slice(0, 3).join(', ')}` : '';
  return `${prefix} of ${focus}${subject}${keywordNote}.`.replace(/\s+/g, ' ').slice(0, 160);
}

function openAiSizeFor(aspect: ImageAspectRatio): string {
  if (aspect === '1:1') return '1024x1024';
  if (aspect === '3:4' || aspect === '9:16') return '1024x1536';
  return '1536x1024';
}

function normalizeImageMime(mimeType: string): string {
  const base = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg' || base === 'image/pjpeg') return 'image/jpeg';
  return base || 'image/png';
}

class ImageGenerationService {
  private async generateWithGemini(prompt: string, userId: string): Promise<{ buffer: Buffer; mimeType: string; model: string }> {
    const key = await aiService.resolveGeminiKey(userId);
    if (!key) throw new Error('No Gemini key available');
    const model = (process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image').replace(/^google\//, '').trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key.trim())}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
      }),
      signal: AbortSignal.timeout(90_000),
    });

    const raw = await response.text();
    if (!response.ok) {
      let detail = raw.slice(0, 300);
      try {
        const parsed = JSON.parse(raw);
        detail = parsed?.error?.message || detail;
      } catch {}
      throw new Error(`Gemini image API error (${response.status}): ${detail}`);
    }

    const data = JSON.parse(raw);
    const parts: any[] = data?.candidates?.[0]?.content?.parts || [];
    const inline = parts.find((p) => p?.inlineData?.data || p?.inline_data?.data);
    const b64 = inline?.inlineData?.data || inline?.inline_data?.data;
    const mimeType = normalizeImageMime(inline?.inlineData?.mimeType || inline?.inline_data?.mime_type || 'image/png');
    if (!b64) {
      const reason = data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || 'no image part returned';
      throw new Error(`Gemini returned no image (${reason}). Try rephrasing the title or context.`);
    }
    const buffer = Buffer.from(b64, 'base64');
    if (buffer.length < 512) throw new Error('Gemini returned an empty image.');
    return { buffer, mimeType, model };
  }

  private async generateWithOpenAI(prompt: string, aspect: ImageAspectRatio): Promise<{ buffer: Buffer; mimeType: string; model: string }> {
    const key = process.env.OPENAI_API_KEY?.trim();
    if (!key) throw new Error('No OpenAI key available');
    const model = (process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1').trim();

    const response = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, prompt, size: openAiSizeFor(aspect), n: 1 }),
      signal: AbortSignal.timeout(90_000),
    });

    const raw = await response.text();
    if (!response.ok) {
      let detail = raw.slice(0, 300);
      try {
        const parsed = JSON.parse(raw);
        detail = parsed?.error?.message || detail;
      } catch {}
      throw new Error(`OpenAI image API error (${response.status}): ${detail}`);
    }

    const data = JSON.parse(raw);
    const b64 = data?.data?.[0]?.b64_json;
    if (!b64) throw new Error('OpenAI returned no image data.');
    return { buffer: Buffer.from(b64, 'base64'), mimeType: 'image/png', model };
  }

  async generate(userId: string, input: ImageGenerationContext): Promise<GeneratedImage> {
    const normalized = normalizeContext(input);
    if (!normalized.title && !normalized.summary && !normalized.sectionHeading && normalized.keywords.length === 0) {
      throw new Error('Provide at least a title, summary, section heading or keywords so the image matches the content.');
    }

    const prompt = buildImagePrompt(input);
    const alt = buildImageAltText(input);

    const canGemini = Boolean(await aiService.resolveGeminiKey(userId).catch(() => null));
    const canOpenAI = Boolean(process.env.OPENAI_API_KEY?.trim());
    if (!canGemini && !canOpenAI) {
      throw new Error('AI image generation needs GEMINI_API_KEY (or a connected Gemini key in Settings) or OPENAI_API_KEY.');
    }

    const attempts: Array<{ provider: 'gemini' | 'openai'; run: () => Promise<{ buffer: Buffer; mimeType: string; model: string }> }> = [];
    if (canGemini) attempts.push({ provider: 'gemini', run: () => this.generateWithGemini(prompt, userId) });
    if (canOpenAI) attempts.push({ provider: 'openai', run: () => this.generateWithOpenAI(prompt, normalized.aspectRatio) });

    let produced: { provider: 'gemini' | 'openai'; buffer: Buffer; mimeType: string; model: string } | null = null;
    const errors: string[] = [];
    for (const attempt of attempts) {
      try {
        const out = await attempt.run();
        produced = { provider: attempt.provider, ...out };
        break;
      } catch (err: any) {
        errors.push(`${attempt.provider}: ${err?.message || 'failed'}`);
      }
    }
    if (!produced) throw new Error(`Image generation failed. ${errors.join(' | ').slice(0, 400)}`);

    const sniffName = produced.mimeType === 'image/jpeg' ? 'image.jpg' : produced.mimeType === 'image/webp' ? 'image.webp' : produced.mimeType === 'image/gif' ? 'image.gif' : 'image.png';
    let inspected;
    try {
      inspected = inspectUploadBytes(produced.buffer, sniffName);
      if (inspected.kind !== 'IMAGE') throw new Error('not an image');
    } catch {
      throw new Error('The image provider returned an unsupported image format.');
    }
    const bytes = stripImageMetadata(produced.buffer, inspected.mimeType);

    const digest = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 24);
    const storagePath = `ai-images/${userId}/${digest}.${inspected.extension}`;
    const url = await blobService.uploadFile(storagePath, bytes);
    // Charge only once an image exists and is stored, so provider failures cost nothing.
    await planGuardService.consumeAiCredits(userId, IMAGE_GENERATION_CREDITS, true);

    return {
      url,
      alt,
      prompt,
      provider: produced.provider,
      model: produced.model,
      style: normalized.style,
      aspectRatio: normalized.aspectRatio,
      mimeType: inspected.mimeType,
      bytes: bytes.length,
      creditsUsed: IMAGE_GENERATION_CREDITS,
    };
  }
}

export const imageGenerationService = new ImageGenerationService();
