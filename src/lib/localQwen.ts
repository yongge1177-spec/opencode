export interface LocalQwenMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export async function chatWithLocalQwen(messages: LocalQwenMessage[]): Promise<string> {
  const response = await fetch('/api/local-qwen', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `Server Qwen tidak tersedia (${response.status}).`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
  };
  const message = data.choices?.[0]?.message;
  const content = message?.content || message?.reasoning_content;
  if (!content || typeof content !== 'string') {
    throw new Error('Server Qwen tidak mengembalikan jawaban.');
  }
  return content.trim();
}
