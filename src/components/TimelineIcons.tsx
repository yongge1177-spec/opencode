import type { TimelineNodeKind } from '../lib/thinkingTimeline';

interface IconProps {
  className?: string;
}

/** Terminal prompt `>_` SVG for bash/shell commands */
export function TerminalPromptSvg({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4.5 7.5 10 12l-5.5 4.5" />
      <path d="M12.5 17.5h7" />
    </svg>
  );
}

/** Open book SVG for reading files */
export function OpenBookSvg({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 6.5c-1.8-1.3-4.3-1.8-7.5-1.4A1 1 0 0 0 3.6 6v11.2a1 1 0 0 0 1.1 1c3-.4 5.4.1 7.3 1.3" />
      <path d="M12 6.5c1.8-1.3 4.3-1.8 7.5-1.4a1 1 0 0 1 .9.9v11.2a1 1 0 0 1-1.1 1c-3-.4-5.4.1-7.3 1.3" />
      <path d="M12 6.5v13" />
      <path d="M6.5 9.5h2.7" />
      <path d="M6.5 12.8h2.7" />
      <path d="M14.8 9.5h2.7" />
      <path d="M14.8 12.8h2.7" />
    </svg>
  );
}

/** Diagonal pencil SVG for editing files */
export function PencilEditSvg({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M16.8 3.8a2.1 2.1 0 0 1 3 3L8.2 18.4l-4.2 1.1 1.1-4.2L16.8 3.8Z" />
      <path d="m14.2 6.4 3.4 3.4" />
    </svg>
  );
}

/** Document with folded corner SVG for creating new files */
export function FileCreateSvg({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M14.5 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-4.5-4.5Z" />
      <path d="M14.5 3.5V8H19" />
    </svg>
  );
}

/** Overlapping stacked cards SVG for saving / adding multiple files */
export function StackedFilesSvg({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="4" y="6.5" width="10.5" height="13" rx="2" />
      <path d="M9.5 6.5V5a2 2 0 0 1 2-2h6.5a2 2 0 0 1 2 2v10.5a2 2 0 0 1-2 2h-3.5" />
    </svg>
  );
}

/** Checklist SVG for completed tasks / subagents */
export function TaskChecklistSvg({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="m4.5 7.5 2 2 4-4" />
      <path d="M13 8h6.5" />
      <circle cx="7" cy="15.5" r="2.2" />
      <path d="M13 15.5h6.5" />
    </svg>
  );
}

/** Globe SVG for web research / image lookup */
export function WebGlobeSvg({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.8 12h16.4" />
      <path d="M12 3.5a13 13 0 0 1 3.2 8.5A13 13 0 0 1 12 20.5a13 13 0 0 1-3.2-8.5A13 13 0 0 1 12 3.5Z" />
    </svg>
  );
}

/** Isometric 3D cube SVG for 3D modeling actions */
export function Cube3dSvg({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 3.5 19.5 7.8v8.4L12 20.5l-7.5-4.3V7.8L12 3.5Z" />
      <path d="M12 12 19.5 7.8" />
      <path d="M12 12v8.5" />
      <path d="M12 12 4.5 7.8" />
    </svg>
  );
}

/** Agent node SVG for active subagent delegation */
export function AgentNodeSvg({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect x="4.5" y="6.5" width="15" height="12" rx="3.5" />
      <path d="M12 3.5v3" />
      <circle cx="9.2" cy="12.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="14.8" cy="12.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

interface TimelineNodeGlyphProps {
  kind: TimelineNodeKind;
  running: boolean;
  tone?: 'auto' | 'dark';
}

/**
 * Renders the crisp SVG icon or subtle dot on the connected timeline rail.
 */
export function TimelineNodeGlyph({ kind, running, tone = 'auto' }: TimelineNodeGlyphProps) {
  const activeColor =
    tone === 'dark' ? 'text-sky-400' : 'text-sky-600 dark:text-sky-400';
  const idleIconColor =
    tone === 'dark' ? 'text-zinc-300' : 'text-zinc-600 dark:text-zinc-300';
  const iconColor = running ? activeColor : idleIconColor;

  if (kind === 'command') {
    return (
      <span className={`relative flex h-5 w-5 items-center justify-center ${iconColor}`}>
        <TerminalPromptSvg className="h-[17px] w-[17px]" />
      </span>
    );
  }
  if (kind === 'read') {
    return (
      <span className={`relative flex h-5 w-5 items-center justify-center ${iconColor}`}>
        <OpenBookSvg className="h-[17px] w-[17px]" />
      </span>
    );
  }
  if (kind === 'edit') {
    return (
      <span className={`relative flex h-5 w-5 items-center justify-center ${iconColor}`}>
        <PencilEditSvg className="h-[16px] w-[16px]" />
      </span>
    );
  }
  if (kind === 'create') {
    return (
      <span className={`relative flex h-5 w-5 items-center justify-center ${iconColor}`}>
        <FileCreateSvg className="h-[16px] w-[16px]" />
      </span>
    );
  }
  if (kind === 'batch') {
    return (
      <span className={`relative flex h-5 w-5 items-center justify-center ${iconColor}`}>
        <StackedFilesSvg className="h-[16px] w-[16px]" />
      </span>
    );
  }
  if (kind === 'taskDone') {
    return (
      <span className={`relative flex h-5 w-5 items-center justify-center ${iconColor}`}>
        <TaskChecklistSvg className="h-[17px] w-[17px]" />
      </span>
    );
  }
  if (kind === 'web') {
    return (
      <span className={`relative flex h-5 w-5 items-center justify-center ${iconColor}`}>
        <WebGlobeSvg className="h-[16px] w-[16px]" />
      </span>
    );
  }
  if (kind === '3d') {
    return (
      <span className={`relative flex h-5 w-5 items-center justify-center ${iconColor}`}>
        <Cube3dSvg className="h-[16px] w-[16px]" />
      </span>
    );
  }
  if (kind === 'agent') {
    return (
      <span className={`relative flex h-5 w-5 items-center justify-center ${iconColor}`}>
        <AgentNodeSvg className="h-[16px] w-[16px]" />
      </span>
    );
  }

  // 'thought' or 'other': crisp minimal dot (pulses softly when streaming)
  if (running) {
    return (
      <span className="relative flex h-5 w-5 items-center justify-center">
        <span className="absolute h-3 w-3 rounded-full bg-sky-400/50 animate-horus-pulse-ring" />
        <span className="relative h-2 w-2 rounded-full bg-sky-500 dark:bg-sky-400" />
      </span>
    );
  }

  return (
    <span className="flex h-5 w-5 items-center justify-center">
      <span
        className={`h-2 w-2 rounded-full ${
          tone === 'dark' ? 'bg-zinc-500' : 'bg-zinc-400 dark:bg-zinc-500'
        }`}
      />
    </span>
  );
}
