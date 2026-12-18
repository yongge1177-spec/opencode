import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';

export type LivingFaceState = 'idle' | 'listening' | 'thinking' | 'speaking';
export type LivingFaceEmotion =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'surprised'
  | 'sad'
  | 'curious'
  | 'focused'
  | 'wink'
  | 'love'
  | 'trading';

export interface HorusLivingFaceHandle {
  speakWord: (word: string, rate?: number) => void;
  setAudioLevel: (level: number) => void;
  pulsePop: () => void;
  triggerBlink: () => void;
}

interface HorusLivingFaceProps {
  state: LivingFaceState;
  emotion?: LivingFaceEmotion;
  width?: number;
  height?: number;
  showTopDots?: boolean;
  mini?: boolean;
  className?: string;
  onClick?: () => void;
  ariaLabel?: string;
}

const CORAL = '#F94D3B';
const CORAL_DEEP = '#E53D2C';
const INK = '#0B0B0D';
const PINK_CHEEK = '255, 118, 134';
const TRADE_GREEN = '#10B981';

interface Viseme {
  open: number;
  width: number;
  durMs: number;
}

export const HorusLivingFace = forwardRef<HorusLivingFaceHandle, HorusLivingFaceProps>(
  function HorusLivingFace(
    {
      state,
      emotion = 'neutral',
      width = 240,
      height = 136,
      showTopDots = true,
      mini = false,
      className = '',
      onClick,
      ariaLabel = 'Horus floating assistant',
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const stateRef = useRef<LivingFaceState>(state);
    const emotionRef = useRef<LivingFaceEmotion>(emotion);
    const visemesRef = useRef<Viseme[]>([]);
    const currentVisRef = useRef<Viseme | null>(null);
    const visEndRef = useRef(0);
    const lastVisAtRef = useRef(0);
    const levelRef = useRef(0);
    const popRef = useRef(0);
    const blinkStartRef = useRef(-1);
    const doubleBlinkPendingRef = useRef(false);

    stateRef.current = state;
    useEffect(() => {
      if (emotion !== emotionRef.current) {
        emotionRef.current = emotion;
        popRef.current = 1;
      }
    }, [emotion]);

    useImperativeHandle(ref, () => ({
      speakWord(word: string, rate = 1.05) {
        if (!word) return;
        const dur = 88 / Math.max(0.65, rate);
        const w = word.toLowerCase();
        for (let i = 0; i < w.length && visemesRef.current.length < 48; i++) {
          const ch = w[i];
          if (ch === 'a') visemesRef.current.push({ open: 0.96, width: 1.12, durMs: dur });
          else if (ch === 'e') visemesRef.current.push({ open: 0.62, width: 1.28, durMs: dur });
          else if (ch === 'i') visemesRef.current.push({ open: 0.36, width: 1.36, durMs: dur * 0.85 });
          else if (ch === 'o') visemesRef.current.push({ open: 0.82, width: 0.68, durMs: dur });
          else if (ch === 'u') visemesRef.current.push({ open: 0.52, width: 0.58, durMs: dur });
          else if (ch === 'b' || ch === 'm' || ch === 'p') {
            visemesRef.current.push({ open: 0.03, width: 0.94, durMs: dur * 0.62 });
          } else if (ch === 'f' || ch === 'v') {
            visemesRef.current.push({ open: 0.14, width: 1.05, durMs: dur * 0.55 });
          }
        }
        lastVisAtRef.current = performance.now();
      },
      setAudioLevel(level: number) {
        const clamped = Math.max(0, Math.min(1, level));
        levelRef.current = Math.max(levelRef.current, clamped);
      },
      pulsePop() {
        popRef.current = 1;
      },
      triggerBlink() {
        blinkStartRef.current = performance.now();
      },
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);

      const prefersReduced =
        typeof window !== 'undefined' &&
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      let raf = 0;
      let startAt = performance.now();
      let lastAt = startAt;
      let nextBlinkAt = startAt + 1400 + Math.random() * 2000;
      let nextGlanceAt = startAt + 2000 + Math.random() * 2600;
      let glanceX = 0;
      let glanceY = 0;

      // Animated physics state
      let lookX = 0;
      let lookY = 0;
      let eyeOpen = 1;
      let eyeBoost = 1;
      let rightEyeScale = 1;
      let mouthOpen = 0.24;
      let mouthSmile = 0.26;
      let mouthWidth = 1;
      let bobY = 0;
      let tiltDeg = 0;
      let cheek = 0;
      let shownLevel = 0;
      let faceShift = 0;
      let speechPhase = 0;
      let eyebrowLift = 0;
      let eyebrowTilt = 0;

      const roundRectPath = (x: number, y: number, w: number, h: number, r: number) => {
        const rad = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + rad, y);
        ctx.arcTo(x + w, y, x + w, y + h, rad);
        ctx.arcTo(x + w, y + h, x, y + h, rad);
        ctx.arcTo(x, y + h, x, y, rad);
        ctx.arcTo(x, y, x + w, y, rad);
        ctx.closePath();
      };

      const drawHeart = (cx: number, cy: number, s: number, color: string) => {
        ctx.save();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(cx, cy + s * 0.56);
        ctx.bezierCurveTo(cx - s * 0.85, cy + s * 0.06, cx - s * 0.72, cy - s * 0.66, cx, cy - s * 0.2);
        ctx.bezierCurveTo(cx + s * 0.72, cy - s * 0.66, cx + s * 0.85, cy + s * 0.06, cx, cy + s * 0.56);
        ctx.closePath();
        ctx.fill();
        // glossy glint on heart
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.beginPath();
        ctx.ellipse(cx - s * 0.24, cy - s * 0.2, s * 0.14, s * 0.09, -0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };

      const draw = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastAt) / 1000));
        lastAt = now;
        const t = (now - startAt) / 1000;
        const st = stateRef.current;
        const emo = emotionRef.current;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const dotSpace = showTopDots && !mini ? height * 0.2 : 0;
        const bodyMaxW = mini ? width * 0.92 : width * 0.82;
        const bodyMaxH = (height - dotSpace) * (mini ? 0.86 : 0.78);
        const fh = Math.min(bodyMaxH, bodyMaxW * 0.54);
        const fw = Math.min(bodyMaxW, fh * 2.02);
        const cx = width / 2;
        const cy = dotSpace + (height - dotSpace) / 2;

        // ---- Target parameters per state ----
        let tLookX = 0;
        let tLookY = 0;
        let tOpen = 1.0;
        let tBoost = 1.0;
        let tRightScale = 1.0;
        let tM = 0.26;
        let tSm = 0.28;
        let tW = 1.0;
        let tBob = Math.sin(t * 2.1) * (mini ? 0.025 : 0.02);
        let tTilt = Math.sin(t * 1.15) * (mini ? 1.4 : 1.0);
        let tCheek = 0.14;
        let tShift = 0;
        let tBrowLift = 0;
        let tBrowTilt = 0;

        if (st === 'listening') {
          tLookY = -0.04;
          tOpen = 1.12;
          tM = 0.18 + 0.74 * shownLevel;
          tSm = 0.1;
          tW = 0.62 + 0.34 * shownLevel;
          tCheek = 0.48;
          tBrowLift = 0.12;
          tBob = Math.sin(t * 3.4) * 0.02 + shownLevel * -0.025;
        } else if (st === 'thinking') {
          tLookX = Math.sin(t * 2.5) * 0.14;
          tLookY = -0.06;
          tOpen = 0.92;
          tM = 0.06;
          tSm = 0.02;
          tW = 0.64;
          tBob = Math.sin(t * 2.8) * 0.022;
          tTilt = Math.sin(t * 1.7) * 3.6;
          tShift = Math.sin(t * 2.5) * 0.035;
          tBrowLift = 0.06;
          tBrowTilt = -0.08;
        } else if (st === 'speaking') {
          if (!currentVisRef.current || now >= visEndRef.current) {
            currentVisRef.current = visemesRef.current.shift() || null;
            if (currentVisRef.current) visEndRef.current = now + currentVisRef.current.durMs;
          }
          if (currentVisRef.current && now < visEndRef.current) {
            tM = currentVisRef.current.open * 0.98;
            tW = currentVisRef.current.width;
          } else if (now - lastVisAtRef.current > 320) {
            // Smooth natural speaking rhythm fallback when word-boundary isn't emitted
            speechPhase += dt * (11.5 + Math.sin(t * 1.9) * 3.8);
            const syllableA = Math.abs(Math.sin(speechPhase));
            const syllableB = 0.45 + 0.55 * Math.abs(Math.sin(speechPhase * 0.41 + 0.7));
            tM = 0.1 + 0.88 * syllableA * syllableB;
            tW = 0.78 + 0.34 * syllableB;
          } else {
            tM = 0.07;
            tW = 0.86;
          }
          tSm = 0.22;
          tBob = Math.sin(t * 6.2) * 0.022;
          tTilt = Math.sin(t * 2.8) * 2.4;
          tCheek = 0.4;
          tShift = Math.sin(t * 2.2) * 0.015;
        }

        // Organic micro-saccades / eye glances
        if (now >= nextGlanceAt && !prefersReduced) {
          nextGlanceAt = now + 1600 + Math.random() * 2600;
          glanceX = (Math.random() - 0.5) * 0.12;
          glanceY = (Math.random() - 0.5) * 0.06;
        }
        if (st !== 'thinking') {
          tLookX += glanceX;
          tLookY += glanceY;
          tShift += glanceX * 0.22;
        }

        // ---- Emotion overrides ----
        let eyeMode: 'oval' | 'arc' | 'heart' = 'oval';
        let winkRight = false;
        let eyeTiltDeg = 0;

        switch (emo) {
          case 'happy':
            eyeMode = 'arc';
            tSm = 0.34;
            if (st !== 'speaking') {
              tM = 0.46;
              tW = 1.18;
            }
            tCheek = 0.85;
            tBob = Math.sin(t * 4.2) * 0.026;
            break;
          case 'excited':
            tOpen = 1.18;
            tBoost = 1.16;
            tSm = 0.36;
            if (st !== 'speaking') {
              tM = 0.66;
              tW = 1.24;
            }
            tCheek = 0.92;
            tBob = Math.abs(Math.sin(t * 7.2)) * -0.055;
            tTilt = Math.sin(t * 5.2) * 3.0;
            tBrowLift = 0.2;
            break;
          case 'surprised':
            tOpen = 1.26;
            tBoost = 1.18;
            tSm = 0.0;
            if (st !== 'speaking') {
              tM = 0.68;
              tW = 0.52;
            }
            tLookY = -0.03;
            tBrowLift = 0.28;
            break;
          case 'sad':
            tOpen = 0.78;
            eyeTiltDeg = 16;
            tSm = -0.18;
            if (st !== 'speaking') {
              tM = 0.08;
              tW = 0.84;
            }
            tLookY = 0.06;
            tTilt = -3.8;
            tCheek = 0.0;
            tBrowTilt = 0.22;
            tBrowLift = 0.05;
            break;
          case 'curious':
            tRightScale = 1.22;
            tTilt = 7.5 + Math.sin(t * 2.0) * 1.8;
            tSm = 0.08;
            if (st !== 'speaking') {
              tM = 0.14;
              tW = 0.66;
            }
            tLookX = 0.08;
            tLookY = -0.04;
            tBrowLift = 0.14;
            break;
          case 'focused':
            tOpen = 0.74;
            tSm = 0.06;
            if (st !== 'speaking') {
              tM = 0.06;
              tW = 0.72;
            }
            tBrowTilt = -0.14;
            break;
          case 'wink':
            winkRight = true;
            tSm = 0.34;
            if (st !== 'speaking') {
              tM = 0.34;
              tW = 1.12;
            }
            tTilt = -4.5;
            tCheek = 0.9;
            break;
          case 'love':
            eyeMode = 'heart';
            tSm = 0.34;
            if (st !== 'speaking') {
              tM = 0.38;
              tW = 1.12;
            }
            tCheek = 1.15;
            tBob = Math.sin(t * 5.2) * 0.032;
            break;
          case 'trading':
            tOpen = 0.82;
            tLookX = st === 'thinking' ? Math.sin(t * 3.8) * 0.16 : Math.sin(t * 1.9) * 0.1;
            tSm = 0.18;
            if (st !== 'speaking') {
              tM = 0.2;
              tW = 0.92;
            }
            tBrowTilt = -0.12;
            tCheek = 0.12;
            break;
          default:
            break;
        }

        const k = prefersReduced ? 1 : 1 - Math.exp(-dt * 12);
        const km = prefersReduced ? 1 : 1 - Math.exp(-dt * 26);
        lookX += (tLookX - lookX) * k;
        lookY += (tLookY - lookY) * k;
        eyeOpen += (tOpen - eyeOpen) * k;
        eyeBoost += (tBoost - eyeBoost) * k;
        rightEyeScale += (tRightScale - rightEyeScale) * k;
        mouthOpen += (tM - mouthOpen) * km;
        mouthSmile += (tSm - mouthSmile) * k;
        mouthWidth += (tW - mouthWidth) * (1 - Math.exp(-dt * 18));
        bobY += (tBob - bobY) * k;
        tiltDeg += (tTilt - tiltDeg) * k;
        cheek += (tCheek - cheek) * k;
        faceShift += (tShift - faceShift) * k;
        eyebrowLift += (tBrowLift - eyebrowLift) * k;
        eyebrowTilt += (tBrowTilt - eyebrowTilt) * k;
        shownLevel += (levelRef.current - shownLevel) * (1 - Math.exp(-dt * 20));
        levelRef.current = Math.max(0, levelRef.current - dt * 1.8);
        popRef.current = Math.max(0, popRef.current - dt * 3.4);

        // ---- Top 3 animated coral dots (exact signature from reference image!) ----
        if (showTopDots && !mini) {
          const dotY = Math.max(10, cy - fh / 2 - fh * 0.22);
          const dotR = Math.max(3.5, fh * 0.056);
          const gap = dotR * 3.1;
          for (let i = 0; i < 3; i++) {
            const dx = cx + (i - 1) * gap;
            let alpha = i === 0 ? 1 : i === 1 ? 0.62 : 0.3;
            let scale = 1;
            if (st === 'thinking' || st === 'listening') {
              const wave = Math.sin(t * 7.2 - i * 1.05) * 0.5 + 0.5;
              alpha = 0.25 + 0.75 * wave;
              scale = 0.86 + 0.36 * wave;
            } else if (st === 'speaking') {
              const wave = Math.abs(Math.sin(t * 10 + i * 1.1));
              alpha = 0.4 + 0.6 * wave;
              scale = 0.88 + 0.28 * wave;
            }
            ctx.fillStyle = emo === 'trading' && i === 0 ? TRADE_GREEN : CORAL;
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.arc(dx, dotY - (st === 'thinking' ? (scale - 1) * dotR * 1.2 : 0), dotR * scale, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }

        // ---- Ripple rings when listening ----
        if (st === 'listening' && !prefersReduced) {
          for (let i = 0; i < 2; i++) {
            const p = (t * 0.9 + i * 0.5) % 1;
            const grow = fh * (0.04 + 0.26 * p) + fh * 0.14 * shownLevel;
            ctx.strokeStyle = CORAL;
            ctx.globalAlpha = (1 - p) * (0.28 + 0.45 * shownLevel);
            ctx.lineWidth = Math.max(1.5, fh * 0.032);
            roundRectPath(
              cx - fw / 2 - grow,
              cy - fh / 2 - grow,
              fw + grow * 2,
              fh + grow * 2,
              (fh + grow * 2) / 2,
            );
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }

        // ---- Transform character body with squash/stretch & bounce ----
        ctx.save();
        ctx.translate(cx, cy + bobY * height);
        const popWave = Math.sin(popRef.current * Math.PI);
        const scX = 1 + 0.06 * popWave + (st === 'speaking' ? mouthOpen * 0.018 : 0);
        const scY = 1 + 0.075 * popWave - (st === 'speaking' ? mouthOpen * 0.015 : 0);
        ctx.scale(scX, scY);
        ctx.rotate((tiltDeg * Math.PI) / 180);

        // Soft ambient drop shadow
        ctx.save();
        ctx.fillStyle = 'rgba(249, 77, 59, 0.22)';
        roundRectPath(-fw / 2 + fh * 0.02, -fh / 2 + fh * 0.1, fw - fh * 0.04, fh * 0.96, fh / 2);
        ctx.fill();
        ctx.restore();

        // Outer coral-red capsule pill
        const bodyGrad = ctx.createLinearGradient(-fw / 2, -fh / 2, fw / 2, fh / 2);
        bodyGrad.addColorStop(0, CORAL);
        bodyGrad.addColorStop(1, CORAL_DEEP);
        ctx.fillStyle = bodyGrad;
        roundRectPath(-fw / 2, -fh / 2, fw, fh, fh / 2);
        ctx.fill();

        // Signature asymmetric inner white face (thicker coral rim on the left, matching reference image!)
        const borderRight = fh * 0.088;
        const borderY = fh * 0.088;
        const borderLeft = fh * 0.34;
        const shiftPx = faceShift * fw;
        const inLeft = -fw / 2 + borderLeft + shiftPx;
        const inRight = fw / 2 - borderRight + shiftPx * 0.55;
        const inTop = -fh / 2 + borderY;
        const inW = Math.max(fh * 0.9, inRight - inLeft);
        const inH = fh - borderY * 2;
        const faceCenterX = inLeft + inW / 2;
        const faceCenterY = inTop + inH / 2;

        ctx.fillStyle = '#FFFFFF';
        roundRectPath(inLeft, inTop, inW, inH, inH / 2);
        ctx.fill();

        // Subtle soft inner highlight on coral rim
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = Math.max(1, fh * 0.022);
        roundRectPath(-fw / 2 + fh * 0.04, -fh / 2 + fh * 0.04, fw - fh * 0.08, fh - fh * 0.08, fh / 2);
        ctx.stroke();

        // ---- Blink logic (with occasional double blink!) ----
        let blink = 1;
        if (blinkStartRef.current >= 0) {
          const bp = (now - blinkStartRef.current) / 145;
          if (bp >= 1) {
            blinkStartRef.current = -1;
            if (doubleBlinkPendingRef.current) {
              doubleBlinkPendingRef.current = false;
              nextBlinkAt = now + 110;
            }
          } else {
            blink = 1 - 0.93 * Math.sin(bp * Math.PI);
          }
        } else if (now >= nextBlinkAt && !prefersReduced) {
          blinkStartRef.current = now;
          doubleBlinkPendingRef.current = Math.random() < 0.22;
          nextBlinkAt = now + 2100 + Math.random() * 2900;
        }

        // ---- Cheek blush ----
        if (cheek > 0.06) {
          const chR = fh * 0.095;
          const chX = inW * 0.34;
          const chY = faceCenterY + fh * 0.12;
          for (const side of [-1, 1]) {
            ctx.fillStyle = `rgba(${PINK_CHEEK}, ${Math.min(0.45, cheek * 0.36)})`;
            ctx.beginPath();
            ctx.ellipse(
              faceCenterX + side * chX + lookX * fw * 0.14,
              chY + lookY * fh * 0.15,
              chR * 1.15,
              chR * 0.65,
              0,
              0,
              Math.PI * 2,
            );
            ctx.fill();
          }
        }

        // ---- Eyes (matching bold pill-oval eyes from reference image!) ----
        const eyeOffsetX = inW * 0.245;
        const eyeBaseW = fh * 0.185 * eyeBoost;
        const eyeBaseH = Math.max(fh * 0.042, fh * 0.29 * eyeOpen * blink * eyeBoost);
        const eyeBaseY = faceCenterY - fh * 0.02 + lookY * fh * 0.42;

        for (const side of [-1, 1]) {
          const ex = faceCenterX + side * eyeOffsetX + lookX * inW * 0.3;
          const sc = side === 1 ? rightEyeScale : 1;
          const isArc = eyeMode === 'arc' || (winkRight && side === 1);

          // Optional expressive subtle eyebrows for focused/surprised/sad/trading
          if (!mini && (Math.abs(eyebrowLift) > 0.04 || Math.abs(eyebrowTilt) > 0.05)) {
            ctx.save();
            ctx.translate(ex, eyeBaseY - eyeBaseH * sc * 0.62 - eyebrowLift * fh * 0.14);
            ctx.rotate(side * eyebrowTilt * 0.9);
            ctx.strokeStyle = INK;
            ctx.lineWidth = Math.max(2, fh * 0.042);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(-eyeBaseW * 0.48, 0);
            ctx.lineTo(eyeBaseW * 0.48, 0);
            ctx.stroke();
            ctx.restore();
          }

          if (eyeMode === 'heart') {
            drawHeart(ex, eyeBaseY, eyeBaseW * 1.25, '#F43F5E');
          } else if (isArc) {
            ctx.save();
            ctx.strokeStyle = INK;
            ctx.lineWidth = Math.max(2.6, fh * 0.068);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(ex, eyeBaseY + eyeBaseW * 0.28, eyeBaseW * 0.56, Math.PI * 1.14, Math.PI * 1.86);
            ctx.stroke();
            ctx.restore();
          } else {
            ctx.save();
            ctx.translate(ex, eyeBaseY);
            if (eyeTiltDeg !== 0) {
              ctx.rotate((side * eyeTiltDeg * Math.PI) / 180);
            }
            ctx.fillStyle = INK;
            const ew = eyeBaseW * sc;
            const eh = eyeBaseH * sc;
            roundRectPath(-ew / 2, -eh / 2, ew, eh, Math.min(ew, eh) / 2);
            ctx.fill();

            // Alive eye catchlight when eyes are open & expressive
            if (eh > fh * 0.12 && (emo === 'excited' || emo === 'surprised' || emo === 'curious' || emo === 'trading' || st === 'listening')) {
              ctx.fillStyle = 'rgba(255,255,255,0.92)';
              const glintR = ew * (emo === 'excited' ? 0.21 : 0.15);
              ctx.beginPath();
              ctx.arc(-ew * 0.18, -eh * 0.2, glintR, 0, Math.PI * 2);
              ctx.fill();
              if (emo === 'excited' || emo === 'surprised') {
                ctx.beginPath();
                ctx.arc(ew * 0.16, eh * 0.18, glintR * 0.52, 0, Math.PI * 2);
                ctx.fill();
              }
            }
            ctx.restore();
          }
        }

        // ---- Expressive lip-synced mouth (reference cute centered bowl smile!) ----
        const mx = faceCenterX + lookX * inW * 0.24;
        const my = faceCenterY + fh * 0.085 + lookY * fh * 0.18;
        const halfW = fh * 0.125 * mouthWidth;
        const curveUpper = fh * mouthSmile * 0.28;
        const depth = Math.max(fh * 0.02, fh * 0.2 * mouthOpen + (mouthSmile > 0 ? fh * 0.06 * mouthSmile : 0));

        ctx.save();
        ctx.beginPath();
        if (mouthSmile < -0.05 && mouthOpen < 0.2) {
          // Cute sad frown
          ctx.moveTo(mx - halfW * 0.85, my + fh * 0.06);
          ctx.quadraticCurveTo(mx, my - fh * 0.08, mx + halfW * 0.85, my + fh * 0.06);
          ctx.strokeStyle = INK;
          ctx.lineWidth = Math.max(2.6, fh * 0.058);
          ctx.lineCap = 'round';
          ctx.stroke();
        } else {
          // Reference cute half-moon bowl smile expanding into expressive talking mouth
          ctx.moveTo(mx - halfW, my);
          ctx.quadraticCurveTo(mx, my + curveUpper, mx + halfW, my);
          ctx.bezierCurveTo(
            mx + halfW * 0.86,
            my + depth * 1.25,
            mx - halfW * 0.86,
            my + depth * 1.25,
            mx - halfW,
            my,
          );
          ctx.closePath();
          ctx.fillStyle = INK;
          ctx.fill();
          ctx.strokeStyle = INK;
          ctx.lineWidth = Math.max(1.8, fh * 0.032);
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.stroke();

          // Cute coral-red tongue peeking inside when wide open (speaking / excited / happy!)
          if (mouthOpen > 0.36 && mouthSmile >= 0) {
            ctx.save();
            ctx.clip();
            ctx.fillStyle = '#FF6B6B';
            ctx.beginPath();
            ctx.ellipse(mx, my + depth * 0.92, halfW * 0.56, Math.max(2, depth * 0.48), 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }
        ctx.restore();

        // Trading subtle live indicator pill on bottom edge of coral rim when analyzing markets
        if (!mini && emo === 'trading') {
          const pulse = 0.65 + 0.35 * Math.sin(t * 5.2);
          ctx.fillStyle = TRADE_GREEN;
          ctx.globalAlpha = pulse;
          ctx.beginPath();
          ctx.arc(inRight - fh * 0.16, inTop + fh * 0.16, Math.max(3, fh * 0.042), 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }

        ctx.restore();
        raf = window.requestAnimationFrame(draw);
      };

      raf = window.requestAnimationFrame(draw);
      return () => window.cancelAnimationFrame(raf);
    }, [width, height, showTopDots, mini]);

    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={`relative inline-flex items-center justify-center bg-transparent border-0 p-0 focus:outline-none select-none cursor-pointer ${className}`}
        style={{ width, height }}
      >
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          className="block pointer-events-none"
          style={{ width, height }}
        />
      </button>
    );
  },
);
