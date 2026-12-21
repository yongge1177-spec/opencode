export interface LocalQwenMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LocalQwenResult {
  content: string;
  thinking?: string;
}

export async function chatWithLocalQwenDetailed(
  messages: LocalQwenMessage[],
): Promise<LocalQwenResult> {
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
  const thinking =
    typeof message?.reasoning_content === 'string' && message.reasoning_content.trim()
      ? message.reasoning_content.trim()
      : undefined;
  return {
    content: content.trim(),
    thinking,
  };
}

export async function chatWithLocalQwen(messages: LocalQwenMessage[]): Promise<string> {
  const res = await chatWithLocalQwenDetailed(messages);
  return res.content;
}
