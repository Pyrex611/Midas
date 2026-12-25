import { AIProvider, CompletionOptions } from '../types';

export class DeepSeekProvider implements AIProvider {
  readonly name = 'deepseek';

  constructor(
    private apiKey: string = process.env.DEEPSEEK_API_KEY || '',
    private model: string = process.env.DEEPSEEK_MODEL || 'deepseek-chat'
  ) {}

  async isAvailable(): Promise<boolean> {
    return Boolean(this.apiKey || process.env.DEEPSEEK_API_KEY);
  }

  async complete(prompt: string, system?: string, options?: CompletionOptions): Promise<string> {
    const key = this.apiKey || process.env.DEEPSEEK_API_KEY;
    if (!key) throw new Error('DEEPSEEK_API_KEY is not configured');

    let cleanModel = (this.model || 'deepseek-chat').trim();
    if (cleanModel.startsWith('deepseek/')) {
      cleanModel = cleanModel.replace('deepseek/', '');
    }

    const messages = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: prompt });

    const maxOutputTokens = options?.maxOutputTokens ?? 1200;
    const requestBody: Record<string, unknown> = {
      model: cleanModel,
      messages,
      temperature: options?.temperature ?? 0.7,
      max_tokens: maxOutputTokens,
    };
    if (options?.jsonMode) requestBody.response_format = { type: 'json_object' };

    const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key.trim()}`,
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(240_000),
    });

    const rawText = await response.text();
    if (!response.ok) {
      let parsedError = rawText;
      try {
        const errorJson = JSON.parse(rawText);
        parsedError = errorJson.error?.message || errorJson.message || rawText;
      } catch {}
      throw new Error(`DeepSeek API error (${response.status}): ${parsedError}`);
    }

    const data = JSON.parse(rawText);
    const choice = data.choices?.[0];
    if (choice?.finish_reason === 'length') {
      throw new Error(`DeepSeek model "${cleanModel}" hit the output token limit (${maxOutputTokens}) before finishing its response.`);
    }
    const content = choice?.message?.content;
    if (!content) {
      throw new Error(`DeepSeek returned empty message content for model "${cleanModel}"`);
    }
    return content;
  }
}