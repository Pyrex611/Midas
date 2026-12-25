import { AIProvider, CompletionOptions } from '../types';
import { isReasoningModel } from '../utils/modelClassifier';

export class GeminiProvider implements AIProvider {
  readonly name = 'gemini';

  constructor(
    private apiKey: string = process.env.GEMINI_API_KEY || '',
    private model: string = process.env.GEMINI_MODEL || 'gemini-1.5-flash'
  ) {}

  async isAvailable(): Promise<boolean> {
    return Boolean(this.apiKey || process.env.GEMINI_API_KEY);
  }

  async complete(prompt: string, system?: string, options?: CompletionOptions): Promise<string> {
    const key = this.apiKey || process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is not configured');

    let cleanModel = (this.model || 'gemini-1.5-flash').trim();
    if (cleanModel.startsWith('google/')) {
      cleanModel = cleanModel.replace('google/', '');
    }

    const isThinking = isReasoningModel('gemini', cleanModel);

    const generationConfig: Record<string, unknown> = {
      temperature: options?.temperature ?? 0.7,
      maxOutputTokens: options?.maxOutputTokens ?? (isThinking ? 4000 : 1500),
    };

    // Gemini 2.5 Flash enables dynamic thinking by default, which silently consumes the output
    // budget and truncates long JSON/code responses unless the budget is explicitly zeroed.
    if (/^gemini-2\.5-(flash|flash-lite)/i.test(cleanModel) || (isThinking && cleanModel.includes('thinking'))) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }
    if (options?.jsonMode) generationConfig.responseMimeType = 'application/json';

    const fullPrompt = system ? `${system}\n\n${prompt}` : prompt;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${cleanModel}:generateContent?key=${key.trim()}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: fullPrompt }] }],
        generationConfig,
      }),
      signal: AbortSignal.timeout(240_000),
    });

    const rawText = await response.text();
    if (!response.ok) {
      let parsedError = rawText;
      try {
        const errorJson = JSON.parse(rawText);
        parsedError = errorJson.error?.message || errorJson.message || rawText;
      } catch {}
      throw new Error(`Gemini API error (${response.status}): ${parsedError}`);
    }

    const data = JSON.parse(rawText);
    const candidate = data.candidates?.[0];
    if (candidate?.finishReason === 'MAX_TOKENS') {
      throw new Error(`Gemini hit the output token limit (${String(generationConfig.maxOutputTokens)}) before finishing its response.`);
    }
    const text = Array.isArray(candidate?.content?.parts)
      ? candidate.content.parts
          .map((part: { text?: string; thought?: boolean }) => (part?.thought ? '' : typeof part?.text === 'string' ? part.text : ''))
          .join('')
      : '';
    if (!text) {
      const blocked = data.promptFeedback?.blockReason || candidate?.finishReason;
      throw new Error(`Gemini returned an empty response${blocked ? ` (${blocked})` : ''}. Try using "gemini-1.5-flash" or verify API key.`);
    }
    return text;
  }

  async transcribeAudio(audioBase64: string, mimeType: string = 'audio/webm'): Promise<string> {
    const key = this.apiKey || process.env.GEMINI_API_KEY;
    if (!key) throw new Error('GEMINI_API_KEY is not configured');

    const audioModel = this.model && this.model.includes('2.') ? this.model.replace(/^google\//, '') : 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${audioModel}:generateContent?key=${key.trim()}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: 'Transcribe this spoken user command verbatim into clean English text. Return ONLY the plain transcript with no quotes or extra commentary.' },
              { inline_data: { mime_type: mimeType, data: audioBase64 } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, maxOutputTokens: 500 },
      }),
      signal: AbortSignal.timeout(240_000),
    });

    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(`Gemini audio transcription failed (${response.status}): ${rawText}`);
    }
    const data = JSON.parse(rawText);
    return (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
  }
}