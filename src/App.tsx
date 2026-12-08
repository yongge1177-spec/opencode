import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Archive,
  ArrowUp,
  Check,
  ChevronDown,
  Cpu,
  Eye,
  FolderOpen,
  Gamepad2,
  Hammer,
  Layers,
  LayoutDashboard,
  Lightbulb,
  Music,
  Palette,
  Plus,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Square,
  SquarePen,
  X,
  Zap,
} from 'lucide-react';
import { BrandLogo, getBrandMeta } from './components/BrandLogo';
import { MessageItem } from './components/MessageItem';
import { ModelPickerSheet } from './components/ModelPickerSheet';
import { ThoughtsSheet } from './components/ThoughtsSheet';
import { WorkspacePanel, type WorkspaceTab } from './components/WorkspacePanel';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import {
  downloadArtifactsAsZip,
  extractArtifactsFromMessages,
  type CodeArtifact,
} from './lib/artifacts';
import {
  extractModelOptions,
  opencode,
  type ChatMessageEntry,
  type Event,
  type ModelOption,
  type Part,
  type ProviderListResponse,
  type Session,
} from './lib/opencode';

type HorusMode = 'build' | 'fast' | 'plan';

interface IdeaPreset {
  id: string;
  label: string;
  prompt: string;
  icon: typeof Gamepad2;
  accent: string;
}

const ALL_IDEA_PRESETS: IdeaPreset[] = [
  {
    id: 'runner',
    label: 'Endless runner',
    prompt: 'Build a smooth mobile-friendly Endless Runner HTML5 canvas game in index.html with touch jump controls, score tracker, and crisp minimalist visuals.',
    icon: Gamepad2,
    accent: 'text-emerald-600',
  },
  {
    id: 'portfolio',
    label: 'Portfolio web',
    prompt: 'Build a clean, responsive personal portfolio website in index.html with project showcase cards, smooth animations, and contact section.',
    icon: Palette,
    accent: 'text-sky-600',
  },
  {
    id: 'dashboard',
    label: 'Analytics UI',
    prompt: 'Build an interactive analytics dashboard web app in index.html with clean KPI cards, filterable table, and interactive SVG charts.',
    icon: LayoutDashboard,
    accent: 'text-violet-600',
  },
  {
    id: 'store',
    label: 'Boutique shop',
    prompt: 'Build a modern mobile-first boutique storefront in index.html with product categories, slide-over cart drawer, and checkout summary.',
    icon: ShoppingBag,
    accent: 'text-amber-600',
  },
  {
    id: 'music',
    label: 'Beat maker',
    prompt: 'Build a playable Web Audio step sequencer & beat maker web app in index.html with touch pads, tempo slider, and visual pulse.',
    icon: Music,
    accent: 'text-rose-600',
  },
];

