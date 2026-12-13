// Jembatan dengan plugin Horus di Acode (lihat folder acode-plugin). Plugin memuat web ini
// di dalam iframe, lalu bertukar isi file lewat postMessage.
import { useEffect, useRef } from 'react';

// Hanya halaman aplikasi di HP (WebView Acode) yang boleh meminta atau mengirim file
const ALLOWED_ORIGIN = /^(null|file:\/\/.*|https?:\/\/localhost(:\d+)?)$/;

interface Request {
  horus?: string;
  id?: number;
  type?: 'push' | 'pull';
  files?: Array<{ path: string; content: string }>;
}

export function useAcodeBridge(getDirectory: (create: boolean) => Promise<string | null>) {
  const getDirectoryRef = useRef(getDirectory);
  getDirectoryRef.current = getDirectory;
  // Dua kiriman beruntun tidak boleh membuat dua chat
  const pendingRef = useRef<Promise<string | null> | null>(null);

  useEffect(() => {
    if (window.parent === window) return;
    const onMessage = async (event: MessageEvent<Request>) => {
      const msg = event.data;
      if (event.source !== window.parent || msg?.horus !== 'acode' || !ALLOWED_ORIGIN.test(event.origin)) return;
      const target = /^https?:/.test(event.origin) ? event.origin : '*';
      const reply = (body: object) => window.parent.postMessage({ horus: 'web', id: msg.id, ...body }, target);
      try {
        const create = msg.type === 'push';
        const pending = pendingRef.current ?? getDirectoryRef.current(create);
        if (create) pendingRef.current = pending;
        const dir = await pending.finally(() => {
          if (pendingRef.current === pending) pendingRef.current = null;
        });
        if (!dir) throw new Error('Buka dulu chat yang mau diambil filenya.');
        const res =
          msg.type === 'push'
            ? await fetch('/api/workspace/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ dir, files: msg.files }),
              })
            : await fetch(`/api/workspace/sync?dir=${encodeURIComponent(dir)}`);
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error || 'Gagal menyambung ke server');
        reply({ ok: true, ...data });
      } catch (err) {
        reply({ ok: false, error: err instanceof Error ? err.message : 'Gagal' });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
}
