import { GoogleGenAI } from '@google/genai';
import {
  generateWithAntigravityQuota,
  getAntigravityOAuthStatus,
} from './horus-antigravity-oauth.ts';

export interface AntigravityRunOptions {
  prompt: string;
  previousInteractionId?: string;
  images?: Array<{ mimeType: string; base64: string }>;
  instant?: boolean;
}

export interface AntigravityStepSummary {
  type: string;
  text?: string;
  name?: string;
  summary?: string;
}

export interface AntigravityRunResult {
  interactionId: string;
  text: string;
  steps: AntigravityStepSummary[];
}

export async function runAntigravityInteraction(options: AntigravityRunOptions): Promise<AntigravityRunResult> {
  const oauthStatus = await getAntigravityOAuthStatus(false).catch(() => null);
  if (oauthStatus?.connected) {
    const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [
      { text: options.prompt },
    ];
    if (options.images && options.images.length > 0) {
      for (const img of options.images) {
        parts.push({ inlineData: { mimeType: img.mimeType, data: img.base64 } });
      }
    }
    const generated = await generateWithAntigravityQuota({
      systemInstruction: options.instant
        ? 'Jawab langsung dengan jelas, singkat, dan tanpa proses thinking/penalaran panjang. Gunakan bahasa pengguna.'
        : undefined,
      contents: [{ role: 'user', parts }],
      preferredModels: options.instant
        ? ['gemini-2.5-flash', 'gemini-3-flash']
        : ['gemini-3.1-pro', 'gemini-3-flash', 'gemini-2.5-flash'],
      googleSearch: !options.instant,
      disableThinking: Boolean(options.instant),
      timeoutMs: options.instant ? 30000 : 90000,
    });
    const thoughtSteps: AntigravityStepSummary[] =
      !options.instant && generated.thoughts.length > 0
        ? generated.thoughts.map((thoughtText) => ({
            type: 'thought',
            text: thoughtText,
          }))
        : options.instant
          ? []
          : [
              {
                type: 'thought',
                text: `Menganalisis & menyusun jawaban memakai ${generated.model}.`,
              },
            ];
    return {
      interactionId: `ag_oauth_${Date.now()}`,
      text: generated.text,
      steps: thoughtSteps,
    };
  }

  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) {
    return {
      interactionId: `fallback_${Date.now()}`,
      text: 'Akun Google Antigravity belum terhubung. Buka tab Providers lalu login Google Antigravity pakai kode otorisasi.',
      steps: [
        {
          type: 'thought',
          text: 'Menunggu koneksi OAuth Antigravity di tab Providers.',
        },
      ],
    };
  }

  const ai = new GoogleGenAI({ apiKey });

  const effectiveTextPrompt = options.instant
    ? `Jawab langsung dengan ringkas tanpa thinking atau langkah panjang:\n\n${options.prompt}`
    : options.prompt;

  let input: any = effectiveTextPrompt;
  if (options.images && options.images.length > 0) {
    input = [
      { type: 'text', text: effectiveTextPrompt },
      ...options.images.map((img) => ({
        type: 'image',
        data: img.base64,
        mime_type: img.mimeType,
      })),
    ];
  }

  const payload: any = {
    agent: 'antigravity-preview-09-2026',
    input,
    environment: 'remote',
  };

  if (options.previousInteractionId) {
    payload.previous_interaction_id = options.previousInteractionId;
  }

  const interaction = await ai.interactions.create(payload, { timeout: 300000 });

  let fullOutput = '';
  const stepSummaries: AntigravityStepSummary[] = [];

  if (Array.isArray(interaction.steps)) {
    for (const step of interaction.steps) {
      if (step.type === 'model_output') {
        const textParts = (step.content || [])
          .filter((c: any) => c.type === 'text' && typeof c.text === 'string')
          .map((c: any) => c.text);
        if (textParts.length > 0) {
          fullOutput += textParts.join('\n');
        }
      } else if (step.type === 'thought') {
        if (!options.instant) {
          const thoughtParts = (step.summary || [])
            .filter((c: any) => c.type === 'text')
            .map((c: any) => c.text);
          const thoughtText = thoughtParts.join('\n');
          stepSummaries.push({
            type: 'thought',
            text: thoughtText || 'Penalaran model...',
          });
        }
      } else if (step.type === 'code_execution_call') {
        stepSummaries.push({
          type: 'code_execution',
          name: 'code_execution',
          text: 'Mengeksekusi kode di sandbox remote Linux...',
        });
      } else if (step.type === 'google_search_call') {
        stepSummaries.push({
          type: 'google_search',
          name: 'google_search',
          text: 'Mencari informasi di Google Search...',
        });
      } else if (step.type === 'url_context_call') {
        stepSummaries.push({
          type: 'url_context',
          name: 'url_context',
          text: 'Membaca konteks web URL...',
        });
      }
    }
  }

  if (!fullOutput && interaction.output_text) {
    fullOutput = interaction.output_text;
  }

  return {
    interactionId: interaction.id || '',
    text: fullOutput || 'Selesai.',
    steps: stepSummaries,
  };
}
