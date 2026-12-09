import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ChevronDown,
  ChevronsLeft,
  Cpu,
  Eye,
  FolderOpen,
  Layers,
  MessageSquare,
  Moon,
  Plug,
  Search,
  Smartphone,
  SquarePen,
  Sun,
  Trash2,
} from 'lucide-react';
import { formatRelativeTime, type Session } from '../lib/opencode';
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
  onOpenMobileLink: () => void;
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
  onOpenMobileLink,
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

  const navCards: {
    id: WorkspaceTab | 'plugins';
    label: string;
    icon: typeof Eye;
    badge?: number;
    isPlugin?: boolean;
  }[] = [
    { id: 'preview', label: 'Preview', icon: Eye, badge: previewCount > 0 ? previewCount : undefined },
    { id: 'artifacts', label: 'Artifacts', icon: Layers, badge: artifactCount > 0 ? artifactCount : undefined },
    { id: 'plugins', label: 'Plugin', icon: Plug, isPlugin: true },
    { id: 'providers', label: 'Providers', icon: Cpu },
  ];

  const drawerContent = (
    <div className="flex h-full flex-col bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100">
      {/* Top header */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-800 text-base font-semibold text-white ring-2 ring-zinc-200 dark:ring-zinc-700">
            H
          </div>
          <span className="font-display text-lg font-semibold tracking-tight text-zinc-900 dark:text-white">
            Horus
          </span>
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
        {/* Stacked navigation cards matching reference */}
        <div className="space-y-1.5">
          {navCards.map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  if (card.isPlugin) {
                    onOpenPlugins();
                  } else {
                    onOpenWorkspaceTab(card.id as WorkspaceTab);
                  }
                  onClose();
                }}
                className="flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-[#F7F7F8] dark:bg-zinc-900/80 px-4 py-3 text-left transition-colors active:bg-zinc-200/70 dark:active:bg-zinc-800"
              >
                <span className="flex items-center gap-3.5 text-[15px] font-medium text-zinc-900 dark:text-zinc-100">
                  <Icon className="h-5 w-5 text-zinc-700 dark:text-zinc-300" />
                  {card.label}
                </span>
                {card.badge !== undefined && (
                  <span className="rounded-full bg-zinc-200/80 dark:bg-zinc-800 px-2 py-0.5 text-xs font-semibold text-zinc-700 dark:text-zinc-300 tabular-nums">
                    {card.badge}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => {
              onOpenMobileLink();
              onClose();
            }}
            className="flex min-h-[48px] w-full items-center justify-between rounded-2xl bg-[#F7F7F8] dark:bg-zinc-900/80 px-4 py-3 text-left transition-colors active:bg-zinc-200/70 dark:active:bg-zinc-800"
          >
            <span className="flex items-center gap-3.5 text-[15px] font-medium text-zinc-900 dark:text-zinc-100">
              <Smartphone className="h-5 w-5 text-zinc-700 dark:text-zinc-300" />
              Tautan ke HP
            </span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              APK
            </span>
          </button>
        </div>

        {/* Conversations */}
        <div>
          <button
            type="button"
            onClick={() => setConversationsOpen((prev) => !prev)}
            className="flex min-h-[40px] w-full items-center justify-between px-1 py-1 text-sm font-medium text-zinc-500 dark:text-zinc-400"
          >
            <span>Conversations</span>
            <ChevronDown
              className={`h-4 w-4 transition-transform ${conversationsOpen ? 'rotate-180' : ''}`}
            />
          </button>

          {conversationsOpen && (
            <div className="mt-1.5 space-y-1">
              {filteredSessions.length === 0 ? (
                <p className="px-2 py-3 text-sm text-zinc-400 dark:text-zinc-500">
                  {searchQuery ? 'No matching chats' : 'No conversations yet'}
                </p>
              ) : (
                filteredSessions.map((session) => {
                  const isActive = session.id === activeSessionId;
                  return (
                    <div
                      key={session.id}
                      className={`group flex min-h-[52px] items-center justify-between gap-2 rounded-2xl px-3 py-2 transition-colors ${
                        isActive
                          ? 'bg-[#F0F0F2] dark:bg-zinc-800/90'
                          : 'hover:bg-zinc-100/70 dark:hover:bg-zinc-900/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSession(session.id);
                          onClose();
                        }}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <MessageSquare className="h-4 w-4 shrink-0 text-zinc-400" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[14px] font-medium text-zinc-900 dark:text-zinc-100">
                            {session.title || 'New conversation'}
                          </p>
                          <p className="text-xs text-zinc-400 dark:text-zinc-500">
                            {formatRelativeTime(session.time?.updated || session.time?.created)}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        aria-label="Delete conversation"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteSession(session.id);
                        }}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 hover:text-red-500 transition-colors"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom sticky bar matching reference */}
      <div className="border-t border-zinc-100 dark:border-zinc-800/80 px-4 pt-3 pb-safe flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search"
            className="h-11 w-full rounded-full bg-[#F4F4F5] dark:bg-zinc-900 pl-10 pr-4 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-zinc-300 dark:focus:ring-zinc-700"
          />
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Toggle theme"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 transition-colors active:bg-zinc-200 dark:active:bg-zinc-800"
        >
          {theme === 'dark' ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
        </button>

        <button
          type="button"
          onClick={() => {
            onCreateSession();
            onClose();
          }}
          aria-label="New conversation"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 transition-colors active:bg-zinc-200 dark:active:bg-zinc-800"
        >
          <SquarePen className="h-4.5 w-4.5" />
        </button>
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
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]"
          />
          <motion.aside
            initial={{ x: '-100%' }}
            animate={{ x: 0 }}
            exit={{ x: '-100%' }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="fixed inset-y-0 left-0 z-50 w-[86vw] max-w-[330px] shadow-2xl border-r border-zinc-200/70 dark:border-zinc-800"
          >
            {drawerContent}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
