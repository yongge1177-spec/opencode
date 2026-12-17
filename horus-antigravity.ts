import { GoogleGenAI } from '@google/genai';

export interface AntigravityRunOptions {
  prompt: string;
  previousInteractionId?: string;
  images?: Array<{ mimeType: string; base64: string }>;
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
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey) {
    return {
      interactionId: `fallback_${Date.now()}`,
      text: `[Info] Antigravity Agent memerlukan GEMINI_API_KEY di environment/secrets. Saat ini menggunakan model lokal Horus / Qwen untuk menjawab: "${options.prompt}"`,
      steps: [
        {
          type: 'thought',
          text: 'Menggunakan router lokal / Qwen karena GEMINI_API_KEY belum diatur di server.',
        },
      ],
    };
  }

  const ai = new GoogleGenAI({ apiKey });

  let input: any = options.prompt;
  if (options.images && options.images.length > 0) {
    input = [
      { type: 'text', text: options.prompt },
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
        const thoughtParts = (step.summary || [])
          .filter((c: any) => c.type === 'text')
          .map((c: any) => c.text);
        const thoughtText = thoughtParts.join('\n');
        stepSummaries.push({
          type: 'thought',
          text: thoughtText || 'Penalaran model...',
        });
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
