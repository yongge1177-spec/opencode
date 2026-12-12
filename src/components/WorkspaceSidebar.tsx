import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Box,
  ChevronDown,
  ChevronsLeft,
  Cpu,
  Eye,
  Layers,
  Plug,
  Search,
  SquarePen,
  Trash2,
} from 'lucide-react';
import { formatRelativeTime, type Session } from '../lib/opencode';
import { AnimatedThemeToggle } from './AnimatedThemeToggle';
import { ConversationIcon } from './ConversationIcon';
import { HorusLogo } from './HorusLogo';
import { HorusTitleImage } from './HorusTitleImage';
import { MascotEmptyState } from './MascotEmptyState';
import type { WorkspaceTab } from './WorkspacePanel';

interface WorkspaceSidebarProps {
  open: boolean;
  onClose: () => void;
  sessions: Session[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onCreateSession: () => void;
  onDeleteSession: (id: string) => void;
  onOpenWorkspaceTab: (tab: WorkspaceTab) => void;
  onOpenPlugins: () => void;
  onOpen3DLab: () => void;
  artifactCount: number;
  previewCount: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export function WorkspaceSidebar({
  open,
  onClose,
  sessions,
  activeSessionId,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
  onOpenWorkspaceTab,
  onOpenPlugins,
  onOpen3DLab,
  artifactCount,
  previewCount,
  theme,
  onToggleTheme,
}: WorkspaceSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [conversationsOpen, setConversationsOpen] = useState(true);

  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => (s.title || 'New chat').toLowerCase().includes(q));
  }, [sessions, searchQuery]);

  const [navCardsExpanded, setNavCardsExpanded] = useState(false);

  const navCards: {
    id: WorkspaceTab | 'plugins' | '3d-lab';
    label: string;
    icon: typeof Eye;
    badge?: number;
    isPlugin?: boolean;
    is3D?: boolean;
  }[] = [
    { id: '3d-lab', label: '3D Asset Lab', icon: Box, is3D: true },
    { id: 'plugins', label: 'Plugin', icon: Plug, isPlugin: true },
    { id: 'preview', label: 'Preview', icon: Eye, badge: previewCount > 0 ? previewCount : undefined },
    { id: 'artifacts', label: 'Artifacts', icon: Layers, badge: artifactCount > 0 ? artifactCount : undefined },
    { id: 'providers', label: 'Providers', icon: Cpu },
  ];

  const mainNavCards = navCards.slice(0, 2);
  const extraNavCards = navCards.slice(2);

  const mainCardVariants = {
    hidden: { opacity: 0, x: -18, scale: 0.94 },
    show: { opacity: 1, x: 0, scale: 1, transition: { type: 'spring' as const, stiffness: 420, damping: 25 } },
  };

  const extraCardVariants = {
    closed: { opacity: 0, y: -16, transition: { duration: 0.16 } },
    open: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 360, damping: 28 } },
  };

  const renderNavCard = (
    card: (typeof navCards)[number],
    variants: typeof mainCardVariants | typeof extraCardVariants,
  ) => {
    const Icon = card.icon;
    const isGoldLab = Boolean(card.is3D);
    return (
      <motion.button
        key={card.id}
        type="button"
        variants={variants}
        whileHover={{ x: 4, scale: 1.015 }}
        whileTap={{ scale: 0.97 }}
        onClick={() => {
          if (card.isPlugin) {
            onOpenPlugins();
          } else if (card.is3D) {
            onOpen3DLab();
          } else {
            onOpenWorkspaceTab(card.id as WorkspaceTab);
          }
          onClose();
        }}
        className={
          isGoldLab
            ? 'flex min-h-[48px] w-full items-center justify-between rounded-2xl border border-amber-400/75 dark:border-amber-400/45 bg-gradient-to-r from-[#FDE68A] via-[#FCD34D] to-[#FBBF24] dark:from-amber-500/25 dark:via-yellow-500/20 dark:to-amber-600/25 px-4 py-3 text-left shadow-[0_6px_18px_rgba(245,158,11,0.22)] dark:shadow-[0_6px_20px_rgba(245,158,11,0.14)] transition-all hover:brightness-[1.03] dark:hover:border-amber-300/70'
            : 'flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-[#F7F7F8] dark:bg-zinc-900/90 border border-transparent dark:border-zinc-800/70 px-4 py-3 text-left transition-colors hover:bg-zinc-200/70 dark:hover:bg-zinc-800/90 shadow-2xs'
        }
      >
        <span
          className={
            isGoldLab
              ? 'flex items-center gap-3.5 text-[15px] font-semibold text-amber-950 dark:text-amber-200'
              : 'flex items-center gap-3.5 text-[15px] font-medium text-zinc-900 dark:text-zinc-100'
          }
        >
          <Icon
            className={
              isGoldLab
                ? 'h-5 w-5 text-amber-900 dark:text-amber-300'
                : 'h-5 w-5 text-zinc-700 dark:text-zinc-300'
            }
          />
          {card.label}
        </span>
        {card.badge !== undefined && (
          <motion.span
            initial={{ scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="rounded-full bg-zinc-200/80 dark:bg-zinc-800 px-2 py-0.5 text-xs font-semibold text-zinc-700 dark:text-zinc-200 tabular-nums"
          >
            {card.badge}
          </motion.span>
        )}
      </motion.button>
    );
  };

  const drawerContent = (
    <div className="flex h-full flex-col bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100">
      {/* Top header */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <div className="flex items-center gap-2">
          <HorusLogo className="h-9 w-9 shrink-0" />
          <HorusTitleImage size="md" className="-mt-1" />
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close sidebar"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition-colors active:bg-zinc-200 dark:active:bg-zinc-700"
        >
          <ChevronsLeft className="h-5 w-5" />
        </button>
      </div>

      {/* Scrollable menu + conversations */}
      <div className="flex-1 overflow-y-auto px-4 py-2 space-y-5">
        {/* Stacked Workspace Navigation Rows (3D Asset Lab highlighted in golden yellow with 3D block SVG) */}
        <motion.div
          initial="hidden"
          animate="show"
          variants={{
            hidden: { opacity: 0 },
            show: { opacity: 1, transition: { staggerChildren: 0.04, delayChildren: 0.06 } },
          }}
          className="space-y-1.5"
        >
          {mainNavCards.map((card) => renderNavCard(card, mainCardVariants))}

          {/* Menu tambahan: turun dari atas, gelap/terang dulu lalu terbuka, sambil mendorong riwayat chat */}
          <AnimatePresence initial={false}>
            {navCardsExpanded && (
              <motion.div
                key="extra-nav"
                initial="closed"
                animate="open"
                exit="closed"
                variants={{
                  closed: {
                    height: 0,
                    transition: { duration: 0.28, ease: [0.4, 0, 0.2, 1] },
                  },
                  open: {
                    height: 'auto',
                    transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1], staggerChildren: 0.07, delayChildren: 0.08 },
                  },
                }}
                className="relative !mt-0 overflow-hidden"
              >
                <div className="space-y-1.5 pt-1.5">
                  {extraNavCards.map((card) => renderNavCard(card, extraCardVariants))}
                </div>

                {/* Tirai gradasi: putih di mode terang, hitam di mode gelap */}
                <motion.div
                  aria-hidden="true"
                  variants={{
                    closed: { opacity: 1, transition: { duration: 0.18 } },
                    open: { opacity: 0, transition: { duration: 0.55, delay: 0.14, ease: 'easeOut' } },
                  }}
                  className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/40 via-white/90 to-white dark:from-black/40 dark:via-black/90 dark:to-black"
                />
              </motion.div>
            )}
          </AnimatePresence>

          <motion.button
            type="button"
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => setNavCardsExpanded((prev) => !prev)}
            className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-100 dark:bg-zinc-900/60 px-3 py-2 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-800 transition-colors"
          >
            <span>{navCardsExpanded ? 'Sembunyikan Sebagian' : 'Lihat Semua Menu'}</span>
            <motion.span
              animate={{ rotate: navCardsExpanded ? 180 : 0 }}
              transition={{ type: 'spring', stiffness: 400, damping: 25 }}
              className="inline-flex"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </motion.span>
          </motion.button>
        </motion.div>

        {/* Conversations with Staggered Entrance */}
        <div>
          <button
            type="button"
            onClick={() => setConversationsOpen((prev) => !prev)}
            className="flex min-h-[40px] w-full items-center justify-between px-1 py-1 text-sm font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 transition-colors"
          >
            <span>Conversations</span>
            <motion.span
              animate={{ rotate: conversationsOpen ? 180 : 0 }}
              transition={{ type: 'spring', stiffness: 400, damping: 26 }}
              className="inline-flex"
            >
              <ChevronDown className="h-4 w-4" />
            </motion.span>
          </button>

          <AnimatePresence initial={false}>
            {conversationsOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <motion.div
                  initial="hidden"
                  animate="show"
                  variants={{
                    hidden: { opacity: 0 },
                    show: { opacity: 1, transition: { staggerChildren: 0.035, delayChildren: 0.04 } },
                  }}
                  className="mt-1.5 space-y-1"
                >
                  {filteredSessions.length === 0 ? (
                    <MascotEmptyState
                      variant={searchQuery ? 'search' : 'sleepy'}
                      title={searchQuery ? 'Obrolan nggak ketemu nih..' : 'Belum ada obrolan nih..'}
                      compact
                    />
                  ) : (
                    filteredSessions.map((session) => {
                      const isActive = session.id === activeSessionId;
                      return (
                        <motion.div
                          key={session.id}
                          variants={{
                            hidden: { opacity: 0, x: -14, scale: 0.96 },
                            show: { opacity: 1, x: 0, scale: 1, transition: { type: 'spring', stiffness: 400, damping: 25 } },
                          }}
                          whileHover={{ x: 3, scale: 1.01 }}
                          className={`group flex min-h-[52px] items-center justify-between gap-2 rounded-2xl px-3 py-2 transition-colors ${
                            isActive
                              ? 'bg-[#F0F0F2] dark:bg-zinc-800/90 shadow-2xs font-semibold'
                              : 'hover:bg-zinc-100/80 dark:hover:bg-zinc-900/80'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectSession(session.id);
                              onClose();
                            }}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left active:scale-[0.99] transition-transform"
                          >
                            <ConversationIcon
                              sessionId={session.id}
                              title={session.title}
                              isActive={isActive}
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[14px] font-medium text-zinc-900 dark:text-zinc-100">
                                {session.title || 'New conversation'}
                              </p>
                              <p className="text-xs text-zinc-400 dark:text-zinc-500">
                                {formatRelativeTime(session.time?.updated || session.time?.created)}
                              </p>
                            </div>
                          </button>

                          <motion.button
                            type="button"
                            whileHover={{ scale: 1.15 }}
                            whileTap={{ scale: 0.88 }}
                            aria-label="Delete conversation"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteSession(session.id);
                            }}
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/80 dark:hover:bg-zinc-700/80 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                          >
                            <Trash2 className="h-4 w-4" />
                          </motion.button>
                        </motion.div>
                      );
                    })
                  )}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Bottom sticky bar matching reference + lively theme toggle beside Search */}
      <div className="border-t border-zinc-100 dark:border-zinc-800/80 px-4 pt-3 pb-safe flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search"
            className="h-11 w-full rounded-full bg-[#F4F4F5] dark:bg-zinc-900 pl-10 pr-4 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 dark:placeholder:text-zinc-500 transition-shadow focus:outline-none focus:ring-2 focus:ring-zinc-300 dark:focus:ring-zinc-700"
          />
        </div>

        <AnimatedThemeToggle theme={theme} onToggle={onToggleTheme} />

        <motion.button
          type="button"
          whileHover={{ scale: 1.06 }}
          whileTap={{ scale: 0.9 }}
          onClick={() => {
            onCreateSession();
            onClose();
          }}
          aria-label="New conversation"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 transition-colors hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
        >
          <SquarePen className="h-4.5 w-4.5" />
        </motion.button>
      </div>
    </div>
  );

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/45 dark:bg-black/65 backdrop-blur-[3px]"
          />
          <motion.aside
            initial={{ x: '-102%', opacity: 0.7 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '-102%', opacity: 0.7 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28, mass: 0.82 }}
            className="fixed inset-y-0 left-0 z-50 w-[86vw] max-w-[330px] shadow-[0_20px_60px_rgba(0,0,0,0.18)] border-r border-zinc-200/80 dark:border-zinc-800/90"
          >
            {drawerContent}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
