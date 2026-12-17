import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { LogOut, CheckCircle2, Sparkles, User as UserIcon } from 'lucide-react';
import type { User } from 'firebase/auth';

interface GoogleAccountButtonProps {
  user: User | null;
  onLogin: () => void;
  onLogout: () => void;
  loading?: boolean;
}

export function GoogleAccountButton({
  user,
  onLogin,
  onLogout,
  loading = false,
}: GoogleAccountButtonProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!user) {
    return (
      <motion.button
        type="button"
        whileTap={{ scale: 0.95 }}
        disabled={loading}
        onClick={onLogin}
        aria-label="Login dengan akun Google"
        className="flex h-10 items-center gap-2 rounded-full border border-zinc-200/80 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 px-3.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 shadow-xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
      >
        {loading ? (
          <div className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-400 border-t-transparent" />
        ) : (
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.8-2.4 3.65v3.03h3.88c2.27-2.09 3.665-5.17 3.665-9.12z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.03c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.13C3.26 21.36 7.33 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.13z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.13c.95-2.83 3.6-4.96 6.72-4.96z"
            />
          </svg>
        )}
        <span className="hidden sm:inline">Akun Google</span>
        <span className="sm:hidden">Google</span>
      </motion.button>
    );
  }

  const displayName = user.displayName || user.email?.split('@')[0] || 'User';
  const photoUrl = user.photoURL;

  return (
    <div className="relative" ref={containerRef}>
      <motion.button
        type="button"
        whileTap={{ scale: 0.95 }}
        onClick={() => setMenuOpen(!menuOpen)}
        aria-label="Menu akun Google"
        className="flex h-10 items-center gap-2 rounded-full border border-zinc-200/90 dark:border-zinc-800 bg-white/90 dark:bg-zinc-900/90 pl-1.5 pr-3 text-xs font-medium text-zinc-800 dark:text-zinc-100 shadow-xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-colors"
      >
        {photoUrl ? (
          <img
            src={photoUrl}
            alt={displayName}
            className="h-7 w-7 rounded-full object-cover ring-1.5 ring-blue-500/40"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div className="flex h-7 w-7 items-center justify-center rounded-full bg-linear-to-tr from-blue-600 to-indigo-600 text-white font-bold text-xs">
            {displayName.charAt(0).toUpperCase()}
          </div>
        )}
        <span className="max-w-[85px] truncate font-semibold">{displayName}</span>
        <div className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
      </motion.button>

      <AnimatePresence>
        {menuOpen && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.95 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 mt-2 w-64 rounded-2xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 shadow-xl backdrop-blur-xl z-50 text-zinc-900 dark:text-zinc-100"
          >
            <div className="flex items-center gap-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={displayName}
                  className="h-10 w-10 rounded-full object-cover ring-2 ring-blue-500/30"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-linear-to-tr from-blue-600 to-indigo-600 text-white font-bold text-sm">
                  {displayName.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-sm">{displayName}</div>
                <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">{user.email}</div>
              </div>
            </div>

            <div className="my-2.5 space-y-1.5 text-[11px]">
              <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Terhubung ke Firebase Auth</span>
              </div>
              <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 font-medium">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Antigravity Agent Siap</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onLogout();
              }}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60 py-2 text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Keluar dari Akun</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
