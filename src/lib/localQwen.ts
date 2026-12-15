import { Wllama } from '@wllama/wllama';

export const LOCAL_QWEN_WASM_PATH = '/vendor/wllama/wllama.wasm';

export interface LocalQwenMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

let runtime: Wllama | null = null;
let loadedFileName = '';
let loading: Promise<void> | null = null;

function chooseModelFile(): Promise<File> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.gguf,application/octet-stream';
    input.style.display = 'none';
    input.onchange = () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) {
        reject(new Error('File model Qwen3 belum dipilih.'));
        return;
      }
      if (!file.name.toLowerCase().endsWith('.gguf')) {
        reject(new Error('Pilih file model berformat .gguf.'));
        return;
      }
      resolve(file);
    };
    document.body.appendChild(input);
    input.click();
  });
}

async function loadModel(file: File): Promise<void> {
  if (runtime?.isModelLoaded() && loadedFileName === file.name) return;
  if (loading) return loading;

  loading = (async () => {
    runtime?.exit();
    const next = new Wllama({ default: LOCAL_QWEN_WASM_PATH }, {
      logger: {
        debug: () => undefined,
        log: () => undefined,
        warn: () => undefined,
        error: () => undefined,
      },
    });
    await next.loadModel([file], {
      n_ctx: 4_096,
      n_threads: Math.max(1, Math.min(4, navigator.hardwareConcurrency || 2)),
      n_gpu_layers: 0,
      jinja: true,
      flash_attn: true,
    });
    runtime = next;
    loadedFileName = file.name;
  })();

  try {
    await loading;
  } finally {
    loading = null;
  }
}

export async function chatWithLocalQwen(messages: LocalQwenMessage[]): Promise<string> {
  if (!runtime?.isModelLoaded()) {
    const file = await chooseModelFile();
    await loadModel(file);
  }
  if (!runtime) throw new Error('Runtime Qwen3 gagal dimuat.');

  const response = await runtime.createChatCompletion({
    messages,
    max_tokens: 768,
    temperature: 0.7,
    top_p: 0.9,
    top_k: 40,
  });
  const content = response.choices?.[0]?.message?.content;
  if (!content || typeof content !== 'string') {
    throw new Error('Qwen3 tidak mengembalikan jawaban.');
  }
  return content.trim();
}

export function isLocalQwenLoaded(): boolean {
  return Boolean(runtime?.isModelLoaded());
}
