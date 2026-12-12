import { useId } from 'react';
import type { Lab3DEngineId } from '../lib/labSessions';

interface EngineBrandLogoProps {
  engine: Lab3DEngineId;
  className?: string;
}

export function EngineBrandLogo({ engine, className = 'h-5 w-5' }: EngineBrandLogoProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  if (engine === 'threejs') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        {/* Authentic Three.js Red/Orange Triangle 3D Emblem */}
        <polygon points="12,2 22,20 2,20" fill="#000000" />
        <polygon points="12,5 19.5,18.5 4.5,18.5" fill="none" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
        <polygon points="12,8 17,17 7,17" fill="#F3722C" />
      </svg>
    );
  }

  if (engine === 'blender') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        {/* Authentic Blender 3-arm orange ring + blue iris mark */}
        <path
          d="M12.94 3.32a1.18 1.18 0 0 0-1.64.15 1.15 1.15 0 0 0 .15 1.62l2.92 2.42H4.2a1.15 1.15 0 1 0 0 2.3h5.22l-6.48 5.28a1.18 1.18 0 0 0-.16 1.66 1.2 1.2 0 0 0 1.68.16l3.94-3.22c-.05.38-.07.76-.05 1.15.17 3.35 3 6.01 6.48 6.01 3.6 0 6.52-2.88 6.52-6.44 0-1.93-.86-3.75-2.34-4.98L12.94 3.32z"
          fill="#EA7600"
        />
        <circle cx="14.8" cy="14.4" r="3.9" fill="#FFFFFF" />
        <circle cx="14.8" cy="14.4" r="2.25" fill="#265787" />
      </svg>
    );
  }

  if (engine === 'trellis') {
    return (
      <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
        {/* Authentic Microsoft 4-tile geometric mark for Microsoft TRELLIS.2 */}
        <rect x="2.5" y="2.5" width="8.9" height="8.9" rx="1" fill="#F25022" />
        <rect x="12.6" y="2.5" width="8.9" height="8.9" rx="1" fill="#7FBA00" />
        <rect x="2.5" y="12.6" width="8.9" height="8.9" rx="1" fill="#00A4EF" />
        <rect x="12.6" y="12.6" width="8.9" height="8.9" rx="1" fill="#FFB900" />
      </svg>
    );
  }

  const hyA = `${uid}-hy-a`;
  const hyB = `${uid}-hy-b`;
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      {/* Authentic Tencent Hunyuan interlocking Möbius-H loop emblem */}
      <defs>
        <linearGradient id={hyA} x1="2" y1="3" x2="22" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00C4FF" />
          <stop offset="55%" stopColor="#006EFF" />
          <stop offset="100%" stopColor="#5B53FF" />
        </linearGradient>
        <linearGradient id={hyB} x1="21" y1="4" x2="3" y2="20" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#32D7FF" />
          <stop offset="100%" stopColor="#0052D9" />
        </linearGradient>
      </defs>
      <path
        d="M5.2 4.5C3.4 4.5 2 5.9 2 7.7v8.6c0 1.8 1.4 3.2 3.2 3.2 1.1 0 2.1-.55 2.7-1.48l3.7-5.72c.2-.3.6-.3.8 0l3.7 5.72c.6.93 1.6 1.48 2.7 1.48 1.8 0 3.2-1.4 3.2-3.2V7.7c0-1.8-1.4-3.2-3.2-3.2-1.1 0-2.1.55-2.7 1.48l-3.7 5.72c-.2.3-.6.3-.8 0L7.9 5.98C7.3 5.05 6.3 4.5 5.2 4.5zm0 2.7c.25 0 .48.13.62.34L8.7 12l-2.88 4.46a.73.73 0 0 1-.62.34.72.72 0 0 1-.72-.72V7.92c0-.4.32-.72.72-.72zm13.6 0c.4 0 .72.32.72.72v8.16c0 .4-.32.72-.72.72a.73.73 0 0 1-.62-.34L15.3 12l2.88-4.46c.14-.21.37-.34.62-.34z"
        fill={`url(#${hyA})`}
      />
      <path
        d="M7.9 12.1h8.2c.65 0 1.18-.53 1.18-1.18S16.75 9.74 16.1 9.74H7.9c-.65 0-1.18.53-1.18 1.18s.53 1.18 1.18 1.18z"
        fill={`url(#${hyB})`}
        opacity="0.92"
      />
    </svg>
  );
}
