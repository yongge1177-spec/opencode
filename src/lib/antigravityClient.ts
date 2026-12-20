export interface AntigravityStep {
  type: string;
  text?: string;
  name?: string;
  summary?: string;
}

export interface AntigravityResponse {
  interactionId: string;
  text: string;
  steps: AntigravityStep[];
}

export async function chatWithAntigravity(
  prompt: string,
  options?: {
    previousInteractionId?: string;
    attachments?: Array<{ name: string; mime: string; dataUrl: string }>;
    idToken?: string | null;
    instant?: boolean;
  }
): Promise<AntigravityResponse> {
  const images = (options?.attachments || [])
    .filter((a) => a.mime.startsWith('image/'))
    .map((a) => {
      const parts = a.dataUrl.split(',');
      return {
        mimeType: a.mime,
        base64: parts[1] || a.dataUrl,
      };
    });

  const res = await fetch('/api/antigravity/run', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(options?.idToken ? { Authorization: `Bearer ${options.idToken}` } : {}),
    },
    body: JSON.stringify({
      prompt,
      previousInteractionId: options?.previousInteractionId,
      images,
      instant: Boolean(options?.instant),
    }),
  });

  const data = (await res.json()) as { error?: string; interactionId?: string; text?: string; steps?: AntigravityStep[] };
  if (!res.ok) {
    throw new Error(data.error || 'Gagal menjalankan Antigravity agent');
  }

  return {
    interactionId: data.interactionId || '',
    text: data.text || 'Selesai.',
    steps: data.steps || [],
  };
}
