import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ExternalLink, Loader2, LogIn, Mic, MicOff, Send, X } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import {
  HorusLivingFace,
  type HorusLivingFaceHandle,
  type LivingFaceEmotion,
  type LivingFaceState,
} from './HorusLivingFace';

interface TradePlan {
  symbol: string;
  trend: 'uptrend' | 'downtrend' | 'sideways' | 'unclear';
  action: 'BUY' | 'SELL' | 'WAIT' | 'HOLD' | 'STOP_LOSS' | 'TAKE_PROFIT';
  entry: string;
  stopLoss: string;
  takeProfit: string;
  riskReward: string;
  riskPercent: string;
  timeframe: string;
  rationale: string;
  needsConfirm: boolean;
}

interface QuotaInfo {
  limit: number;
  used: number;
  remaining: number;
  resetAt: number;
  windowMinutes: number;
}

interface WaAction {
  to: string;
  message: string;
}

interface FloatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  emotion?: LivingFaceEmotion;
  openUrl?: string;
  tradePlan?: TradePlan;
  waAction?: WaAction;
  waStatus?: 'sending' | 'sent' | 'failed' | 'cancelled';
  waFallbackUrl?: string;
  waError?: string;
  confirmed?: 'yes' | 'no';
  error?: boolean;
}

interface HorusFloatWidgetProps {
  pageContext?: string;
  initialOpen?: boolean;
  /** Dimuat di jendela aksesibilitas Android (di atas aplikasi lain): jendela native mengikuti ukuran widget. */
  overlay?: boolean;
}

interface HorusOverlayBridge {
  setOpen?: (open: boolean) => void;
  panelHeight?: (px: number) => void;
  moveBy?: (dx: number, dy: number) => void;
  dragEnd?: () => void;
  /** Kendali HP lewat layanan aksesibilitas Android. */
  startTask?: (text: string) => void;
  stopTask?: () => void;
  setControl?: (on: boolean) => void;
  setThinking?: (on: boolean) => void;
  answerConfirm?: (yes: boolean) => void;
}

interface PhoneEvent {
  type: 'working' | 'step' | 'stepdone' | 'message' | 'ask' | 'confirm' | 'emotion';
  on?: boolean;
  title?: string;
  text?: string;
  question?: string;
  what?: string;
  emotion?: string;
}

function overlayBridge(): HorusOverlayBridge | null {
  return (window as unknown as { HorusOverlay?: HorusOverlayBridge }).HorusOverlay ?? null;
}