const MODE_SYSTEM_PROMPTS: Record<HorusMode, string> = {
  build:
    'You are Horus, a senior mobile-first web builder. Write clean, self-contained HTML/CSS/JS project files inside the current workspace (prefer creating index.html for web apps so Preview works immediately). Keep your chat explanation concise and structured—summarize what you built and which files were created without dumping giant raw code walls into chat.',
  fast:
    'You are Horus, a fast and helpful AI engineering assistant. Give clear, concise, practical answers. If writing code for a web preview, make it clean and self-contained.',
  plan:
    'You are Horus in Planning mode. Before writing code, outline a concise step-by-step architecture, file list, and UX plan, then ask if the user wants to proceed or refine anything.',
};

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return localStorage.getItem('horus-theme') === 'dark' ? 'dark' : 'light';
  });

  const [mode, setMode] = useState<HorusMode>('build');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showWorkspacePanel, setShowWorkspacePanel] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('preview');
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);
  const [previewReadyBanner, setPreviewReadyBanner] = useState(false);
  const [thoughtsMessageId, setThoughtsMessageId] = useState<string | null>(null);

  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [ideaOffset, setIdeaOffset] = useState(0);

  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionDirMap, setSessionDirMap] = useState<Record<string, string>>({});
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageEntry[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [providerData, setProviderData] = useState<ProviderListResponse | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [inputText, setInputText] = useState('');
  const [workspaceRefreshKey, setWorkspaceRefreshKey] = useState(0);
  const [workspaceHtmlCount, setWorkspaceHtmlCount] = useState(0);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || null,
    [sessions, activeSessionId],
  );

  const activeSessionDirectory = useMemo(() => {
    if (!activeSessionId) return null;
    return sessionDirMap[activeSessionId] || activeSession?.directory || null;
  }, [activeSessionId, sessionDirMap, activeSession]);

  const activeSessionRef = useRef<string | null>(null);
  activeSessionRef.current = activeSessionId;
  const activeDirectoryRef = useRef<string | null>(null);
  activeDirectoryRef.current = activeSessionDirectory;
  const modeRef = useRef<HorusMode>(mode);
  modeRef.current = mode;

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('horus-theme', theme);
  }, [theme]);

  const modelOptions = useMemo<ModelOption[]>(
    () => extractModelOptions(providerData),
    [providerData],
  );

  const selectedModelOption = useMemo(
    () =>
      modelOptions.find((m) => `${m.providerID}/${m.modelID}` === selectedModel) ||
      modelOptions[0] ||
      null,
    [modelOptions, selectedModel],
  );

  useEffect(() => {
    if (modelOptions.length === 0) return;
    if (selectedModel && modelOptions.some((m) => `${m.providerID}/${m.modelID}` === selectedModel)) {
      return;
    }
    const defaultOpencode =
      modelOptions.find((m) => m.providerID === 'opencode' && m.isFree) ||
      modelOptions.find((m) => m.isFree) ||
      modelOptions[0];
    if (defaultOpencode) {
      setSelectedModel(`${defaultOpencode.providerID}/${defaultOpencode.modelID}`);
    }
  }, [modelOptions, selectedModel]);

  const artifacts = useMemo(() => extractArtifactsFromMessages(messages), [messages]);
  const previewableCount = useMemo(
    () => artifacts.filter((a) => a.isPreviewable).length + workspaceHtmlCount,
    [artifacts, workspaceHtmlCount],
  );

  const refreshWorkspaceMeta = useCallback(async (dirOverride?: string | null) => {
    const targetDir = dirOverride !== undefined ? dirOverride : activeDirectoryRef.current;
    if (!targetDir) {
      setWorkspaceHtmlCount(0);
      setWorkspaceRefreshKey((k) => k + 1);
      return 0;
    }

    let htmlCount = 0;
    try {
      const res = await fetch(`/api/workspace/html-files?dir=${encodeURIComponent(targetDir)}`);
      if (res.ok) {
        const data = (await res.json()) as { files?: string[] };
        htmlCount = data.files?.length || 0;
        setWorkspaceHtmlCount(htmlCount);
      }
    } catch {
      // ignore
    }
    setWorkspaceRefreshKey((k) => k + 1);
    return htmlCount;
  }, []);

  const loadProviders = useCallback(async () => {
    try {
      const res = await opencode.provider.list();
      if (res.data) {
        setProviderData(res.data);
      }
    } catch {
      // retry on next interaction
    }
  }, []);

  const loadSessions = useCallback(async () => {
    try {
      const res = await opencode.session.list();
      const list = (res.data || []).slice().sort((a, b) => {
        const ta = b.time?.updated || b.time?.created || 0;
        const tb = a.time?.updated || a.time?.created || 0;
        return ta - tb;
      });
      setSessions(list);
    } catch {
      // ignore
    }
  }, []);

  const loadSessionMessages = useCallback(async (sessionId: string, dirOverride?: string | null) => {
    try {
      const targetDir = dirOverride !== undefined ? dirOverride : activeDirectoryRef.current;
      const res = await opencode.session.messages({
        path: { id: sessionId },
        query: targetDir ? { directory: targetDir } : undefined,
      });
      if (res.data && activeSessionRef.current === sessionId) {
        setMessages(res.data);
        return res.data;
      }
    } catch {
      // ignore
    }
    return [];
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        if (!active) return;
        try {
          const [provRes, sessRes] = await Promise.all([
            opencode.provider.list(),
            opencode.session.list(),
          ]);
          if (provRes.data) setProviderData(provRes.data);
          if (sessRes.data) {
            const sorted = sessRes.data.slice().sort((a, b) => {
              const ta = b.time?.updated || b.time?.created || 0;
              const tb = a.time?.updated || a.time?.created || 0;
              return ta - tb;
            });
            setSessions(sorted);
          }
          void refreshWorkspaceMeta();
          return;
        } catch {
          await new Promise((r) => setTimeout(r, 900));
        }
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [refreshWorkspaceMeta]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    const subscribeLoop = async () => {
      while (!cancelled) {
        try {
          const sub = await opencode.event.subscribe({
            signal: controller.signal,
          });
          for await (const rawEvent of sub.stream) {
            if (cancelled) break;
            const ev = rawEvent as Event;

            if (ev.type === 'session.created' || ev.type === 'session.updated') {
              const updated = ev.properties.info;
              setSessions((prev) => {
                const rest = prev.filter((s) => s.id !== updated.id);
                return [updated, ...rest].sort(
                  (a, b) => (b.time?.updated || b.time?.created || 0) - (a.time?.updated || a.time?.created || 0),
                );
              });
            } else if (ev.type === 'session.deleted') {
              const deletedId = ev.properties.info.id;
              setSessions((prev) => prev.filter((s) => s.id !== deletedId));
              if (activeSessionRef.current === deletedId) {
                setActiveSessionId(null);
                activeDirectoryRef.current = null;
                setMessages([]);
                setSelectedArtifactId(null);
                setWorkspaceHtmlCount(0);
              }
            } else if (ev.type === 'session.status') {
              if (ev.properties.sessionID === activeSessionRef.current) {
                setIsBusy(ev.properties.status.type !== 'idle');
              }
            } else if (ev.type === 'session.idle') {
              if (ev.properties.sessionID === activeSessionRef.current) {
                setIsBusy(false);
                const latestMessages = await loadSessionMessages(
                  ev.properties.sessionID,
                  activeDirectoryRef.current,
                );
                const htmlCount = await refreshWorkspaceMeta(activeDirectoryRef.current);
                const latestArtifacts = extractArtifactsFromMessages(latestMessages);
                const hasPreview = htmlCount > 0 || latestArtifacts.some((a) => a.isPreviewable);

                if (hasPreview && modeRef.current === 'build') {
                  if (typeof window !== 'undefined' && window.innerWidth >= 768) {
                    setWorkspaceTab('preview');
                    setShowWorkspacePanel(true);
                  } else {
                    setPreviewReadyBanner(true);
                  }
                }
              }
            } else if (ev.type === 'session.error') {
              if (!ev.properties.sessionID || ev.properties.sessionID === activeSessionRef.current) {
                setIsBusy(false);
                const errObj = ev.properties.error as { data?: { message?: string }; name?: string } | undefined;
                const msg = errObj?.data?.message || errObj?.name || 'Horus mengalami kendala saat memproses.';
                setErrorBanner(msg);
              }
            } else if (ev.type === 'message.updated') {
              const info = ev.properties.info;
              if (info.sessionID === activeSessionRef.current) {
                setMessages((prev) => {
                  const idx = prev.findIndex((m) => m.info.id === info.id);
                  if (idx === -1) {
                    return [...prev, { info, parts: [] }];
                  }
                  const next = prev.slice();
                  next[idx] = { ...next[idx], info };
                  return next;
                });
              }
            } else if (ev.type === 'message.part.updated') {
              const part: Part = ev.properties.part;
              if (part.sessionID === activeSessionRef.current) {
                setMessages((prev) => {
                  const msgIdx = prev.findIndex((m) => m.info.id === part.messageID);
                  if (msgIdx === -1) return prev;
                  const next = prev.slice();
                  const target = next[msgIdx];
                  const partIdx = target.parts.findIndex((p) => p.id === part.id);
                  const nextParts = target.parts.slice();
                  if (partIdx === -1) {
                    nextParts.push(part);
                  } else {
                    nextParts[partIdx] = part;
                  }
                  next[msgIdx] = { ...target, parts: nextParts };
                  return next;
                });
              }
            } else if (ev.type === 'file.edited' || ev.type === 'file.watcher.updated') {
              void refreshWorkspaceMeta();
            }
          }
        } catch {
          if (cancelled) break;
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    };

    void subscribeLoop();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [loadSessionMessages, refreshWorkspaceMeta]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isBusy]);

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = 'auto';
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 144)}px`;
  }, [inputText]);

  const handleSelectSession = async (id: string) => {
    const targetSession = sessions.find((s) => s.id === id);
    const targetDir = sessionDirMap[id] || targetSession?.directory || null;
    setErrorBanner(null);
    setPreviewReadyBanner(false);
    setThoughtsMessageId(null);
    setSelectedArtifactId(null);
    setWorkspaceHtmlCount(0);
    setActiveSessionId(id);
    activeSessionRef.current = id;
    activeDirectoryRef.current = targetDir;
    setIsBusy(false);
    await Promise.all([
      loadSessionMessages(id, targetDir),
      refreshWorkspaceMeta(targetDir),
    ]);
  };

  const handleNewChat = () => {
    setErrorBanner(null);
    setPreviewReadyBanner(false);
    setThoughtsMessageId(null);
    setSelectedArtifactId(null);
    setWorkspaceHtmlCount(0);
    setActiveSessionId(null);
    activeSessionRef.current = null;
    activeDirectoryRef.current = null;
    setMessages([]);
    setIsBusy(false);
    setPlusMenuOpen(false);
    setModeMenuOpen(false);
    setWorkspaceRefreshKey((k) => k + 1);
  };

  const handleDeleteSession = async (id: string) => {
    const targetSession = sessions.find((s) => s.id === id);
    const targetDir = sessionDirMap[id] || targetSession?.directory || null;
    try {
      await opencode.session.delete({
        path: { id },
        query: targetDir ? { directory: targetDir } : undefined,
      });
      if (targetDir) {
        void fetch(`/api/workspace/session-dir?dir=${encodeURIComponent(targetDir)}`, {
          method: 'DELETE',
        });
      }
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setSessionDirMap((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (activeSessionId === id) {
        handleNewChat();
      }
    } catch {
      // ignore
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const promptText = (overrideText ?? inputText).trim();
    if (!promptText || isBusy) return;

    setErrorBanner(null);
    setPreviewReadyBanner(false);
    setPlusMenuOpen(false);
    setModeMenuOpen(false);
    if (!overrideText) setInputText('');
    setIsBusy(true);

    try {
      let targetSessionId = activeSessionId;
      let targetDirectory = activeSessionDirectory;

      if (!targetSessionId) {
        const dirRes = await fetch('/api/workspace/session-dir', { method: 'POST' });
        if (!dirRes.ok) {
          throw new Error('Tidak dapat menyiapkan folder khusus untuk chat baru.');
        }
        const dirData = (await dirRes.json()) as { directory?: string };
        if (!dirData.directory) {
          throw new Error('Folder workspace chat gagal dibuat.');
        }
        targetDirectory = dirData.directory;

        const created = await opencode.session.create({
          query: { directory: targetDirectory },
          body: { title: promptText.slice(0, 48) },
        });
        if (!created.data?.id) {
          throw new Error('Tidak dapat memulai sesi Horus baru.');
        }
        targetSessionId = created.data.id;
        setSessionDirMap((prev) => ({ ...prev, [targetSessionId!]: targetDirectory! }));
        setActiveSessionId(targetSessionId);
        activeSessionRef.current = targetSessionId;
        activeDirectoryRef.current = targetDirectory;
        void loadSessions();
      }

      const [providerID, ...modelRest] = (selectedModel || '').split('/');
      const modelID = modelRest.join('/');
      const modelParam = providerID && modelID ? { providerID, modelID } : undefined;

      await opencode.session.promptAsync({
        path: { id: targetSessionId },
        query: targetDirectory ? { directory: targetDirectory } : undefined,
        body: {
          model: modelParam,
          system: MODE_SYSTEM_PROMPTS[mode],
          parts: [{ type: 'text', text: promptText }],
        },
      });
    } catch (err) {
      setIsBusy(false);
      setErrorBanner(err instanceof Error ? err.message : 'Gagal mengirim pesan ke Horus.');
    }
  };

  const handleStop = async () => {
    if (!activeSessionId) return;
    try {
      await opencode.session.abort({
        path: { id: activeSessionId },
        query: activeSessionDirectory ? { directory: activeSessionDirectory } : undefined,
      });
    } catch {
      // ignore
    } finally {
      setIsBusy(false);
    }
  };

  const handleOpenArtifact = (artifact: CodeArtifact, targetMode: 'preview' | 'code') => {
    setSelectedArtifactId(artifact.id);
    setPreviewReadyBanner(false);
    setWorkspaceTab(targetMode === 'preview' && artifact.isPreviewable ? 'preview' : 'artifacts');
    setShowWorkspacePanel(true);
  };

  const handleDownloadZipQuick = async () => {
    setPlusMenuOpen(false);
    const baseName = (activeSession?.title || 'horus-project')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'horus-project';

    if (activeSessionDirectory && workspaceHtmlCount > 0) {
      const anchor = document.createElement('a');
      anchor.href = `/api/workspace/download-zip?dir=${encodeURIComponent(activeSessionDirectory)}&name=${encodeURIComponent(baseName)}`;
      anchor.download = `${baseName}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return;
    }

    if (artifacts.length > 0) {
      await downloadArtifactsAsZip(artifacts, `${baseName}-artifacts.zip`);
      return;
    }

    if (activeSessionDirectory) {
      const anchor = document.createElement('a');
      anchor.href = `/api/workspace/download-zip?dir=${encodeURIComponent(activeSessionDirectory)}&name=${encodeURIComponent(baseName)}`;
      anchor.download = `${baseName}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      return;
    }

    setWorkspaceTab('files');
    setShowWorkspacePanel(true);
  };

  const rotatedIdeas = useMemo(() => {
    const out: IdeaPreset[] = [];
    for (let i = 0; i < ALL_IDEA_PRESETS.length; i += 1) {
      out.push(ALL_IDEA_PRESETS[(i + ideaOffset) % ALL_IDEA_PRESETS.length]);
    }
    return out;
  }, [ideaOffset]);

  const modeConfig: Record<HorusMode, { label: string; desc: string; icon: typeof Hammer }> = {
    build: { label: 'Build', desc: 'Build apps & websites cleanly', icon: Hammer },
    fast: { label: 'Fast', desc: 'Quick coding & answers', icon: Zap },
    plan: { label: 'Plan', desc: 'Step-by-step architecture', icon: Lightbulb },
  };
  const ActiveModeIcon = modeConfig[mode].icon;

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100">
      <WorkspaceSidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onCreateSession={handleNewChat}
        onDeleteSession={handleDeleteSession}
        onOpenWorkspaceTab={(tab) => {
          setWorkspaceTab(tab);
          setShowWorkspacePanel(true);
        }}
        artifactCount={artifacts.length}
        previewCount={previewableCount}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      {/* Main Chat Column */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Top Minimalist Mobile Header */}
        <header className="z-20 flex items-center justify-between px-4 pt-3 pb-2 bg-white/90 dark:bg-[#0B0F17]/90 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 transition-transform active:scale-95"
            >
              <span className="flex flex-col gap-1.5" aria-hidden="true">
                <span className="h-[2px] w-4 rounded-full bg-current" />
                <span className="h-[2px] w-4 rounded-full bg-current" />
              </span>
            </button>

            <span className="font-display text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Horus
            </span>
          </div>

          <div className="flex items-center gap-2">
            {(artifacts.length > 0 || workspaceHtmlCount > 0) && (
              <button
                type="button"
                onClick={() => {
                  setPreviewReadyBanner(false);
                  setWorkspaceTab('preview');
                  setShowWorkspacePanel(true);
                }}
                className="inline-flex h-11 items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100 transition-transform active:scale-95"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                <span>Preview</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleNewChat}
              aria-label="New conversation"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 transition-transform active:scale-95"
            >
              <SquarePen className="h-4.5 w-4.5" />
            </button>
          </div>
        </header>

        {/* Compact Error Banner + 1-Tap Auto-Fix */}
        <AnimatePresence>
          {errorBanner && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mx-4 mt-1 flex items-center justify-between gap-2 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2 text-xs text-red-700 dark:text-red-300"
            >
              <span className="truncate">{errorBanner}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const lastErr = errorBanner;
                    setErrorBanner(null);
                    void handleSendMessage(`Tolong perbaiki kendala ini dan lanjutkan proses build dengan rapi: ${lastErr}`);
                  }}
                  className="rounded-full bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white"
                >
                  Perbaiki
                </button>
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  className="rounded-full px-2 py-1 text-red-600 dark:text-red-300"
                >
                  Tutup
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scrollable Chat Stream or Empty State */}
        <main className="flex-1 overflow-y-auto px-4">
          {messages.length === 0 ? (
            <div className="mx-auto flex h-full max-w-2xl flex-col justify-between pb-3">
              {/* Centered Brand / Build App Hero (Clean Typography, zero custom SVG clutter) */}
              <div className="flex flex-1 flex-col items-center justify-center py-6">
                {mode === 'build' ? (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.25 }}
                    className="flex flex-col items-center gap-2.5"
                  >
                    <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 font-display text-lg font-bold text-zinc-900 dark:text-zinc-100">
                      H
                    </div>
                    <h1 className="font-display text-lg font-medium text-zinc-900 dark:text-zinc-100">
                      Build App
                    </h1>
                  </motion.div>
                ) : (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.25 }}
                    className="flex flex-col items-center"
                  >
                    <span className="font-display text-4xl font-bold tracking-tight text-zinc-200 dark:text-zinc-800 select-none">
                      Horus
                    </span>
                  </motion.div>
                )}
              </div>

              {/* Quick Actions / Carousel directly above composer */}
              {mode === 'build' ? (
                <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-2">
                  <button
                    type="button"
                    onClick={() => setIdeaOffset((o) => (o + 1) % ALL_IDEA_PRESETS.length)}
                    aria-label="Shuffle app ideas"
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-dashed border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 transition-transform active:rotate-90"
                  >
                    <RefreshCw className="h-4.5 w-4.5" />
                  </button>

                  {rotatedIdeas.map((idea) => {
                    const Icon = idea.icon;
                    return (
                      <button
                        key={idea.id}
                        type="button"
                        onClick={() => void handleSendMessage(idea.prompt)}
                        className="inline-flex h-12 shrink-0 items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-900 dark:text-zinc-100 transition-transform active:scale-95"
                      >
                        <Icon className={`h-4.5 w-4.5 ${idea.accent}`} />
                        <span>{idea.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-col items-start gap-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => setMode('build')}
                    className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-700 dark:text-zinc-200 transition-transform active:scale-95"
                  >
                    <Hammer className="h-4.5 w-4.5 text-zinc-500" />
                    Build App
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceTab('preview');
                      setShowWorkspacePanel(true);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-700 dark:text-zinc-200 transition-transform active:scale-95"
                  >
                    <Sparkles className="h-4.5 w-4.5 text-zinc-500" />
                    Preview & Artifacts
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceTab('files');
                      setShowWorkspacePanel(true);
                    }}
                    className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-700 dark:text-zinc-200 transition-transform active:scale-95"
                  >
                    <FolderOpen className="h-4.5 w-4.5 text-zinc-500" />
                    Files & ZIP
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-2xl space-y-5 pt-3 pb-6">
              {messages.map((entry, idx) => {
                const isLast = idx === messages.length - 1;
                return (
                  <MessageItem
                    key={entry.info.id}
                    entry={entry}
                    artifacts={artifacts}
                    onOpenArtifact={handleOpenArtifact}
                    onOpenThoughts={(id) => setThoughtsMessageId(id)}
                    isStreaming={isBusy && isLast && entry.info.role === 'assistant'}
                  />
                );
              })}

              {isBusy && messages[messages.length - 1]?.info.role === 'user' && (
                <div className="inline-flex min-h-[36px] items-center gap-2.5 py-1 text-[14.5px] text-zinc-500 dark:text-zinc-400">
                  <span
                    className="inline-block h-4 w-4 shrink-0 rounded-full border-2 border-dotted border-zinc-700 dark:border-zinc-200 animate-spin"
                    aria-hidden="true"
                  />
                  <span>Thinking...</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          )}
        </main>

        {/* Backdrop for Composer Popovers */}
        {(plusMenuOpen || modeMenuOpen) && (
          <div
            onClick={() => {
              setPlusMenuOpen(false);
              setModeMenuOpen(false);
            }}
            className="fixed inset-0 z-20"
          />
        )}

        {/* Bottom Floating Composer Area */}
        <div className="relative z-30 mx-auto w-full max-w-2xl px-3.5 pt-1 pb-safe">
          {/* Mobile Floating Auto-Preview Ready Pill */}
          <AnimatePresence>
            {previewReadyBanner && !showWorkspacePanel && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                className="mb-2 flex justify-center"
              >
                <div className="inline-flex items-center gap-1 rounded-full bg-zinc-900 dark:bg-white p-1 pl-3.5 shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewReadyBanner(false);
                      setWorkspaceTab('preview');
                      setShowWorkspacePanel(true);
                    }}
                    className="flex items-center gap-2 py-1.5 text-xs font-semibold text-white dark:text-zinc-900"
                  >
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    <span>Hasil siap · Buka Preview</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Tutup notifikasi preview"
                    onClick={() => setPreviewReadyBanner(false)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:text-white dark:hover:text-zinc-900"
                  >
                    ×
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* + Tools Popover */}
          <AnimatePresence>
            {plusMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                className="absolute bottom-full left-3.5 mb-2.5 w-64 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2 shadow-xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setWorkspaceTab('preview');
                    setShowWorkspacePanel(true);
                  }}
                  className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Eye className="h-4.5 w-4.5 text-zinc-600 dark:text-zinc-300" />
                  Preview App
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setWorkspaceTab('artifacts');
                    setShowWorkspacePanel(true);
                  }}
                  className="flex min-h-[46px] w-full items-center justify-between rounded-2xl px-3.5 text-[15px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <span className="flex items-center gap-3">
                    <Layers className="h-4.5 w-4.5 text-zinc-600 dark:text-zinc-300" />
                    Artifacts
                  </span>
                  {artifacts.length > 0 && (
                    <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-xs tabular-nums">
                      {artifacts.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setWorkspaceTab('files');
                    setShowWorkspacePanel(true);
                  }}
                  className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <FolderOpen className="h-4.5 w-4.5 text-zinc-600 dark:text-zinc-300" />
                  Files
                </button>

                <div className="my-1.5 border-t border-zinc-100 dark:border-zinc-800" />

                <button
                  type="button"
                  onClick={() => void handleDownloadZipQuick()}
                  className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Archive className="h-4.5 w-4.5 text-zinc-600 dark:text-zinc-300" />
                  Download ZIP
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setWorkspaceTab('providers');
                    setShowWorkspacePanel(true);
                  }}
                  className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Cpu className="h-4.5 w-4.5 text-zinc-600 dark:text-zinc-300" />
                  Providers & Models
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Mode & Model Selector Popover */}
          <AnimatePresence>
            {modeMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                className="absolute bottom-full left-3.5 right-3.5 sm:right-auto sm:w-80 mb-2.5 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2.5 shadow-xl space-y-1"
              >
                {(['build', 'fast', 'plan'] as HorusMode[]).map((m) => {
                  const cfg = modeConfig[m];
                  const Icon = cfg.icon;
                  const active = mode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setMode(m);
                        setModeMenuOpen(false);
                      }}
                      className={`flex min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2 text-left transition-colors ${
                        active
                          ? 'bg-[#F4F4F5] dark:bg-zinc-800'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon className="h-5 w-5 text-zinc-700 dark:text-zinc-200" />
                        <div>
                          <p className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                            {cfg.label}
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">{cfg.desc}</p>
                        </div>
                      </div>
                      {active && <Check className="h-4.5 w-4.5 text-zinc-900 dark:text-white" />}
                    </button>
                  );
                })}

                <div className="my-1.5 border-t border-zinc-100 dark:border-zinc-800 pt-2 px-1">
                  <button
                    type="button"
                    onClick={() => {
                      setModeMenuOpen(false);
                      setModelPickerOpen(true);
                    }}
                    className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-2xl bg-[#F7F7F8] dark:bg-zinc-950 px-3 py-2 text-left transition-colors active:scale-[0.99]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/70 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100">
                        <BrandLogo brand={selectedModelOption?.brand || 'opencode'} className="h-4.5 w-4.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                          {selectedModelOption ? selectedModelOption.modelName : 'Pilih Model AI'}
                        </p>
                        <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                          {selectedModelOption
                            ? `${getBrandMeta(selectedModelOption.brand).label} · ${selectedModelOption.providerName}`
                            : 'Menghubungkan OpenCode...'}
                        </p>
                      </div>
                    </div>
                    <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 -rotate-90" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Floating Composer Card */}
          <div className="rounded-[28px] border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 pt-3 pb-2.5 shadow-[0_8px_30px_rgba(0,0,0,0.06)]">
            <textarea
              ref={textareaRef}
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
              placeholder={
                mode === 'build'
                  ? 'Type to Build...'
                  : mode === 'plan'
                    ? 'What should we plan?'
                    : 'Tanya apa saja'
              }
              className="max-h-36 w-full resize-none bg-transparent px-1.5 pb-2 text-[16px] leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
            />

            <div className="flex items-center justify-between gap-1.5 pt-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Open tools menu"
                  onClick={() => {
                    setModeMenuOpen(false);
                    setPlusMenuOpen((prev) => !prev);
                  }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 transition-transform active:scale-95"
                >
                  {plusMenuOpen ? <X className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setModeMenuOpen((prev) => !prev);
                  }}
                  className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-3 text-sm font-medium text-zinc-900 dark:text-zinc-100 transition-transform active:scale-95"
                >
                  <ActiveModeIcon className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
                  <span>{modeConfig[mode].label}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setModeMenuOpen(false);
                    setModelPickerOpen(true);
                  }}
                  aria-label="Pilih model AI"
                  className="inline-flex h-11 min-w-0 max-w-[132px] sm:max-w-[210px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-3 text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 transition-transform active:scale-95"
                >
                  <BrandLogo
                    brand={selectedModelOption?.brand || 'opencode'}
                    className="h-4 w-4 shrink-0"
                  />
                  <span className="truncate">
                    {selectedModelOption ? selectedModelOption.modelName : 'Model'}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                </button>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Open artifacts and files"
                  onClick={() => {
                    setWorkspaceTab(artifacts.some((a) => a.isPreviewable) || workspaceHtmlCount > 0 ? 'preview' : 'files');
                    setShowWorkspacePanel(true);
                  }}
                  className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 transition-transform active:scale-95"
                >
                  <Layers className="h-4.5 w-4.5" />
                </button>

                {isBusy ? (
                  <button
                    type="button"
                    onClick={() => void handleStop()}
                    aria-label="Stop generation"
                    className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 transition-transform active:scale-95"
                  >
                    <Square className="h-4 w-4 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!inputText.trim()}
                    onClick={() => void handleSendMessage()}
                    aria-label="Send prompt"
                    className={`flex h-11 w-11 items-center justify-center rounded-full transition-all active:scale-95 ${
                      inputText.trim()
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-sm'
                        : 'bg-[#F4F4F5] dark:bg-zinc-800 text-zinc-400 dark:text-zinc-600'
                    }`}
                  >
                    <ArrowUp className="h-5 w-5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Desktop Split Workspace Panel */}
      <AnimatePresence>
        {showWorkspacePanel && (
          <motion.section
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.2 }}
            className="hidden md:flex md:w-[46%] md:max-w-[640px] border-l border-zinc-200/80 dark:border-zinc-800 flex-col"
          >
            <WorkspacePanel
              activeTab={workspaceTab}
              onTabChange={setWorkspaceTab}
              onClose={() => setShowWorkspacePanel(false)}
              sessionDirectory={activeSessionDirectory}
              sessionTitle={activeSession?.title}
              artifacts={artifacts}
              selectedArtifactId={selectedArtifactId}
              onSelectArtifact={setSelectedArtifactId}
              providerData={providerData}
              onProvidersUpdated={loadProviders}
              workspaceRefreshKey={workspaceRefreshKey}
              onQuickRevision={(prompt) => {
                void handleSendMessage(prompt);
              }}
            />
          </motion.section>
        )}
      </AnimatePresence>

      {/* Mobile Bottom Sheet Workspace Panel */}
      <AnimatePresence>
        {showWorkspacePanel && (
          <div className="fixed inset-0 z-50 md:hidden flex flex-col justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowWorkspacePanel(false)}
              className="absolute inset-0 bg-black/35 backdrop-blur-[2px]"
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 34 }}
              className="relative z-10 h-[90dvh] w-full overflow-hidden rounded-t-3xl bg-white dark:bg-[#0B0F17] shadow-2xl"
            >
              <WorkspacePanel
                activeTab={workspaceTab}
                onTabChange={setWorkspaceTab}
                onClose={() => setShowWorkspacePanel(false)}
                sessionDirectory={activeSessionDirectory}
                sessionTitle={activeSession?.title}
                artifacts={artifacts}
                selectedArtifactId={selectedArtifactId}
                onSelectArtifact={setSelectedArtifactId}
                providerData={providerData}
                onProvidersUpdated={loadProviders}
                workspaceRefreshKey={workspaceRefreshKey}
                onQuickRevision={(prompt) => {
                  setShowWorkspacePanel(false);
                  void handleSendMessage(prompt);
                }}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <ModelPickerSheet
        open={modelPickerOpen}
        onClose={() => setModelPickerOpen(false)}
        models={modelOptions}
        selectedModel={selectedModel}
        onSelectModel={(val) => setSelectedModel(val)}
        onOpenProviders={() => {
          setWorkspaceTab('providers');
          setShowWorkspacePanel(true);
        }}
      />

      <ThoughtsSheet
        entry={messages.find((m) => m.info.id === thoughtsMessageId) || null}
        isStreaming={
          Boolean(thoughtsMessageId) &&
          isBusy &&
          messages[messages.length - 1]?.info.id === thoughtsMessageId
        }
        onClose={() => setThoughtsMessageId(null)}
      />
    </div>
  );
}

