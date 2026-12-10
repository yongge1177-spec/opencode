import { useState } from 'react';
import { motion } from 'motion/react';
import {
  Compass,
  Monitor,
  Play,
  RotateCcw,
  X,
} from 'lucide-react';

interface VirtualPcTabProps {
  onClose?: () => void;
}

export function VirtualPcTab({ onClose }: VirtualPcTabProps) {
  const [takeControl, setTakeControl] = useState(false);
  const [currentUrl] = useState('https://www.google.com');

  return (
    <div className="flex h-full flex-col bg-[#0B0F17] text-zinc-100 font-sans select-none overflow-hidden">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-4 py-3 bg-[#0B0F17] border-b border-zinc-800/80">
        <div className="flex items-center gap-3">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-800/70 text-zinc-300 hover:text-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <span className="font-display text-base font-semibold text-zinc-100 tracking-tight">
            Komputer Horus
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-full border border-zinc-700/80 bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-zinc-200">
            <Monitor className="h-3.5 w-3.5 text-emerald-400" />
            <span>Desktop</span>
          </div>
        </div>
      </div>

      {/* Main Viewport Area */}
      <div className="flex-1 flex flex-col items-center justify-between p-4 sm:p-6 bg-[#0B0F17] overflow-hidden">
        {/* Browser / Virtual Screen Window (Seamless dark theme integration) */}
        <div className="w-full max-w-[540px] flex-1 flex flex-col rounded-3xl border border-zinc-800 bg-zinc-900 shadow-2xl overflow-hidden my-auto max-h-[420px]">
          {/* Browser URL Bar */}
          <div className="flex items-center justify-between px-4 py-2.5 bg-zinc-950 border-b border-zinc-800 text-xs font-mono text-zinc-400">
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-yellow-500/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-green-500/80" />
            </div>
            <div className="rounded-full bg-zinc-900 px-3 py-1 text-[11px] text-zinc-300 border border-zinc-800">
              {currentUrl}
            </div>
            <div className="w-10" />
          </div>

          {/* Screen Content Viewport (Blended sleek dark mode viewport) */}
          <div className="relative flex-1 bg-zinc-950 text-zinc-200 flex flex-col items-center justify-center p-6 overflow-hidden">
            {takeControl ? (
              <div className="absolute inset-0 bg-zinc-950 text-emerald-400 font-mono text-xs p-4 overflow-auto">
                <p className="text-cyan-300 font-bold mb-2"># Horus Virtual Control Active (Interactive Shell)</p>
                <p>$ node server.ts</p>
                <p className="text-zinc-300">Server running on port 3000 (Vite middleware active)</p>
                <p className="mt-2">$ htop</p>
                <p className="text-zinc-300">CPU: 18.4% | RAM: 1.8GB / 8GB | Uptime: 42m</p>
                <button
                  type="button"
                  onClick={() => setTakeControl(false)}
                  className="mt-6 rounded-full bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white shadow-md"
                >
                  Lepas Kendali
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center space-y-4 text-center">
                <div className="flex items-center gap-2 text-zinc-400 text-xs">
                  <Compass className="h-4 w-4 animate-spin text-blue-400" />
                  <span>Horus sedang menjelajah web</span>
                </div>
                <div className="w-full max-w-xs h-10 rounded-xl border border-zinc-800 bg-zinc-900 flex items-center px-3 text-xs text-zinc-400 font-mono">
                  {currentUrl}
                </div>
                <motion.button
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setTakeControl(true)}
                  className="inline-flex items-center gap-2 rounded-full bg-zinc-800 hover:bg-zinc-700 px-6 py-3 text-xs font-semibold text-white shadow-xl border border-zinc-700/80 transition-colors"
                >
                  <Monitor className="h-4 w-4 text-emerald-400" />
                  <span>Ambil kendali</span>
                </motion.button>
              </div>
            )}
          </div>
        </div>

        {/* Status Info & Activity */}
        <div className="w-full max-w-[540px] flex items-center gap-3 px-2 py-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zinc-900 border border-zinc-800 text-emerald-400">
            <Compass className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-zinc-200 truncate">
              Horus sedang menggunakan browser...
            </p>
            <p className="text-[11px] text-zinc-400 truncate">
              Sedang menjelajah: {currentUrl}
            </p>
          </div>
        </div>

        {/* Scrub Bar Slider */}
        <div className="w-full max-w-[540px] px-2 py-2">
          <input
            type="range"
            min="0"
            max="100"
            defaultValue="100"
            className="w-full h-1.5 bg-zinc-800 rounded-lg appearance-none cursor-pointer accent-emerald-500"
          />
        </div>

        {/* Bottom Playback Controls */}
        <div className="w-full max-w-[540px] flex items-center justify-between px-6 py-3">
          <button
            type="button"
            aria-label="Previous"
            className="flex h-10 w-10 items-center justify-center text-zinc-400 hover:text-white transition-colors"
          >
            <RotateCcw className="h-5 w-5" />
          </button>

          <div className="flex items-center gap-2 rounded-full bg-zinc-900/80 border border-zinc-800 px-4 py-1.5">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs font-semibold text-zinc-200 tracking-wider">Live</span>
          </div>

          <button
            type="button"
            aria-label="Next"
            className="flex h-10 w-10 items-center justify-center text-zinc-400 hover:text-white transition-colors"
          >
            <Play className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