function getClientId(): string {
  try {
    const key = 'horus-float-client-id';
    let id = localStorage.getItem(key);
    if (!id) {
      id = `hf_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return 'hf_default';
  }
}

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' tautan ')
    .replace(/[*_#>`~|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function HorusFloatWidget({ pageContext, initialOpen = false, overlay = false }: HorusFloatWidgetProps) {
  const [open, setOpen] = useState(initialOpen);
  const [controlEnabled, setControlEnabled] = useState(true);
  const [thinkingEnabled, setThinkingEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('horus-float-thinking') === '1';
    } catch {
      return false;
    }
  });
  const [faceState, setFaceState] = useState<LivingFaceState>('idle');
  const [emotion, setEmotion] = useState<LivingFaceEmotion>('happy');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [input, setInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [agReady, setAgReady] = useState<boolean | null>(null);
  const [agEmail, setAgEmail] = useState<string | null>(null);
  const [agQuotaSummary, setAgQuotaSummary] = useState<{ flash?: number; pro?: number; claude?: number } | null>(null);
  const [agAuthUrl, setAgAuthUrl] = useState('');
  const [agAuthCode, setAgAuthCode] = useState('');
  const [agAuthBusy, setAgAuthBusy] = useState(false);
  const [agAuthError, setAgAuthError] = useState('');
  const [messages, setMessages] = useState<FloatMessage[]>([]);
  // Agent HP (hanya di ikon melayang): sedang bekerja / menunggu jawaban / minta izin
  const [phone, setPhone] = useState<{ working: boolean; title: string; asking: boolean; confirm: string }>({
    working: false,
    title: '',
    asking: false,
    confirm: '',
  });
  const phoneRef = useRef(phone);
  phoneRef.current = phone;

  // Draggable bubble position
  const [bubblePos, setBubblePos] = useState<{ x: number; y: number }>(() => {
    if (overlay) return { x: 6, y: 6 };
    if (typeof window === 'undefined') return { x: 24, y: 160 };
    return {
      x: Math.max(12, window.innerWidth - 84),
      y: Math.max(96, Math.min(window.innerHeight - 200, Math.round(window.innerHeight * 0.3))),
    };
  });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number; moved: boolean } | null>(null);
  const faceRef = useRef<HorusLivingFaceHandle | null>(null);
  const miniFaceRef = useRef<HorusLivingFaceHandle | null>(null);
  const recognitionRef = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioRafRef = useRef<number>(0);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const emotionTimerRef = useRef<number | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const playbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const playbackUrlRef = useRef<string | null>(null);
  const playbackCtxRef = useRef<AudioContext | null>(null);
  const playbackSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const playbackRafRef = useRef<number>(0);
  const clientId = useMemo(() => getClientId(), []);

  const panelRef = useRef<HTMLDivElement | null>(null);

  // Mode aksesibilitas: beri tahu jendela native saat panel dibuka/ditutup dan berapa tingginya.
  useEffect(() => {
    if (!overlay) return;
    overlayBridge()?.setOpen?.(open);
  }, [overlay, open]);
  useEffect(() => {
    if (!overlay || !open) return;
    const el = panelRef.current;
    if (!el) return;
    const report = () => overlayBridge()?.panelHeight?.(Math.ceil(el.getBoundingClientRect().height));
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [overlay, open]);

  useEffect(() => {
    if (overlay) return;
    const syncPos = () => {
      if (window.innerWidth <= 0 || window.innerHeight <= 0) return;
      setBubblePos((prev) => ({
        x: Math.max(10, Math.min(window.innerWidth - 78, prev.x > window.innerWidth / 2 || prev.x <= 16 ? window.innerWidth - 82 : 12)),
        y: Math.max(72, Math.min(window.innerHeight - 120, prev.y || Math.round(window.innerHeight * 0.3))),
      }));
    };
    const rafId = window.requestAnimationFrame(() => {
      if (window.innerWidth > 0) {
        setBubblePos((prev) => ({
          x: prev.x <= 12 && window.innerWidth > 120 ? Math.max(12, window.innerWidth - 82) : Math.max(10, Math.min(window.innerWidth - 78, prev.x)),
          y: Math.max(72, Math.min(window.innerHeight - 120, prev.y)),
        }));
      }
    });
    window.addEventListener('resize', syncPos);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncPos);
    };
  }, []);

  useEffect(() => {
    if (open) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open, liveTranscript]);

  const fetchQuota = useCallback(async () => {
    try {
      const res = await fetch('/api/float/status', {
        headers: { 'x-horus-client': clientId },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          ready?: boolean;
          accountEmail?: string | null;
          quotaSummary?: { flash?: number; pro?: number; claude?: number } | null;
          quota?: QuotaInfo;
        };
        if (typeof data.ready === 'boolean') setAgReady(data.ready);
        if (data.accountEmail !== undefined) setAgEmail(data.accountEmail ?? null);
        if (data.quotaSummary !== undefined) setAgQuotaSummary(data.quotaSummary ?? null);
        if (data.quota) setQuota(data.quota);
      }
    } catch {
      // non-fatal
    }
  }, [clientId]);

  const setTempEmotion = useCallback((next: LivingFaceEmotion, ms = 4500) => {
    setEmotion(next);
    faceRef.current?.pulsePop();
    miniFaceRef.current?.pulsePop();
    if (emotionTimerRef.current) window.clearTimeout(emotionTimerRef.current);
    if (ms > 0 && next !== 'neutral') {
      emotionTimerRef.current = window.setTimeout(() => {
        setEmotion('neutral');
      }, ms);
    }
  }, []);

  const startAgLogin = useCallback(async () => {
    setAgAuthBusy(true);
    setAgAuthError('');
    try {
      const res = await fetch('/api/antigravity/login/start', { method: 'POST' });
      const data = (await res.json()) as {
        url?: string;
        alreadySignedIn?: boolean;
        error?: string;
      };
      if (data.alreadySignedIn) {
        setAgAuthUrl('');
        setAgAuthCode('');
        await fetchQuota();
        setTempEmotion('happy', 3000);
        return;
      }
      if (data.url) {
        setAgAuthUrl(data.url);
      } else {
        setAgAuthError(data.error || 'Gagal membuat tautan otorisasi Google.');
      }
    } catch {
      setAgAuthError('Server tidak terjangkau.');
    } finally {
      setAgAuthBusy(false);
    }
  }, [fetchQuota, setTempEmotion]);

  const submitAgCode = useCallback(async () => {
    const trimmed = agAuthCode.trim();
    if (!trimmed) return;
    setAgAuthBusy(true);
    setAgAuthError('');
    try {
      const res = await fetch('/api/antigravity/login/code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = (await res.json()) as { ok?: boolean; email?: string; error?: string };
      if (!res.ok || !data.ok) {
        setAgAuthError(data.error || 'Kode otorisasi tidak valid atau kadaluarsa.');
        return;
      }
      setAgAuthUrl('');
      setAgAuthCode('');
      setAgReady(true);
      if (data.email) setAgEmail(data.email);
      await fetchQuota();
      setMessages((prev) => [
        ...prev,
        {
          id: `ag_${Date.now()}`,
          role: 'assistant',
          text: `Antigravity terhubung${data.email ? ` (${data.email})` : ''}. Float sekarang memakai jatah Antigravity kamu.`,
          emotion: 'happy',
        },
      ]);
      setTempEmotion('happy', 3000);
    } catch {
      setAgAuthError('Gagal memverifikasi kode ke server.');
    } finally {
      setAgAuthBusy(false);
    }
  }, [agAuthCode, fetchQuota, setTempEmotion]);

  const cancelAgLogin = useCallback(async () => {
    setAgAuthUrl('');
    setAgAuthCode('');
    setAgAuthError('');
    try {
      await fetch('/api/antigravity/login/cancel', { method: 'POST' });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (open) {
      void fetchQuota();
    }
  }, [open, fetchQuota]);

  const stopAudioMeter = useCallback(() => {
    if (audioRafRef.current) {
      cancelAnimationFrame(audioRafRef.current);
      audioRafRef.current = 0;
    }
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((tr) => tr.stop());
      audioStreamRef.current = null;
    }
  }, []);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    stopAudioMeter();
    setLiveTranscript('');
  }, [stopAudioMeter]);

  const unlockAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      if (!playbackCtxRef.current || playbackCtxRef.current.state === 'closed') {
        playbackCtxRef.current = new AudioCtx();
      }
      if (playbackCtxRef.current.state === 'suspended') {
        void playbackCtxRef.current.resume();
      }
      return playbackCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (playbackRafRef.current) {
      cancelAnimationFrame(playbackRafRef.current);
      playbackRafRef.current = 0;
    }
    for (const src of playbackSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore already stopped
      }
    }
    playbackSourcesRef.current.clear();
    if (playbackAudioRef.current) {
      try {
        playbackAudioRef.current.pause();
        playbackAudioRef.current.src = '';
      } catch {
        // ignore
      }
      playbackAudioRef.current = null;
    }
    if (playbackUrlRef.current) {
      URL.revokeObjectURL(playbackUrlRef.current);
      playbackUrlRef.current = null;
    }
    faceRef.current?.setAudioLevel(0);
    miniFaceRef.current?.setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
      stopSpeaking();
      if (playbackCtxRef.current) {
        try {
          void playbackCtxRef.current.close();
        } catch {
          // ignore
        }
        playbackCtxRef.current = null;
      }
      if (emotionTimerRef.current) window.clearTimeout(emotionTimerRef.current);
    };
  }, [stopListening, stopSpeaking]);

  // Voice always uses streaming Gemini 3.8 Flash Lite TTS (progressive 24kHz PCM, low latency)
  const speakText = useCallback(
    (rawText: string, emo: LivingFaceEmotion, ttsToken?: string) => {
      const text = cleanSpeechText(rawText);
      setTempEmotion(emo, 5500);
      stopSpeaking();
      if (!text) {
        setFaceState('idle');
        return;
      }

      const controller = new AbortController();
      ttsAbortRef.current = controller;
      const audioCtx = unlockAudioContext();

      void (async () => {
        try {
          // Progressive PCM streaming path via Web Audio API
          if (audioCtx && typeof ReadableStream !== 'undefined') {
            if (audioCtx.state === 'suspended') {
              await audioCtx.resume().catch(() => {});
            }

            const res = await fetch('/api/float/tts/stream', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ text, emotion: emo, voice: 'Puck', ttsToken }),
              signal: controller.signal,
            });
            if (controller.signal.aborted) return;

            if (res.ok && res.body) {
              const analyser = audioCtx.createAnalyser();
              analyser.fftSize = 256;
              analyser.smoothingTimeConstant = 0.5;
              analyser.connect(audioCtx.destination);

              const timeSamples = new Uint8Array(analyser.fftSize);
              let lipSyncStarted = false;
              const startLipSync = () => {
                if (lipSyncStarted) return;
                lipSyncStarted = true;
                setFaceState('speaking');
                const tick = () => {
                  if (controller.signal.aborted || playbackSourcesRef.current.size === 0) {
                    faceRef.current?.setAudioLevel(0);
                    miniFaceRef.current?.setAudioLevel(0);
                    return;
                  }
                  analyser.getByteTimeDomainData(timeSamples);
                  let sumSq = 0;
                  for (let i = 0; i < timeSamples.length; i += 1) {
                    const v = (timeSamples[i] - 128) / 128;
                    sumSq += v * v;
                  }
                  const rms = Math.sqrt(sumSq / timeSamples.length);
                  const level = Math.min(1, rms * 5.0);
                  faceRef.current?.setAudioLevel(level);
                  miniFaceRef.current?.setAudioLevel(level);
                  playbackRafRef.current = requestAnimationFrame(tick);
                };
                playbackRafRef.current = requestAnimationFrame(tick);
              };

              const reader = res.body.getReader();
              let nextPlayTime = audioCtx.currentTime + 0.002;
              let leftoverByte: number | null = null;
              let streamDone = false;
              let totalSamples = 0;

              const maybeFinish = () => {
                if (!controller.signal.aborted && streamDone && playbackSourcesRef.current.size === 0) {
                  stopSpeaking();
                  setFaceState('idle');
                }
              };

              while (!controller.signal.aborted) {
                const { value, done } = await reader.read();
                if (done) {
                  streamDone = true;
                  break;
                }
                if (!value || value.length === 0) continue;

                // Ensure 2-byte alignment for Int16 little-endian PCM
                let pcmBytes = value;
                if (leftoverByte !== null) {
                  const combined = new Uint8Array(value.length + 1);
                  combined[0] = leftoverByte;
                  combined.set(value, 1);
                  pcmBytes = combined;
                  leftoverByte = null;
                }
                if (pcmBytes.length % 2 === 1) {
                  leftoverByte = pcmBytes[pcmBytes.length - 1];
                  pcmBytes = pcmBytes.subarray(0, pcmBytes.length - 1);
                }
                if (pcmBytes.length < 2) continue;

                const sampleCount = pcmBytes.length >> 1;
                totalSamples += sampleCount;
                const view = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, pcmBytes.byteLength);
                const audioBuf = audioCtx.createBuffer(1, sampleCount, 24000);
                const channel = audioBuf.getChannelData(0);
                for (let i = 0; i < sampleCount; i += 1) {
                  channel[i] = view.getInt16(i * 2, true) / 32768;
                }

                const source = audioCtx.createBufferSource();
                source.buffer = audioBuf;
                source.connect(analyser);

                const startAt = Math.max(audioCtx.currentTime + 0.002, nextPlayTime);
                nextPlayTime = startAt + audioBuf.duration;

                playbackSourcesRef.current.add(source);
                source.onended = () => {
                  playbackSourcesRef.current.delete(source);
                  try {
                    source.disconnect();
                  } catch {
                    // ignore
                  }
                  maybeFinish();
                };

                source.start(startAt);
                startLipSync();
              }

              maybeFinish();
              if (totalSamples > 0 || controller.signal.aborted) {
                return;
              }
            }
          }

          // Fallback to unary WAV endpoint if streaming is unavailable
          const res = await fetch('/api/float/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text, emotion: emo, voice: 'Puck' }),
            signal: controller.signal,
          });
          if (controller.signal.aborted || !res.ok) {
            setFaceState('idle');
            return;
          }

          const data = (await res.json()) as {
            ok?: boolean;
            audioBase64?: string;
            mimeType?: string;
          };
          if (controller.signal.aborted || !data.ok || !data.audioBase64) {
            setFaceState('idle');
            return;
          }

          const blob = base64ToBlob(data.audioBase64, data.mimeType || 'audio/wav');
          const url = URL.createObjectURL(blob);
          playbackUrlRef.current = url;

          const audio = new Audio(url);
          audio.preload = 'auto';
          playbackAudioRef.current = audio;
          setFaceState('speaking');

          audio.onended = () => {
            if (!controller.signal.aborted) {
              stopSpeaking();
              setFaceState('idle');
            }
          };
          audio.onerror = () => {
            if (!controller.signal.aborted) {
              stopSpeaking();
              setFaceState('idle');
            }
          };

          await audio.play();
        } catch {
          if (!controller.signal.aborted) {
            stopSpeaking();
            setFaceState('idle');
          }
        }
      })();
    },
    [stopSpeaking, setTempEmotion, unlockAudioContext],
  );

  const openExternalSafe = useCallback((url: string) => {
    try {
      const parsed = new URL(url);
      const allowed = new Set(['https:', 'http:', 'tel:', 'sms:', 'mailto:']);
      if (!allowed.has(parsed.protocol)) return;
      const a = document.createElement('a');
      a.href = parsed.toString();
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
      }
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      // ignore invalid URL
    }
  }, []);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      const phoneBridge = overlay ? overlayBridge() : null;
      // Gerak ON di ikon melayang: perintah dijalankan langsung di HP (atau jadi jawaban untuk pertanyaan agent)
      if (text && phoneBridge?.startTask && (phoneRef.current.asking || (controlEnabled && !phoneRef.current.working))) {
        unlockAudioContext();
        stopListening();
        stopSpeaking();
        const answering = phoneRef.current.asking;
        setMessages((prev) => [...prev.slice(-30), { id: `u_${Date.now()}`, role: 'user', text }]);
        setInput('');
        setPhone((p) => ({ ...p, working: true, asking: false, title: answering ? 'Melanjutkan…' : 'Membaca layar…' }));
        setFaceState('thinking');
        setEmotion('focused');
        phoneBridge.startTask(text);
        // tutup panel supaya layar yang dikerjakan kelihatan; panel muncul lagi saat ada kabar
        setOpen(false);
        return;
      }
      if (!text || isBusy) return;
      unlockAudioContext();
      stopListening();
      stopSpeaking();

      const userMsg: FloatMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        text,
      };
      setMessages((prev) => [...prev.slice(-30), userMsg]);
      setInput('');
      setIsBusy(true);
      setFaceState('thinking');
      setEmotion('focused');

      try {
        const histCount = thinkingEnabled ? 6 : 3;
        const histChars = thinkingEnabled ? 320 : 140;
        const historyPayload = messages.slice(-histCount).map((m) => ({
          role: m.role,
          text: m.text.slice(0, histChars),
        }));
        const res = await fetch('/api/float/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-horus-client': clientId,
          },
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            pageContext: pageContext?.slice(0, thinkingEnabled ? 450 : 200),
            thinking: thinkingEnabled,
          }),
        });
        const data = (await res.json()) as {
          reply?: string;
          emotion?: LivingFaceEmotion;
          openUrl?: string;
          tradePlan?: TradePlan;
          waAction?: WaAction;
          quota?: QuotaInfo;
          accountEmail?: string | null;
          ttsToken?: string;
          code?: string;
          error?: string;
        };

        if (data.quota) setQuota(data.quota);
        if (data.accountEmail) setAgEmail(data.accountEmail);

        if (!res.ok) {
          if (res.status === 401 || data.code === 'ANTIGRAVITY_NOT_CONNECTED') {
            setAgReady(false);
          }
          const errText = data.error || `Gagal terhubung ke Antigravity (${res.status}).`;
          setMessages((prev) => [
            ...prev,
            { id: `e_${Date.now()}`, role: 'assistant', text: errText, emotion: 'sad', error: true },
          ]);
          setFaceState('idle');
          setTempEmotion('sad', 5000);
          return;
        }

        const reply = data.reply || 'Siap!';
        const emo: LivingFaceEmotion = data.emotion || (data.tradePlan ? 'trading' : 'happy');
        const assistantMsg: FloatMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: reply,
          emotion: emo,
          openUrl: controlEnabled ? data.openUrl : undefined,
          tradePlan: data.tradePlan,
          waAction: data.waAction,
        };
        setMessages((prev) => [...prev, assistantMsg]);
        speakText(reply, emo, data.ttsToken);
      } catch (err) {
        const errText = err instanceof Error ? err.message : 'Koneksi terputus.';
        setMessages((prev) => [
          ...prev,
          { id: `e_${Date.now()}`, role: 'assistant', text: errText, emotion: 'sad', error: true },
        ]);
        setFaceState('idle');
        setTempEmotion('sad', 5000);
      } finally {
        setIsBusy(false);
      }
    },
    [clientId, controlEnabled, isBusy, messages, overlay, pageContext, setTempEmotion, speakText, stopListening, stopSpeaking, thinkingEnabled, unlockAudioContext],
  );

  // Kabar dari agent HP (Android) -> widget
  useEffect(() => {
    if (!overlay) return;
    const w = window as unknown as { __horusPhone?: (ev: PhoneEvent) => void };
    const toEmotion = (e?: string): LivingFaceEmotion => (e ? (e as LivingFaceEmotion) : 'happy');
    w.__horusPhone = (ev) => {
      switch (ev.type) {
        case 'working':
          setPhone((p) => ({ ...p, working: !!ev.on, title: ev.on ? ev.title || p.title : '', confirm: ev.on ? p.confirm : '' }));
          if (ev.on) {
            setFaceState('thinking');
          } else {
            setFaceState((f) => (f === 'thinking' ? 'idle' : f));
          }
          break;
        case 'step':
          setPhone((p) => ({ ...p, title: ev.title || p.title }));
          break;
        case 'emotion':
          setTempEmotion(toEmotion(ev.emotion), 4000);
          break;
        case 'message':
        case 'ask': {
          const text = (ev.type === 'ask' ? ev.question : ev.text) || 'Siap!';
          const emo = toEmotion(ev.emotion);
          setMessages((prev) => [...prev.slice(-30), { id: `p_${Date.now()}`, role: 'assistant', text, emotion: emo }]);
          setPhone((p) => ({ ...p, asking: ev.type === 'ask', working: ev.type === 'ask' ? p.working : false }));
          setOpen(true);
          speakText(text, emo);
          break;
        }
        case 'confirm':
          setPhone((p) => ({ ...p, confirm: ev.what || '' }));
          if (ev.what) setOpen(true);
          break;
        default:
          break;
      }
    };
    return () => {
      delete w.__horusPhone;
    };
  }, [overlay, setTempEmotion, speakText]);

  const startListening = useCallback(async () => {
    stopSpeaking();
    stopListening();

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setTempEmotion('sad', 3000);
      return;
    }

    setFaceState('listening');
    setEmotion('curious');

    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioStreamRef.current = stream;
        const audioCtx = new AudioContext();
        const src = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const bins = new Uint8Array(analyser.frequencyBinCount);
        const meter = () => {
          if (!audioStreamRef.current) return;
          analyser.getByteFrequencyData(bins);
          let sum = 0;
          for (let i = 0; i < bins.length; i++) sum += bins[i];
          const avg = sum / bins.length / 110;
          faceRef.current?.setAudioLevel(avg);
          miniFaceRef.current?.setAudioLevel(avg);
          audioRafRef.current = requestAnimationFrame(meter);
        };
        meter();
      }
    } catch {
      // SpeechRecognition works without analyser
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'id-ID';
      rec.interimResults = true;
      rec.continuous = false;
      let finalTranscript = '';

      rec.onresult = (event: any) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i][0]?.transcript || '';
          if (event.results[i].isFinal) finalTranscript += piece;
          else interim += piece;
        }
        setLiveTranscript((finalTranscript || interim).trim());
      };

      rec.onerror = () => {
        stopAudioMeter();
        setLiveTranscript('');
        setFaceState('idle');
      };

      rec.onend = () => {
        stopAudioMeter();
        recognitionRef.current = null;
        const spoken = finalTranscript.trim();
        setLiveTranscript('');
        if (spoken) {
          void sendMessage(spoken);
        } else {
          setFaceState('idle');
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      stopAudioMeter();
      setLiveTranscript('');
      setFaceState('idle');
    }
  }, [sendMessage, setTempEmotion, stopAudioMeter, stopListening, stopSpeaking]);

  const handleFaceClick = useCallback(() => {
    unlockAudioContext();
    if (faceState === 'speaking') {
      stopSpeaking();
      void startListening();
    } else if (faceState === 'listening') {
      stopListening();
      setFaceState('idle');
    } else if (faceState === 'idle') {
      void startListening();
    }
  }, [faceState, startListening, stopListening, stopSpeaking, unlockAudioContext]);

  const handleConfirmTrade = useCallback(
    (msgId: string, approved: boolean) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, confirmed: approved ? 'yes' : 'no' } : m)),
      );
      if (approved) {
        const note = 'Oke, rencana dikonfirmasi. Eksekusi langsung di aplikasi tradingmu sesuai Entry, Stop Loss, dan Take Profit.';
        setMessages((prev) => [...prev, { id: `tc_${Date.now()}`, role: 'assistant', text: note, emotion: 'happy' }]);
        speakText(note, 'happy');
      } else {
        setTempEmotion('wink', 3000);
      }
    },
    [setTempEmotion, speakText],
  );

  const handleCancelWa = useCallback(
    (msgId: string) => {
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, waStatus: 'cancelled' } : m)));
      setTempEmotion('wink', 2500);
    },
    [setTempEmotion],
  );

  const handleSendWa = useCallback(
    async (msgId: string, waAction: WaAction) => {
      unlockAudioContext();
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId ? { ...m, waStatus: 'sending', waError: undefined } : m)),
      );
      setFaceState('thinking');
      setEmotion('focused');

      try {
        const res = await fetch('/api/float/wa-send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ to: waAction.to, message: waAction.message }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          recipient?: string;
          error?: string;
          fallbackUrl?: string;
        };

        if (!res.ok || !data.ok) {
          const errMsg = data.error || 'WhatsApp belum tersambung.';
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? { ...m, waStatus: 'failed', waError: errMsg, waFallbackUrl: data.fallbackUrl }
                : m,
            ),
          );
          setFaceState('idle');
          setTempEmotion('sad', 4000);
          return;
        }

        const recipient = data.recipient || waAction.to;
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, waStatus: 'sent', waError: undefined } : m)),
        );
        speakText(`Pesan WA ke ${recipient} sudah terkirim di latar belakang.`, 'happy');
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'Gagal mengirim pesan WA.';
        setMessages((prev) =>
          prev.map((m) => (m.id === msgId ? { ...m, waStatus: 'failed', waError: errMsg } : m)),
        );
        setFaceState('idle');
        setTempEmotion('sad', 4000);
      }
    },
    [setTempEmotion, speakText],
  );

  // Draggable handlers for the floating bubble
  const handleBubblePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: bubblePos.x,
      origY: bubblePos.y,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore on WebViews without full pointer capture
    }
  };

  const handleBubblePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    if (overlay) return; // di jendela aksesibilitas, geseran ditangani native (jendelanya yang bergeser)
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) + Math.abs(dy) > 6) dragRef.current.moved = true;
    if (dragRef.current.moved) {
      setBubblePos({
        x: Math.max(8, Math.min(window.innerWidth - 78, dragRef.current.origX + dx)),
        y: Math.max(64, Math.min(window.innerHeight - 104, dragRef.current.origY + dy)),
      });
    }
  };

  const handleBubblePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const info = dragRef.current;
    dragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (!info) return;
    if (info.moved) {
      const snapRight = bubblePos.x + 34 > window.innerWidth / 2;
      setBubblePos((prev) => ({
        x: snapRight ? window.innerWidth - 82 : 12,
        y: prev.y,
      }));
    } else {
      setOpen((v) => !v);
      setTempEmotion('happy', 3000);
    }
  };

  const showLimitNotice = quota && quota.remaining <= 3;

  return (
    <>
      {/* Draggable Living Assistant Directly (no icon box/frame!) */}
      {!(overlay && open) && (
      <motion.div
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1, x: bubblePos.x, y: bubblePos.y }}
        transition={{ type: 'spring', stiffness: 360, damping: 28 }}
        onPointerDown={handleBubblePointerDown}
        onPointerMove={handleBubblePointerMove}
        onPointerUp={handleBubblePointerUp}
        className="fixed left-0 top-0 z-[90] touch-none select-none cursor-grab active:cursor-grabbing"
        title="Horus"
      >
        <HorusLivingFace
          ref={miniFaceRef}
          state={faceState}
          emotion={emotion}
          width={92}
          height={58}
          showTopDots
          ariaLabel="Horus"
        />
      </motion.div>
      )}

      {/* Clean Minimal Floating Chat Card (matches reference screenshot!) */}
      <AnimatePresence>
        {open && (
          <motion.div
            ref={panelRef}
            initial={{ opacity: 0, y: 26, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            className="fixed bottom-3 left-2.5 right-2.5 sm:left-auto sm:right-4 sm:w-[372px] z-[95] flex flex-col rounded-[28px] bg-white dark:bg-[#111520] border border-zinc-200/80 dark:border-zinc-800 shadow-[0_18px_56px_rgba(15,23,42,0.2)] overflow-hidden"
          >
            {/* Minimal Header: Horus + Antigravity status + Thinking + Gerak + Close */}
            <div className="flex items-center justify-between px-3.5 pt-3 pb-2 gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-display text-[16px] font-bold tracking-tight text-zinc-900 dark:text-white shrink-0">
                  Horus
                </span>
                <span
                  title={
                    agReady
                      ? `Antigravity aktif${agEmail ? `: ${agEmail}` : ''}`
                      : 'Login Antigravity untuk memakai jatah gratis/Pro kamu'
                  }
                  className="inline-flex items-center gap-1 rounded-md bg-zinc-100 dark:bg-zinc-800/90 px-1.5 py-0.5 text-[10.5px] font-medium text-zinc-700 dark:text-zinc-200 truncate max-w-[92px] sm:max-w-[116px]"
                >
                  <BrandLogo brand="antigravity" className="h-3 w-3 shrink-0" />
                  <span className="truncate">
                    {agReady
                      ? agQuotaSummary?.flash !== undefined
                        ? `AG ${agQuotaSummary.flash}%`
                        : agEmail
                          ? agEmail.split('@')[0]
                          : 'Antigravity'
                      : 'Belum login'}
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <label
                  className="flex items-center gap-1.5 cursor-pointer select-none"
                  title={thinkingEnabled ? 'Thinking ON: penalaran lebih dalam' : 'Thinking OFF: mode cepat & hemat token 10x'}
                >
                  <span className="text-[12.5px] font-medium text-zinc-800 dark:text-zinc-200">
                    Thinking
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={thinkingEnabled}
                    aria-label="Thinking"
                    onClick={() => {
                      const next = !thinkingEnabled;
                      setThinkingEnabled(next);
                      try {
                        localStorage.setItem('horus-float-thinking', next ? '1' : '0');
                      } catch {
                        // ignore storage quota errors
                      }
                      if (overlay) overlayBridge()?.setThinking?.(next);
                    }}
                    className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors ${
                      thinkingEnabled ? 'bg-sky-600' : 'bg-zinc-300 dark:bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-[16px] w-[16px] rounded-full bg-white shadow transition-transform ${
                        thinkingEnabled ? 'translate-x-[19px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </button>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer select-none">
                  <span className="text-[12.5px] font-medium text-zinc-800 dark:text-zinc-200">
                    Gerak
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={controlEnabled}
                    aria-label="Gerak"
                    onClick={() => {
                      const next = !controlEnabled;
                      setControlEnabled(next);
                      if (overlay) overlayBridge()?.setControl?.(next);
                    }}
                    className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full transition-colors ${
                      controlEnabled ? 'bg-[#6D4C91]' : 'bg-zinc-300 dark:bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-[16px] w-[16px] rounded-full bg-white shadow transition-transform ${
                        controlEnabled ? 'translate-x-[19px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </button>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    stopListening();
                    stopSpeaking();
                    setOpen(false);
                  }}
                  aria-label="Tutup"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Clean Chat Body with Living Character Always Present */}
            <div className="flex flex-col px-4 pb-2 pt-1 min-h-[240px] max-h-[50dvh] overflow-y-auto overflow-x-hidden">
              {/* Living Coral-Red Pill Character (tap to talk/interrupt!) */}
              <div className="flex flex-col items-center justify-center py-2">
                <HorusLivingFace
                  ref={faceRef}
                  state={faceState}
                  emotion={emotion}
                  width={186}
                  height={102}
                  showTopDots
                  onClick={handleFaceClick}
                  ariaLabel="Ketuk wajah Horus untuk bicara"
                />
                {liveTranscript && (
                  <p className="mt-1 text-center text-[13px] font-medium text-zinc-600 dark:text-zinc-300 max-w-[90%]">
                    “{liveTranscript}”
                  </p>
                )}
              </div>

              {/* Inline Antigravity OAuth (Authorization Code) Card when not connected */}
              {agReady === false && (
                <div className="mb-2 rounded-[18px] border border-zinc-200 dark:border-zinc-700/80 bg-[#F6F7F9] dark:bg-zinc-800/70 p-3 text-[12px] space-y-2">
                  <div className="flex items-center gap-2">
                    <BrandLogo brand="antigravity" className="h-4 w-4 shrink-0" />
                    <span className="font-semibold text-zinc-900 dark:text-white">
                      Masuk Antigravity (Kode Otorisasi)
                    </span>
                  </div>
                  <p className="text-[11.5px] leading-snug text-zinc-600 dark:text-zinc-300">
                    Float memakai jatah akun Google Antigravity kamu — masuk sekali seperti di OpenCode.
                  </p>
                  {agAuthUrl ? (
                    <div className="space-y-2 pt-0.5">
                      <a
                        href={agAuthUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white py-2 px-3 text-[12px] font-semibold text-white dark:text-zinc-900"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Buka Halaman Login Google</span>
                      </a>
                      <p className="text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                        Setelah login, halaman resmi Google Antigravity akan menampilkan kode otorisasi beserta tombol Copy.
                      </p>
                      <input
                        type="text"
                        value={agAuthCode}
                        onChange={(e) => setAgAuthCode(e.target.value)}
                        placeholder="Tempel kode otorisasi di sini (4/0A...)"
                        className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-[12px] text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-400"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void cancelAgLogin()}
                          className="flex-1 rounded-xl bg-zinc-200 dark:bg-zinc-700 py-1.5 text-[11.5px] font-semibold text-zinc-700 dark:text-zinc-200"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={agAuthBusy || !agAuthCode.trim()}
                          onClick={() => void submitAgCode()}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-1.5 text-[11.5px] font-semibold text-white disabled:opacity-40"
                        >
                          {agAuthBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>Konfirmasi</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={agAuthBusy}
                      onClick={() => void startAgLogin()}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white py-2 px-3 text-[12px] font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                    >
                      {agAuthBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogIn className="h-3.5 w-3.5" />}
                      <span>Dapatkan Kode Otorisasi</span>
                    </button>
                  )}
                  {agAuthError && (
                    <p className="text-[11px] font-medium text-red-600 dark:text-red-400">{agAuthError}</p>
                  )}
                </div>
              )}

              {/* Quick 1-Tap Pro Gamer Launch in Overlay Mode */}
              {overlay && !phone.working && messages.length === 0 && (
                <div className="mb-2 flex justify-center">
                  <button
                    type="button"
                    onClick={() =>
                      void sendMessage(
                        'Mainkan game yang sedang terbuka di layar sampai menang atau skor maksimal. Baca layar visual tiap langkah dan eksekusi combo terbaik.',
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-sky-600 hover:bg-sky-700 px-3.5 py-1.5 text-[12px] font-semibold text-white shadow-sm transition-colors"
                  >
                    <span>Main Game di Layar</span>
                  </button>
                </div>
              )}

              {/* Conversation Messages */}
              {messages.length > 0 && (
                <div className="mt-1 space-y-2 pb-1">
                  {messages.map((m) => (
                    <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`min-w-0 max-w-[88%] rounded-[18px] px-3.5 py-2 text-[14px] leading-snug break-words [overflow-wrap:anywhere] ${
                          m.role === 'user'
                            ? 'bg-[#0F172A] text-white dark:bg-white dark:text-zinc-900'
                            : m.error
                              ? 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                              : 'bg-[#F1F3F6] text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100'
                        }`}
                      >
                        {m.text}
                      </div>

                      {m.openUrl && (
                        <button
                          type="button"
                          onClick={() => openExternalSafe(m.openUrl!)}
                          className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#F1F3F6] dark:bg-zinc-800 px-3 py-1 text-[12px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-200 dark:hover:bg-zinc-700"
                        >
                          <span>
                            {m.openUrl.startsWith('tel:')
                              ? 'Telepon'
                              : m.openUrl.startsWith('sms:')
                                ? 'Kirim SMS'
                                : m.openUrl.startsWith('mailto:')
                                  ? 'Buka Email'
                                  : 'Buka tautan'}
                          </span>
                          <ExternalLink className="h-3 w-3 opacity-60" />
                        </button>
                      )}

                      {m.waAction && (
                        <div className="mt-1.5 w-full rounded-[16px] bg-[#F6F7F9] dark:bg-zinc-800/70 p-2.5 text-[12px] space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-900 dark:text-white truncate">
                              WA ke {m.waAction.to}
                            </span>
                            {m.waStatus === 'sent' && (
                              <span className="text-[11px] font-medium text-emerald-600 shrink-0">
                                Terkirim
                              </span>
                            )}
                            {m.waStatus === 'cancelled' && (
                              <span className="text-[11px] text-zinc-400 shrink-0">Dibatalkan</span>
                            )}
                          </div>
                          <p className="text-zinc-700 dark:text-zinc-200 leading-snug break-words">
                            “{m.waAction.message}”
                          </p>
                          {m.waError && (
                            <p className="text-[11px] text-red-600 dark:text-red-400 leading-snug">
                              {m.waError}
                            </p>
                          )}
                          {(!m.waStatus || m.waStatus === 'sending') && (
                            <div className="flex justify-end gap-2 pt-0.5">
                              <button
                                type="button"
                                disabled={m.waStatus === 'sending'}
                                onClick={() => handleCancelWa(m.id)}
                                className="rounded-full bg-white dark:bg-zinc-700 px-3 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 disabled:opacity-50"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                disabled={m.waStatus === 'sending'}
                                onClick={() => void handleSendWa(m.id, m.waAction!)}
                                className="rounded-full bg-[#0F172A] dark:bg-white px-3 py-1 text-[11px] font-medium text-white dark:text-zinc-900 disabled:opacity-50"
                              >
                                {m.waStatus === 'sending' ? 'Mengirim…' : 'Kirim'}
                              </button>
                            </div>
                          )}
                          {m.waStatus === 'failed' && m.waFallbackUrl && (
                            <div className="flex justify-end gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => openExternalSafe(m.waFallbackUrl!)}
                                className="inline-flex items-center gap-1 rounded-full bg-[#0F172A] dark:bg-white px-3 py-1 text-[11px] font-medium text-white dark:text-zinc-900"
                              >
                                <span>Buka WA</span>
                                <ExternalLink className="h-3 w-3 opacity-80" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {m.tradePlan && (
                        <div className="mt-1.5 w-full rounded-[16px] bg-[#F6F7F9] dark:bg-zinc-800/70 p-2.5 text-[12px] space-y-1.5">
                          <div className="flex items-center justify-between font-semibold text-zinc-900 dark:text-white">
                            <span>{m.tradePlan.symbol} · {m.tradePlan.timeframe}</span>
                            <span
                              className={
                                m.tradePlan.action === 'BUY' || m.tradePlan.action === 'TAKE_PROFIT'
                                  ? 'text-emerald-600'
                                  : m.tradePlan.action === 'SELL' || m.tradePlan.action === 'STOP_LOSS'
                                    ? 'text-red-600'
                                    : 'text-amber-600'
                              }
                            >
                              {m.tradePlan.action} ({m.tradePlan.trend})
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 tabular-nums text-[11px]">
                            <div>
                              <span className="text-zinc-400 block">Entry</span>
                              <span className="font-medium text-zinc-900 dark:text-white">{m.tradePlan.entry}</span>
                            </div>
                            <div>
                              <span className="text-zinc-400 block">SL</span>
                              <span className="font-medium text-red-600">{m.tradePlan.stopLoss}</span>
                            </div>
                            <div>
                              <span className="text-zinc-400 block">TP</span>
                              <span className="font-medium text-emerald-600">{m.tradePlan.takeProfit}</span>
                            </div>
                          </div>
                          {m.tradePlan.needsConfirm && !m.confirmed && (
                            <div className="flex justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handleConfirmTrade(m.id, false)}
                                className="rounded-full bg-white dark:bg-zinc-700 px-3 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-200"
                              >
                                Batal
                              </button>
                              <button
                                type="button"
                                onClick={() => handleConfirmTrade(m.id, true)}
                                className="rounded-full bg-[#0F172A] dark:bg-white px-3 py-1 text-[11px] font-medium text-white dark:text-zinc-900"
                              >
                                Konfirmasi
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                  {isBusy && (
                    <div className="text-[12.5px] text-zinc-400 px-1">Berpikir…</div>
                  )}
                  <div ref={chatEndRef} />
                </div>
              )}

              {showLimitNotice && (
                <p className="mt-auto pt-1 text-center text-[11px] text-zinc-400 tabular-nums">
                  Sisa {quota.remaining}/{quota.limit} · reset otomatis
                </p>
              )}
            </div>

            {overlay && (phone.working || phone.confirm) && (
              <div className="mx-3.5 mb-1.5 flex items-center gap-2 rounded-2xl bg-[#F1F3F6] dark:bg-zinc-800 px-3.5 py-2 text-[13px] text-zinc-700 dark:text-zinc-200">
                <span className="min-w-0 flex-1 truncate">
                  {phone.confirm ? `Izinkan: ${phone.confirm}?` : phone.title || 'Sedang bekerja…'}
                </span>
                {phone.confirm ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        overlayBridge()?.answerConfirm?.(true);
                        setPhone((p) => ({ ...p, confirm: '' }));
                        setOpen(false);
                      }}
                      className="rounded-full bg-[#111827] dark:bg-white px-3 py-1 text-[12px] font-medium text-white dark:text-zinc-900"
                    >
                      Ya
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        overlayBridge()?.answerConfirm?.(false);
                        setPhone((p) => ({ ...p, confirm: '' }));
                      }}
                      className="rounded-full bg-zinc-300 dark:bg-zinc-700 px-3 py-1 text-[12px] font-medium"
                    >
                      Tidak
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => overlayBridge()?.stopTask?.()}
                    className="rounded-full bg-[#F94D3B] px-3 py-1 text-[12px] font-medium text-white"
                  >
                    Berhenti
                  </button>
                )}
              </div>
            )}

            {/* Clean Bottom Input Row (matches reference screenshot!) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!input.trim()) return;
                void sendMessage(input);
              }}
              className="flex items-center gap-2 px-3.5 pb-3.5 pt-1"
            >
              <div className="flex flex-1 min-w-0 items-center rounded-full bg-[#F1F3F6] dark:bg-zinc-800 pl-4 pr-1.5 py-1">
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Suruh Horus apa?"
                  className="flex-1 min-w-0 bg-transparent py-2 text-[15px] text-zinc-900 dark:text-white placeholder:text-[#9CA3AF] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleFaceClick}
                  aria-label="Bicara"
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                    faceState === 'listening'
                      ? 'bg-[#F94D3B] text-white'
                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-white'
                  }`}
                >
                  {faceState === 'listening' ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={(isBusy && !phone.asking) || !input.trim()}
                aria-label="Kirim"
                className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full bg-[#111827] dark:bg-white text-white dark:text-zinc-900 disabled:opacity-70 transition-transform active:scale-95"
              >
                <Send className="h-[18px] w-[18px] translate-x-[1px]" />
              </button>
            </form>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
