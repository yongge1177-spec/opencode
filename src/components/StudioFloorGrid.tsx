import { useEffect, useRef } from 'react';

interface StudioFloorGridProps {
  azimuthDeg: number;
  elevationDeg: number;
  zoomLevel: number;
  isBusy?: boolean;
  hasModel?: boolean;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function normalize(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

export function StudioFloorGrid({
  azimuthDeg,
  elevationDeg,
  zoomLevel,
  isBusy = false,
  hasModel = false,
}: StudioFloorGridProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const targetRef = useRef({ az: azimuthDeg, el: elevationDeg, zoom: zoomLevel, isBusy, hasModel });
  const currentRef = useRef({ az: azimuthDeg, el: elevationDeg, zoom: zoomLevel });
  const rafRef = useRef<number | null>(null);
  const pulsePhaseRef = useRef(0);

  targetRef.current = { az: azimuthDeg, el: elevationDeg, zoom: zoomLevel, isBusy, hasModel };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let disposed = false;

    const drawFrame = () => {
      if (disposed) return;

      const target = targetRef.current;
      const cur = currentRef.current;

      if (prefersReducedMotion) {
        cur.az = target.az;
        cur.el = target.el;
        cur.zoom = target.zoom;
      } else {
        // Shortest angular delta for azimuth
        const azDiff = ((target.az - cur.az + 540) % 360) - 180;
        cur.az += azDiff * 0.2;
        cur.el += (target.el - cur.el) * 0.2;
        cur.zoom += (target.zoom - cur.zoom) * 0.2;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const pxW = Math.round(width * dpr);
      const pxH = Math.round(height * dpr);

      if (canvas.width !== pxW || canvas.height !== pxH) {
        canvas.width = pxW;
        canvas.height = pxH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, width, height);

      // Subtle dark studio ambient glow centered on stage
      const stageY = target.hasModel ? height * 0.46 : height * 0.48;
      const glowRadius = Math.max(width, height) * 0.62;
      const bgGlow = ctx.createRadialGradient(
        width * 0.5,
        stageY,
        0,
        width * 0.5,
        stageY,
        glowRadius,
      );
      if (target.isBusy) {
        pulsePhaseRef.current = (pulsePhaseRef.current + 0.035) % (Math.PI * 2);
        const pulse = 0.08 + 0.04 * Math.sin(pulsePhaseRef.current);
        bgGlow.addColorStop(0, `rgba(56, 189, 248, ${(pulse + 0.08).toFixed(3)})`);
        bgGlow.addColorStop(0.45, 'rgba(30, 58, 138, 0.14)');
      } else {
        bgGlow.addColorStop(0, 'rgba(37, 99, 235, 0.14)');
        bgGlow.addColorStop(0.45, 'rgba(15, 23, 42, 0.26)');
      }
      bgGlow.addColorStop(1, 'rgba(7, 11, 18, 0)');
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, width, height);

      // 3D Camera Orbit Transform (Z-up Blender coordinate system)
      const safeElDeg =
        Math.abs(cur.el) < 6 ? (cur.el >= 0 ? 6 : -6) : Math.max(-72, Math.min(82, cur.el));
      const azRad = (cur.az * Math.PI) / 180;
      const elRad = (safeElDeg * Math.PI) / 180;
      const camDist = 6.8 / Math.max(0.45, Math.min(2.6, cur.zoom));

      const camPos: Vec3 = {
        x: camDist * Math.cos(elRad) * Math.sin(azRad),
        y: -camDist * Math.cos(elRad) * Math.cos(azRad),
        z: camDist * Math.sin(elRad),
      };

      const targetOffsetZ = target.hasModel ? -0.35 : -0.45;
      const forward = normalize({
        x: -camPos.x,
        y: -camPos.y,
        z: targetOffsetZ - camPos.z,
      });
      const worldUp: Vec3 = { x: 0, y: 0, z: 1 };
      const right = normalize(cross(forward, worldUp));
      const up = cross(right, forward);

      const fovScale = Math.min(width, height) * 0.88;
      const centerScreenX = width * 0.5;
      const centerScreenY = target.hasModel ? height * 0.48 : height * 0.5;
      const nearPlane = 0.25;

      const toCameraSpace = (wx: number, wy: number, wz = 0): Vec3 => {
        const dx = wx - camPos.x;
        const dy = wy - camPos.y;
        const dz = wz - camPos.z;
        return {
          x: dx * right.x + dy * right.y + dz * right.z,
          y: dx * up.x + dy * up.y + dz * up.z,
          z: dot({ x: dx, y: dy, z: dz }, forward),
        };
      };

      const drawWorldSegment = (
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        strokeStyle: string,
        lineWidth: number,
      ) => {
        let p1 = toCameraSpace(x1, y1, 0);
        let p2 = toCameraSpace(x2, y2, 0);

        if (p1.z < nearPlane && p2.z < nearPlane) return;
        if (p1.z < nearPlane) {
          const t = (nearPlane - p1.z) / (p2.z - p1.z);
          p1 = {
            x: p1.x + (p2.x - p1.x) * t,
            y: p1.y + (p2.y - p1.y) * t,
            z: nearPlane,
          };
        } else if (p2.z < nearPlane) {
          const t = (nearPlane - p2.z) / (p1.z - p2.z);
          p2 = {
            x: p2.x + (p1.x - p2.x) * t,
            y: p2.y + (p1.y - p2.y) * t,
            z: nearPlane,
          };
        }

        const sx1 = centerScreenX + (p1.x / p1.z) * fovScale;
        const sy1 = centerScreenY - (p1.y / p1.z) * fovScale;
        const sx2 = centerScreenX + (p2.x / p2.z) * fovScale;
        const sy2 = centerScreenY - (p2.y / p2.z) * fovScale;

        if (
          (sx1 < -200 && sx2 < -200) ||
          (sx1 > width + 200 && sx2 > width + 200) ||
          (sy1 < -200 && sy2 < -200) ||
          (sy1 > height + 200 && sy2 > height + 200)
        ) {
          return;
        }

        ctx.strokeStyle = strokeStyle;
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        ctx.moveTo(sx1, sy1);
        ctx.lineTo(sx2, sy2);
        ctx.stroke();
      };

      const gridExtent = 10;
      const minorStep = 0.5;
      const subSegments = 16;

      // 1) Minor subdivision grid squares (0.5m cells)
      for (let i = -gridExtent * 2; i <= gridExtent * 2; i += 1) {
        const coord = i * minorStep;
        const isMajor = i % 2 === 0;
        if (isMajor) continue;

        for (let s = 0; s < subSegments; s += 1) {
          const tA = -gridExtent + (2 * gridExtent * s) / subSegments;
          const tB = -gridExtent + (2 * gridExtent * (s + 1)) / subSegments;
          const mid = (tA + tB) * 0.5;
          const dist = Math.hypot(coord, mid);
          const fade = Math.max(0, 1 - dist / (gridExtent * 1.05));
          if (fade <= 0.02) continue;
          const alpha = (0.14 * fade * fade).toFixed(3);
          drawWorldSegment(coord, tA, coord, tB, `rgba(148, 163, 184, ${alpha})`, 0.9);
          drawWorldSegment(tA, coord, tB, coord, `rgba(148, 163, 184, ${alpha})`, 0.9);
        }
      }

      // 2) Major Blender studio grid squares (1.0m cells - crisp & clearly visible)
      for (let i = -gridExtent; i <= gridExtent; i += 1) {
        const isCenterAxis = i === 0;
        for (let s = 0; s < subSegments; s += 1) {
          const tA = -gridExtent + (2 * gridExtent * s) / subSegments;
          const tB = -gridExtent + (2 * gridExtent * (s + 1)) / subSegments;
          const mid = (tA + tB) * 0.5;

          const distY = Math.hypot(i, mid);
          const fadeY = Math.max(0, 1 - distY / (gridExtent * 1.08));
          if (fadeY > 0.02) {
            if (isCenterAxis) {
              // Cool Indigo Y-axis (Zero red lines)
              const alpha = (0.52 * Math.pow(fadeY, 1.15)).toFixed(3);
              drawWorldSegment(i, tA, i, tB, `rgba(129, 140, 248, ${alpha})`, 1.45);
            } else {
              const boost = Math.abs(i) <= 3 ? 0.36 : 0.28;
              const alpha = (boost * Math.pow(fadeY, 1.25)).toFixed(3);
              drawWorldSegment(i, tA, i, tB, `rgba(148, 163, 184, ${alpha})`, 1.1);
            }
          }

          const distX = Math.hypot(mid, i);
          const fadeX = Math.max(0, 1 - distX / (gridExtent * 1.08));
          if (fadeX > 0.02) {
            if (isCenterAxis) {
              // Cool Sky-Cyan X-axis (Zero red lines)
              const alpha = (0.56 * Math.pow(fadeX, 1.15)).toFixed(3);
              drawWorldSegment(tA, i, tB, i, `rgba(56, 189, 248, ${alpha})`, 1.45);
            } else {
              const boost = Math.abs(i) <= 3 ? 0.36 : 0.28;
              const alpha = (boost * Math.pow(fadeX, 1.25)).toFixed(3);
              drawWorldSegment(tA, i, tB, i, `rgba(148, 163, 184, ${alpha})`, 1.1);
            }
          }
        }
      }

      // 3) Subtle Blender stage focus ring & intersection ticks around center
      const ringSegments = 56;
      const ringRadius = 2.0;
      for (let r = 0; r < ringSegments; r += 1) {
        const a1 = (r / ringSegments) * Math.PI * 2;
        const a2 = ((r + 1) / ringSegments) * Math.PI * 2;
        const alpha = target.isBusy ? 0.32 : 0.2;
        drawWorldSegment(
          Math.cos(a1) * ringRadius,
          Math.sin(a1) * ringRadius,
          Math.cos(a2) * ringRadius,
          Math.sin(a2) * ringRadius,
          `rgba(56, 189, 248, ${alpha})`,
          1.15,
        );
      }

      // 4) Origin anchor point dot
      const originCam = toCameraSpace(0, 0, 0);
      if (originCam.z > nearPlane) {
        const ox = centerScreenX + (originCam.x / originCam.z) * fovScale;
        const oy = centerScreenY - (originCam.y / originCam.z) * fovScale;
        ctx.fillStyle = 'rgba(125, 211, 252, 0.72)';
        ctx.beginPath();
        ctx.arc(ox, oy, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      const azDelta = Math.abs(((target.az - cur.az + 540) % 360) - 180);
      const elDelta = Math.abs(target.el - cur.el);
      const zoomDelta = Math.abs(target.zoom - cur.zoom);
      const stillAnimating =
        !prefersReducedMotion && (azDelta > 0.04 || elDelta > 0.04 || zoomDelta > 0.002 || target.isBusy);

      if (stillAnimating) {
        rafRef.current = window.requestAnimationFrame(drawFrame);
      } else {
        rafRef.current = null;
      }
    };

    drawFrame();

    const handleResize = () => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(drawFrame);
      }
    };

    window.addEventListener('resize', handleResize);
    return () => {
      disposed = true;
      window.removeEventListener('resize', handleResize);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [azimuthDeg, elevationDeg, zoomLevel, isBusy, hasModel]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
