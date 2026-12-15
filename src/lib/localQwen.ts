const QWEN_REMOTE_URL =
  'https://8090-izpi1w8ijgxiq3rpx3gnc-376a0608.sg1.manus.computer';

export interface LocalQwenMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export async function chatWithLocalQwen(messages: LocalQwenMessage[]): Promise<string> {
  const response = await fetch(`${QWEN_REMOTE_URL}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'qwen3-local',
      messages,
      max_tokens: 768,
      temperature: 0.7,
      top_p: 0.9,
      top_k: 40,
      chat_template_kwargs: { enable_thinking: false },
    }),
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
