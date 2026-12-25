import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUp,
  Brain,
  Check,
  ExternalLink,
  Hand,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  RotateCw,
  Send,
  ShieldAlert,
  Square,
  TrendingDown,
  TrendingUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

interface FloatTradePlan {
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

interface FloatWaAction {
  to: string;
  message: string;
  status?: 'pending' | 'sending' | 'sent' | 'failed';
  error?: string;
  fallbackUrl?: string;
}

interface FloatQuota {
  limit: number;
  used: number;
  remaining: number;
  resetAt: number;
  windowMinutes: number;
}

interface FloatRotationStats {
  coolingPairs: number;
  rotations: number;
  lastRotationAt: number;
  lastRotationEmail: string;
  nextResetAt: number | null;
}

interface FloatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  model?: string;
  provider?: 'antigravity' | '9router' | 'gemini' | 'local';
  rotated?: boolean;
  searchedQuery?: string;
  openUrl?: string;
  tradePlan?: FloatTradePlan;
  waAction?: FloatWaAction;
}

interface HorusFloatWidgetProps {
  pageContext?: string;
  initialOpen?: boolean;
  overlay?: boolean;
}

type JarvisState = 'idle' | 'listening' | 'thinking' | 'speaking';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getClientId(): string {
  try {
    let id = localStorage.getItem('horus-float-client-id');
    if (!id) {
      id = `web-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem('horus-float-client-id', id);
    }
    return id;
  } catch {
    return 'web-default';
  }
}

const WAVE_BAR_COUNT = 11;

/**
 * Live Dynamic Island voice waveform bars (pure GPU transform scaleY).
 * Reacts smoothly to microphone/TTS audio level or subtle breathing state.
 */
function DynamicWaveform({
  state,
  levelRef,
  compact = false,
}: {
  state: JarvisState;
  levelRef: React.MutableRefObject<number>;
  compact?: boolean;
}) {
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const count = compact ? 9 : WAVE_BAR_COUNT;

  useEffect(() => {
    let raf = 0;
    let phase = 0;
    const render = () => {
      phase += state === 'speaking' ? 0.24 : state === 'listening' ? 0.18 : state === 'thinking' ? 0.14 : 0.04;
      const lvl = Math.min(1, Math.max(0, levelRef.current));
      for (let i = 0; i < count; i++) {
        const el = barRefs.current[i];
        if (!el) continue;
        const center = (count - 1) / 2;
        const dist = Math.abs(i - center) / Math.max(1, center);
        const envelope = 1 - dist * 0.55;
        let scale = 0.22;
        if (state === 'speaking') {
          const wave = Math.abs(Math.sin(phase * 1.45 + i * 0.72));
          const energy = Math.max(0.28, lvl);
          scale = 0.22 + (wave * 0.65 + energy * 0.55) * envelope;
        } else if (state === 'listening') {
          const wave = Math.abs(Math.sin(phase + i * 0.55));
          scale = 0.22 + (wave * 0.35 + lvl * 0.9) * envelope;
        } else if (state === 'thinking') {
          const sweep = 0.5 + 0.5 * Math.sin(phase * 1.8 - i * 0.6);
          scale = 0.2 + sweep * 0.55 * envelope;
        } else {
          // Subtle alive idle wave so the island feels instantly active
          const breath = 0.5 + 0.5 * Math.sin(phase + i * 0.5);
          scale = 0.16 + breath * 0.22 * envelope;
        }
        el.style.transform = `scaleY(${Math.min(1, Math.max(0.14, scale)).toFixed(3)})`;
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [state, count, levelRef]);

  const barColor =
    state === 'listening'
      ? 'bg-emerald-400'
      : state === 'thinking'
        ? 'bg-amber-300'
        : state === 'speaking'
          ? 'bg-cyan-300'
          : 'bg-cyan-400/75';

  return (
    <span
      className={`inline-flex items-center justify-center ${compact ? 'h-4 gap-[3px] px-1' : 'h-6 gap-[3px]'}`}
      aria-hidden="true"
    >
      {Array.from({ length: count }).map((_, i) => (
        <span
          key={i}
          ref={(el) => {
            barRefs.current[i] = el;
          }}
          className={`w-[2.5px] rounded-full transition-colors duration-200 ${compact ? 'h-3.5' : 'h-5'} ${barColor}`}
          style={{ transform: 'scaleY(0.24)', transformOrigin: 'center' }}
        />
      ))}
    </span>
  );
}

export function HorusFloatWidget({ pageContext, initialOpen = false }: HorusFloatWidgetProps) {
  const [expanded, setExpanded] = useState(initialOpen);
  const [state, setState] = useState<JarvisState>('idle');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [thinkingEnabled, setThinkingEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('horus-float-thinking') === '1';
    } catch {
      return false;
    }
  });
  const [controlEnabled, setControlEnabled] = useState(true);
  const [input, setInput] = useState('');
  const [transcript, setTranscript] = useState('');
  const [messages, setMessages] = useState<FloatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Jarvis aktif. Bicara atau ketik perintah apa saja.',
    },
  ]);
  const [quota, setQuota] = useState<FloatQuota | null>(null);
  const [rotation, setRotation] = useState<FloatRotationStats | null>(null);
  const [ready, setReady] = useState(true);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [accountCount, setAccountCount] = useState(0);
  const [nineRouterFallback, setNineRouterFallback] = useState(false);

  // Inline Antigravity OAuth login inside the Dynamic Island if not connected yet
  const [oauthUrl, setOauthUrl] = useState('');
  const [oauthCode, setOauthCode] = useState('');
  const [oauthLoading, setOauthLoading] = useState(false);
  const [oauthErr, setOauthErr] = useState('');

  // Custom AI Jarvis cursor visual indicator on web action previews
  const [cursorState, setCursorState] = useState<{ visible: boolean; x: number; y: number; label: string }>({
    visible: false,
    x: 50,
    y: 50,
    label: '',
  });
  const cursorTimerRef = useRef<number | null>(null);

  const audioLevelRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const pulseCursorPreview = useCallback((label: string, targetEl?: HTMLElement | null) => {
    if (cursorTimerRef.current) window.clearTimeout(cursorTimerRef.current);
    let x = 50;
    let y = 12;
    if (targetEl) {
      const rect = targetEl.getBoundingClientRect();
      x = ((rect.left + rect.width / 2) / Math.max(1, window.innerWidth)) * 100;
      y = ((rect.top + rect.height / 2) / Math.max(1, window.innerHeight)) * 100;
    }
    setCursorState({ visible: true, x, y, label });
    cursorTimerRef.current = window.setTimeout(() => {
      setCursorState((prev) => ({ ...prev, visible: false }));
    }, 1500);
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/float/status', {
        headers: { 'x-horus-client': getClientId() },
      });
      if (!res.ok) return;
      const data = await res.json();
      setReady(Boolean(data.ready));
      setAccountEmail(data.accountEmail ?? null);
      setAccountCount(Number(data.accountCount) || 0);
      setNineRouterFallback(Boolean(data.nineRouterFallbackReady));
      if (data.quota) setQuota(data.quota);
      if (data.rotation) setRotation(data.rotation);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    try {
      localStorage.setItem('horus-float-thinking', thinkingEnabled ? '1' : '0');
    } catch {
      // ignore
    }
  }, [thinkingEnabled]);

  useEffect(() => {
    if (expanded) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, expanded]);

  const stopAudioPlayback = useCallback(() => {
    if (analyserRafRef.current) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    audioLevelRef.current = 0;
  }, []);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    audioLevelRef.current = 0;
  }, []);

  const cancelAll = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    stopAudioPlayback();
    stopListening();
    setState('idle');
    setTranscript('');
  }, [stopAudioPlayback, stopListening]);

  // High-reliability neural MP3 playback (Edge Neural id-ID-ArdiNeural / Gemini / Google MP3)
  // Plays cleanly in both browsers and Android WebView inside APK!
  const speakText = useCallback(
    async (text: string, emotion?: string) => {
      if (!voiceEnabled || !text.trim()) {
        setState('idle');
        return;
      }
      stopAudioPlayback();
      setState('speaking');
      try {
        const res = await fetch('/api/float/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, emotion, voice: 'id-ID-ArdiNeural' }),
        });
        if (!res.ok) throw new Error('TTS gagal');
        const data = (await res.json()) as { ok?: boolean; audioBase64?: string; mimeType?: string };
        if (!data.audioBase64) throw new Error('Audio kosong');

        const binary = atob(data.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const blob = new Blob([bytes], { type: data.mimeType || 'audio/mpeg' });
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;

        const audio = new Audio(url);
        audioRef.current = audio;

        // Drive waveform dynamically with Web Audio analyser when allowed
        try {
          const AudioCtx =
            window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const ctx = audioCtxRef.current || new AudioCtx();
            audioCtxRef.current = ctx;
            if (ctx.state === 'suspended') await ctx.resume();
            const src = ctx.createMediaElementSource(audio);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 64;
            src.connect(analyser);
            analyser.connect(ctx.destination);
            const bins = new Uint8Array(analyser.frequencyBinCount);
            const tick = () => {
              if (!audioRef.current || audioRef.current.paused) {
                audioLevelRef.current = 0;
                return;
              }
              analyser.getByteFrequencyData(bins);
              let sum = 0;
              for (let i = 0; i < bins.length; i++) sum += bins[i];
              audioLevelRef.current = Math.min(1, sum / (bins.length * 115));
              analyserRafRef.current = requestAnimationFrame(tick);
            };
            analyserRafRef.current = requestAnimationFrame(tick);
          }
        } catch {
          // Synthetic wave fallback still animates smoothly via DynamicWaveform
        }

        audio.onended = () => {
          stopAudioPlayback();
          setState('idle');
        };
        audio.onerror = () => {
          stopAudioPlayback();
          setState('idle');
        };
        await audio.play();
      } catch {
        // Fallback: native browser/device speechSynthesis if offline
        try {
          if ('speechSynthesis' in window) {
            const utt = new SpeechSynthesisUtterance(text);
            utt.lang = 'id-ID';
            utt.rate = 1.04;
            utt.onend = () => setState('idle');
            utt.onerror = () => setState('idle');
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(utt);
            return;
          }
        } catch {
          // silent
        }
        setState('idle');
      }
    },
    [voiceEnabled, stopAudioPlayback],
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean) return;
      stopAudioPlayback();
      stopListening();
      setTranscript('');
      setInput('');

      const userMsg: FloatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: clean,
      };
      setMessages((prev) => [...prev.slice(-18), userMsg]);
      setState('thinking');

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const history = messages.slice(-6).map((m) => ({ role: m.role, text: m.text }));
        const res = await fetch('/api/float/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-horus-client': getClientId(),
          },
          body: JSON.stringify({
            message: clean,
            history,
            pageContext,
            thinking: thinkingEnabled,
            control: controlEnabled,
            wantTts: false,
          }),
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          if (data?.code === 'ANTIGRAVITY_NOT_CONNECTED') {
            setReady(false);
          }
          throw new Error(data?.error || 'Jarvis belum bisa merespons.');
        }

        if (data.quota) setQuota(data.quota);
        if (data.rotation) setRotation(data.rotation);
        setReady(true);

        const assistantMsg: FloatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: String(data.reply || 'Siap.'),
          model: data.model,
          provider: data.provider,
          rotated: Boolean(data.rotated),
          searchedQuery: data.searchedQuery,
          openUrl: data.openUrl,
          tradePlan: data.tradePlan,
          waAction: data.waAction ? { ...data.waAction, status: 'pending' } : undefined,
        };
        setMessages((prev) => [...prev.slice(-18), assistantMsg]);

        if (data.openUrl) {
          pulseCursorPreview('Buka tautan');
        }
        void speakText(assistantMsg.text, data.emotion);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        const text = err instanceof Error ? err.message : 'Gagal menghubungi server.';
        setMessages((prev) => [...prev, { id: `e-${Date.now()}`, role: 'assistant', text }]);
        setState('idle');
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [messages, pageContext, thinkingEnabled, controlEnabled, speakText, stopAudioPlayback, stopListening, pulseCursorPreview],
  );

  const toggleListen = useCallback(() => {
    if (state === 'listening') {
      stopListening();
      setState('idle');
      return;
    }
    stopAudioPlayback();
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      setExpanded(true);
      inputRef.current?.focus();
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'id-ID';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let finalChunk = '';
      rec.onstart = () => {
        setState('listening');
        setTranscript('Mendengarkan...');
      };
      rec.onresult = (ev) => {
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) finalChunk += `${r[0].transcript} `;
          else interim += r[0].transcript;
        }
        setTranscript((finalChunk + interim).trim());
        audioLevelRef.current = 0.55 + Math.random() * 0.35;
      };
      rec.onerror = () => {
        stopListening();
        setState('idle');
        setTranscript('');
      };
      rec.onend = () => {
        recognitionRef.current = null;
        audioLevelRef.current = 0;
        const heard = finalChunk.trim();
        if (heard) {
          void sendMessage(heard);
        } else {
          setState('idle');
          setTranscript('');
        }
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setState('idle');
    }
  }, [state, stopAudioPlayback, stopListening, sendMessage]);

  const handleConfirmWa = useCallback(async (msgId: string, wa: FloatWaAction) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId && m.waAction ? { ...m, waAction: { ...m.waAction, status: 'sending' } } : m)),
    );
    try {
      const res = await fetch('/api/float/wa-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: wa.to, message: wa.message }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId && m.waAction
              ? { ...m, waAction: { ...m.waAction, status: 'failed', error: data?.error, fallbackUrl: data?.fallbackUrl } }
              : m,
          ),
        );
        return;
      }
      pulseCursorPreview('WA terkirim');
      setMessages((prev) =>
        prev.map((m) => (m.id === msgId && m.waAction ? { ...m, waAction: { ...m.waAction, status: 'sent' } } : m)),
      );
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId && m.waAction
            ? { ...m, waAction: { ...m.waAction, status: 'failed', error: err instanceof Error ? err.message : 'Gagal' } }
            : m,
        ),
      );
    }
  }, [pulseCursorPreview]);

  const handleStartOAuth = useCallback(async () => {
    setOauthErr('');
    setOauthLoading(true);
    try {
      const res = await fetch('/api/providers/antigravity/oauth/start', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.url) throw new Error(data.error || 'Gagal memulai login.');
      setOauthUrl(data.url);
    } catch (err) {
      setOauthErr(err instanceof Error ? err.message : 'Gagal memulai login.');
    } finally {
      setOauthLoading(false);
    }
  }, []);

  const handleCompleteOAuth = useCallback(async () => {
    if (!oauthCode.trim()) return;
    setOauthErr('');
    setOauthLoading(true);
    try {
      const res = await fetch('/api/providers/antigravity/oauth/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: oauthCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Kode otorisasi tidak valid.');
      setOauthCode('');
      setOauthUrl('');
      await refreshStatus();
    } catch (err) {
      setOauthErr(err instanceof Error ? err.message : 'Verifikasi gagal.');
    } finally {
      setOauthLoading(false);
    }
  }, [oauthCode, refreshStatus]);

  useEffect(() => {
    return () => {
      cancelAll();
      if (cursorTimerRef.current) window.clearTimeout(cursorTimerRef.current);
    };
  }, [cancelAll]);

  return (
    <>
      {/* Custom AI-Generated Jarvis Cursor (appears smoothly during automated actions) */}
      <AnimatePresence>
        {cursorState.visible && (
          <motion.div
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1, left: `${cursorState.x}%`, top: `${cursorState.y}%` }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            className="pointer-events-none fixed z-[9999]"
            style={{ transform: 'translate(-4px, -4px)' }}
          >
            <span className="absolute -left-2 -top-2 h-8 w-8 rounded-full border border-cyan-400/70 bg-cyan-400/15 animate-ping" />
            <img
              src="/assets/jarvis-cursor.png"
              alt=""
              className="relative h-8 w-8 select-none drop-shadow-[0_0_10px_rgba(34,211,238,0.8)]"
              draggable={false}
            />
            {cursorState.label && (
              <span className="ml-5 -mt-1 block whitespace-nowrap rounded-full bg-[#0A0A0D]/95 px-2.5 py-0.5 text-[11px] font-medium text-cyan-200 border border-cyan-400/30 shadow-lg">
                {cursorState.label}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top-Center iPhone Dynamic Island Jarvis Bar (Always Active) */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-50 flex flex-col items-center px-3"
        style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}
      >
        {/* Obsidian Camera-Cutout Pill */}
        <motion.div
          layout
          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
          className="pointer-events-auto relative flex items-center gap-2.5 rounded-full bg-[#0A0A0D] px-3.5 py-1.5 text-white border border-white/15 shadow-[0_10px_30px_rgba(0,0,0,0.45)]"
          style={{
            minHeight: 36,
            maxWidth: 'calc(100vw - 24px)',
          }}
        >
          {/* Subtle iPhone camera lens dot */}
          <span
            className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full bg-[#16181F] ring-1 ring-white/10"
            aria-hidden="true"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full transition-colors duration-300 ${
                state === 'listening'
                  ? 'bg-emerald-400'
                  : state === 'thinking'
                    ? 'bg-amber-300'
                    : state === 'speaking'
                      ? 'bg-cyan-300'
                      : 'bg-cyan-500/80'
              }`}
            />
          </span>

          {/* Tap center area to toggle expand / voice waveform only when idle */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 items-center gap-2.5 py-0.5 text-left focus:outline-none"
            aria-label={expanded ? 'Tutup panel Jarvis' : 'Buka Jarvis'}
            aria-expanded={expanded}
          >
            <DynamicWaveform state={state} levelRef={audioLevelRef} compact />
            {state === 'listening' && transcript && (
              <span className="max-w-[140px] truncate text-[12px] font-medium text-emerald-200">
                {transcript}
              </span>
            )}
          </button>

          {/* Direct voice mic trigger inside the island */}
          <button
            type="button"
            onClick={() => {
              if (state === 'speaking' || state === 'thinking') {
                cancelAll();
              } else {
                toggleListen();
              }
            }}
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
              state === 'listening'
                ? 'bg-emerald-500/25 text-emerald-300'
                : state === 'speaking' || state === 'thinking'
                  ? 'bg-white/15 text-white hover:bg-white/25'
                  : 'text-zinc-300 hover:bg-white/10 hover:text-white'
            }`}
            aria-label={
              state === 'listening'
                ? 'Berhenti mendengarkan'
                : state === 'speaking' || state === 'thinking'
                  ? 'Hentikan Jarvis'
                  : 'Bicara dengan Jarvis'
            }
          >
            {state === 'listening' ? (
              <MicOff className="h-3.5 w-3.5" />
            ) : state === 'speaking' || state === 'thinking' ? (
              <Square className="h-3 w-3 fill-current" />
            ) : (
              <Mic className="h-3.5 w-3.5" />
            )}
          </button>
        </motion.div>

        {/* Expanded Jarvis Command Panel directly beneath the Dynamic Island */}
        <AnimatePresence>
          {expanded && (
            <motion.section
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className="pointer-events-auto mt-2 flex w-full max-w-[390px] flex-col overflow-hidden rounded-[26px] border border-white/15 bg-[#0A0A0D]/95 text-zinc-100 shadow-[0_24px_60px_rgba(0,0,0,0.65)] backdrop-blur-xl"
              aria-label="Panel perintah Jarvis"
            >
              {/* Header: Live Waveform + Minimal Controls */}
              <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <DynamicWaveform state={state} levelRef={audioLevelRef} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold tracking-tight text-white">Jarvis</div>
                    <div className="truncate text-[11px] text-zinc-400">
                      {!ready
                        ? 'Hubungkan akun dulu'
                        : state === 'listening'
                          ? 'Mendengarkan suaramu…'
                          : state === 'speaking'
                            ? 'Suara neural aktif'
                            : accountCount > 0
                              ? `${accountCount} akun · Auto-rotasi`
                              : nineRouterFallback
                                ? '9Router aktif'
                                : 'Siap membantu'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setVoiceEnabled((v) => !v)}
                    className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                      voiceEnabled ? 'text-cyan-300 hover:bg-white/10' : 'text-zinc-500 hover:bg-white/10'
                    }`}
                    aria-label={voiceEnabled ? 'Matikan suara' : 'Aktifkan suara'}
                    title={voiceEnabled ? 'Suara neural aktif' : 'Suara nonaktif'}
                  >
                    {voiceEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white transition-colors"
                    aria-label="Tutup panel Jarvis"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Compact Mode Bar (Think & Control + Quota/Rotation summary) */}
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-3.5 py-2 text-[11px]">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setThinkingEnabled((v) => !v)}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-full px-2.5 font-medium transition-colors ${
                      thinkingEnabled
                        ? 'bg-amber-400/20 text-amber-200 border border-amber-400/40'
                        : 'bg-white/[0.06] text-zinc-300 hover:bg-white/10 border border-transparent'
                    }`}
                  >
                    <Brain className="h-3.5 w-3.5" />
                    Think
                  </button>
                  <button
                    type="button"
                    onClick={() => setControlEnabled((v) => !v)}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-full px-2.5 font-medium transition-colors ${
                      controlEnabled
                        ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/40'
                        : 'bg-white/[0.06] text-zinc-400 hover:bg-white/10 border border-transparent'
                    }`}
                  >
                    <Hand className="h-3.5 w-3.5" />
                    Gerak
                  </button>
                </div>
                <div className="flex items-center gap-2 text-zinc-400 tabular-nums">
                  {rotation && rotation.rotations > 0 && (
                    <span className="inline-flex items-center gap-1 text-emerald-300" title="Rotasi otomatis aktif">
                      <RotateCw className="h-3 w-3" />
                      {rotation.rotations}x
                    </span>
                  )}
                  {quota && (
                    <span title="Sisa kuota hemat 20x">
                      {quota.remaining}/{quota.limit}
                    </span>
                  )}
                </div>
              </div>

              {/* Inline Antigravity OAuth setup when no provider is connected */}
              {!ready && (
                <div className="border-b border-white/10 bg-white/[0.03] px-4 py-3 space-y-2.5">
                  <div className="flex items-start gap-2 text-[12px] text-zinc-300">
                    <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
                    <span>Masuk akun Google Antigravity supaya Jarvis langsung pakai rotasi otomatis.</span>
                  </div>
                  {!oauthUrl ? (
                    <button
                      type="button"
                      onClick={() => void handleStartOAuth()}
                      disabled={oauthLoading}
                      className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-white text-[13px] font-semibold text-[#0A0A0D] hover:bg-zinc-200 transition-colors disabled:opacity-60"
                    >
                      {oauthLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Hubungkan Antigravity
                    </button>
                  ) : (
                    <div className="space-y-2">
                      <a
                        href={oauthUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-cyan-300 hover:underline"
                      >
                        Buka halaman login Google <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={oauthCode}
                          onChange={(e) => setOauthCode(e.target.value)}
                          placeholder="Tempel kode otorisasi…"
                          className="min-h-[38px] flex-1 rounded-xl border border-white/15 bg-black/50 px-3 text-[12px] text-white placeholder:text-zinc-500 focus:border-cyan-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => void handleCompleteOAuth()}
                          disabled={oauthLoading || !oauthCode.trim()}
                          className="flex min-h-[38px] items-center justify-center rounded-xl bg-cyan-400 px-3.5 text-[12px] font-semibold text-[#0A0A0D] disabled:opacity-50"
                        >
                          {oauthLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Simpan'}
                        </button>
                      </div>
                    </div>
                  )}
                  {oauthErr && <p className="text-[11px] text-rose-300">{oauthErr}</p>}
                </div>
              )}

              {/* Messages Feed */}
              <div className="max-h-[42vh] space-y-2.5 overflow-y-auto px-3.5 py-3">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-cyan-500/20 text-cyan-50 border border-cyan-400/25'
                          : 'bg-white/[0.07] text-zinc-100'
                      }`}
                    >
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>

                      {msg.openUrl && (
                        <a
                          href={msg.openUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => pulseCursorPreview('Membuka tautan', e.currentTarget)}
                          className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-cyan-300 hover:underline"
                        >
                          Buka tautan <ExternalLink className="h-3 w-3" />
                        </a>
                      )}

                      {msg.tradePlan && (
                        <div className="mt-2.5 rounded-xl border border-white/10 bg-black/40 p-2.5 text-[11px] space-y-1">
                          <div className="flex items-center justify-between font-semibold text-white">
                            <span className="flex items-center gap-1">
                              {msg.tradePlan.action === 'BUY' ? (
                                <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <TrendingDown className="h-3.5 w-3.5 text-rose-400" />
                              )}
                              {msg.tradePlan.symbol} · {msg.tradePlan.action}
                            </span>
                            <span className="text-zinc-400">{msg.tradePlan.timeframe}</span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5 text-[10px] text-zinc-300 tabular-nums">
                            <div>
                              <span className="text-zinc-500">Entry</span>
                              <div>{msg.tradePlan.entry}</div>
                            </div>
                            <div>
                              <span className="text-zinc-500">SL</span>
                              <div className="text-rose-300">{msg.tradePlan.stopLoss}</div>
                            </div>
                            <div>
                              <span className="text-zinc-500">TP</span>
                              <div className="text-emerald-300">{msg.tradePlan.takeProfit}</div>
                            </div>
                          </div>
                          <p className="text-[10px] text-zinc-400">{msg.tradePlan.rationale}</p>
                        </div>
                      )}

                      {msg.waAction && (
                        <div className="mt-2.5 rounded-xl border border-emerald-400/25 bg-emerald-500/10 p-2.5 text-[12px] space-y-2">
                          <div className="flex items-center gap-1.5 font-medium text-emerald-200">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Kirim WhatsApp ke {msg.waAction.to}?
                          </div>
                          <p className="text-[11px] text-zinc-200">“{msg.waAction.message}”</p>
                          {msg.waAction.status === 'sent' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
                              <Check className="h-3.5 w-3.5" /> Terkirim
                            </span>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={msg.waAction.status === 'sending'}
                                onClick={() => void handleConfirmWa(msg.id, msg.waAction!)}
                                className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-emerald-500 px-3 text-[11px] font-semibold text-[#0A0A0D] hover:bg-emerald-400"
                              >
                                <Send className="h-3 w-3" />
                                {msg.waAction.status === 'sending' ? 'Mengirim…' : 'Konfirmasi Kirim'}
                              </button>
                              {msg.waAction.fallbackUrl && (
                                <a
                                  href={msg.waAction.fallbackUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-[11px] text-emerald-200 underline"
                                >
                                  Buka WA
                                </a>
                              )}
                            </div>
                          )}
                          {msg.waAction.error && <p className="text-[10px] text-rose-300">{msg.waAction.error}</p>}
                        </div>
                      )}
                    </div>
                    {msg.role === 'assistant' && msg.model && (
                      <span className="mt-1 px-1 text-[10px] text-zinc-500">
                        {msg.provider === '9router' ? '9Router' : msg.model}
                        {msg.rotated ? ' · auto-ganti' : ''}
                      </span>
                    )}
                  </div>
                ))}
                <div ref={messagesEndRef} />
              </div>

              {/* Clean Single Input Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendMessage(input);
                }}
                className="flex items-center gap-2 border-t border-white/10 bg-black/40 p-2.5"
              >
                <button
                  type="button"
                  onClick={toggleListen}
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
                    state === 'listening'
                      ? 'bg-emerald-500 text-[#0A0A0D]'
                      : 'bg-white/[0.08] text-zinc-200 hover:bg-white/15'
                  }`}
                  aria-label="Bicara"
                >
                  {state === 'listening' ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                </button>
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Perintahkan Jarvis…"
                  className="h-10 min-w-0 flex-1 rounded-full bg-white/[0.07] px-4 text-[13px] text-white placeholder:text-zinc-500 focus:outline-none focus:ring-1 focus:ring-cyan-400/60"
                />
                {state === 'thinking' || state === 'speaking' ? (
                  <button
                    type="button"
                    onClick={cancelAll}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-[#0A0A0D] hover:bg-zinc-200"
                    aria-label="Hentikan Jarvis"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim()}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cyan-400 text-[#0A0A0D] transition-opacity disabled:opacity-35 hover:bg-cyan-300"
                    aria-label="Kirim perintah"
                  >
                    <ArrowUp className="h-4.5 w-4.5" />
                  </button>
                )}
              </form>
              {accountEmail && (
                <div className="sr-only">Akun aktif: {accountEmail}</div>
              )}
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
