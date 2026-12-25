import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { isNativeAndroidPhone } from '../lib/deviceBridge';

interface FloatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

interface HorusFloatWidgetProps {
  pageContext?: string;
  initialOpen?: boolean;
  overlay?: boolean;
}

type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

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

const WAVE_BARS = 9;

function DynamicWaveform({
  state,
  levelRef,
}: {
  state: VoiceState;
  levelRef: React.MutableRefObject<number>;
}) {
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);

  useEffect(() => {
    let raf = 0;
    let phase = 0;
    const render = () => {
      phase += state === 'speaking' ? 0.25 : state === 'listening' ? 0.19 : state === 'thinking' ? 0.16 : 0.045;
      const lvl = Math.min(1, Math.max(0, levelRef.current));
      for (let i = 0; i < WAVE_BARS; i++) {
        const el = barRefs.current[i];
        if (!el) continue;
        const center = (WAVE_BARS - 1) / 2;
        const dist = Math.abs(i - center) / Math.max(1, center);
        const envelope = 1 - dist * 0.48;
        let scale = 0.22;
        if (state === 'speaking') {
          const wave = Math.abs(Math.sin(phase * 1.4 + i * 0.72));
          const energy = Math.max(0.32, lvl);
          scale = 0.22 + (wave * 0.62 + energy * 0.56) * envelope;
        } else if (state === 'listening') {
          const wave = Math.abs(Math.sin(phase + i * 0.58));
          scale = 0.22 + (wave * 0.36 + lvl * 0.92) * envelope;
        } else if (state === 'thinking') {
          const sweep = 0.5 + 0.5 * Math.sin(phase * 1.85 - i * 0.62);
          scale = 0.18 + sweep * 0.6 * envelope;
        } else {
          const breath = 0.5 + 0.5 * Math.sin(phase + i * 0.55);
          scale = 0.16 + breath * 0.24 * envelope;
        }
        el.style.transform = `scaleY(${Math.min(1, Math.max(0.14, scale)).toFixed(3)})`;
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => cancelAnimationFrame(raf);
  }, [state, levelRef]);

  const barColor =
    state === 'listening'
      ? 'bg-emerald-400'
      : state === 'thinking'
        ? 'bg-amber-300'
        : state === 'speaking'
          ? 'bg-cyan-300'
          : 'bg-cyan-400/80';

  return (
    <span className="inline-flex h-5 items-center justify-center gap-[3.5px] px-1" aria-hidden="true">
      {Array.from({ length: WAVE_BARS }).map((_, i) => (
        <span
          key={i}
          ref={(el) => {
            barRefs.current[i] = el;
          }}
          className={`h-4 w-[2.8px] rounded-full transition-colors duration-200 ${barColor}`}
          style={{ transform: 'scaleY(0.24)', transformOrigin: 'center' }}
        />
      ))}
    </span>
  );
}

/**
 * Pure Dynamic Island voice bar:
 * - No text labels, no chat panel popup on tap.
 * - Tap anywhere to speak directly and hear a warm natural human AI reply (gemini-3.8-flash-tts).
 * - Automatically defers to the native Android Dynamic Island overlay when inside the APK.
 */
export function HorusFloatWidget({ pageContext }: HorusFloatWidgetProps) {
  const isNativeApk = isNativeAndroidPhone();
  const [state, setState] = useState<VoiceState>('idle');
  const [notice, setNotice] = useState('');
  const [cursorState, setCursorState] = useState<{ visible: boolean; x: number; y: number; label: string }>({
    visible: false,
    x: 50,
    y: 10,
    label: '',
  });

  const historyRef = useRef<FloatHistoryItem[]>([]);
  const audioLevelRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const cursorTimerRef = useRef<number | null>(null);

  const showTransientNotice = useCallback((text: string) => {
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    setNotice(text);
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 3200);
  }, []);

  const pulseCursor = useCallback((label: string) => {
    if (cursorTimerRef.current) window.clearTimeout(cursorTimerRef.current);
    setCursorState({ visible: true, x: 50, y: 12, label });
    cursorTimerRef.current = window.setTimeout(() => {
      setCursorState((prev) => ({ ...prev, visible: false }));
    }, 1500);
  }, []);

  const stopAudio = useCallback(() => {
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
    audioLevelRef.current = 0;
  }, []);

  const stopAll = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    stopAudio();
    stopListening();
    setState('idle');
  }, [stopAudio, stopListening]);

  // Flagship natural human voice (gemini-3.8-flash-tts 24kHz WAV via server) — never uses stiff Google Web Speech.
  const speakHuman = useCallback(
    async (text: string, emotion?: string) => {
      if (!text.trim()) {
        setState('idle');
        return;
      }
      stopAudio();
      setState('speaking');
      try {
        const res = await fetch('/api/float/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, emotion, voice: 'Puck' }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          audioBase64?: string;
          mimeType?: string;
          error?: string;
        };
        if (!res.ok || !data.audioBase64) {
          throw new Error(data.error || 'Suara natural belum siap.');
        }

        const binary = atob(data.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;

        const audio = new Audio(url);
        audioRef.current = audio;

        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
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
              audioLevelRef.current = Math.min(1, sum / (bins.length * 110));
              analyserRafRef.current = requestAnimationFrame(tick);
            };
            analyserRafRef.current = requestAnimationFrame(tick);
          }
        } catch {
          // smooth animated fallback bars continue automatically
        }

        audio.onended = () => {
          stopAudio();
          setState('idle');
        };
        audio.onerror = () => {
          stopAudio();
          setState('idle');
        };
        await audio.play();
      } catch (err) {
        stopAudio();
        setState('idle');
        showTransientNotice(err instanceof Error ? err.message : 'Suara gagal diputar');
      }
    },
    [stopAudio, showTransientNotice],
  );

  const sendVoiceTurn = useCallback(
    async (spoken: string) => {
      const clean = spoken.trim();
      if (!clean) {
        setState('idle');
        return;
      }
      setState('thinking');
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch('/api/float/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-horus-client': getClientId(),
          },
          body: JSON.stringify({
            message: clean,
            history: historyRef.current.slice(-6),
            pageContext,
            thinking: false,
            control: true,
            wantTts: false,
          }),
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Belum terhubung ke AI.');

        const reply = String(data.reply || '').trim();
        historyRef.current = [
          ...historyRef.current.slice(-8),
          { role: 'user', text: clean },
          { role: 'assistant', text: reply },
        ];
        if (data.openUrl) pulseCursor('Buka tautan');
        await speakHuman(reply, data.emotion);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        setState('idle');
        showTransientNotice(err instanceof Error ? err.message : 'Gagal terhubung');
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [pageContext, pulseCursor, speakHuman, showTransientNotice],
  );

  const toggleVoice = useCallback(() => {
    if (state === 'speaking' || state === 'thinking' || state === 'listening') {
      stopAll();
      return;
    }

    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      showTransientNotice('Mikrofon browser tidak didukung');
      return;
    }

    try {
      const rec = new Ctor();
      rec.lang = 'id-ID';
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      let finalText = '';
      rec.onstart = () => {
        setState('listening');
        audioLevelRef.current = 0.28;
      };
      rec.onresult = (ev) => {
        let chunk = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) finalText += `${r[0].transcript} `;
          else chunk += r[0].transcript;
        }
        if ((finalText + chunk).trim()) {
          audioLevelRef.current = 0.55 + Math.random() * 0.35;
        }
      };
      rec.onerror = () => {
        stopListening();
        setState('idle');
      };
      rec.onend = () => {
        recognitionRef.current = null;
        audioLevelRef.current = 0;
        const heard = finalText.trim();
        if (heard) {
          void sendVoiceTurn(heard);
        } else {
          setState('idle');
        }
      };
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setState('idle');
      showTransientNotice('Izinkan mikrofon dulu');
    }
  }, [state, stopAll, stopListening, sendVoiceTurn, showTransientNotice]);

  useEffect(() => {
    return () => {
      stopAll();
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      if (cursorTimerRef.current) window.clearTimeout(cursorTimerRef.current);
    };
  }, [stopAll]);

  // Inside the native Android APK, the single native Dynamic Island overlay handles every screen (including home/main screen).
  if (isNativeApk) return null;

  return (
    <>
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
              <span className="ml-5 -mt-1 block whitespace-nowrap rounded-full border border-cyan-400/30 bg-[#0A0A0D]/95 px-2.5 py-0.5 text-[11px] font-medium text-cyan-200 shadow-lg">
                {cursorState.label}
              </span>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className="pointer-events-none fixed inset-x-0 top-0 z-50 flex flex-col items-center px-3"
        style={{ paddingTop: 'max(8px, env(safe-area-inset-top))' }}
      >
        <motion.button
          type="button"
          onClick={toggleVoice}
          initial={{ opacity: 0, y: -24, scaleX: 0.35, scaleY: 0.6 }}
          animate={{
            opacity: 1,
            y: 0,
            scaleX: state === 'listening' || state === 'speaking' ? 1.12 : 1,
            scaleY: 1,
          }}
          whileTap={{ scale: 0.94 }}
          transition={{ type: 'spring', stiffness: 420, damping: 26, mass: 0.8 }}
          aria-label={
            state === 'listening'
              ? 'Berhenti mendengarkan'
              : state === 'speaking' || state === 'thinking'
                ? 'Hentikan suara'
                : 'Ketuk untuk langsung bicara'
          }
          className={`pointer-events-auto flex items-center gap-2.5 rounded-full bg-[#0A0A0D] px-3.5 py-2 border shadow-[0_12px_32px_rgba(0,0,0,0.48)] transition-colors focus:outline-none ${
            state === 'listening'
              ? 'border-emerald-400/50'
              : state === 'thinking'
                ? 'border-amber-300/45'
                : state === 'speaking'
                  ? 'border-cyan-300/50'
                  : 'border-white/15 hover:border-white/25'
          }`}
          style={{ minHeight: 36 }}
        >
          <span
            className="flex h-3 w-3 shrink-0 items-center justify-center rounded-full bg-[#16181F] ring-1 ring-white/10"
            aria-hidden="true"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full transition-colors duration-200 ${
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
          <DynamicWaveform state={state} levelRef={audioLevelRef} />
        </motion.button>

        <AnimatePresence>
          {notice && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.95 }}
              className="pointer-events-none mt-2 rounded-full border border-white/15 bg-[#0A0A0D]/92 px-3 py-1 text-[11px] font-medium text-zinc-200 shadow-lg backdrop-blur-md"
            >
              {notice}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}
