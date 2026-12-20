import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  Check,
  ChevronRight,
  ClipboardList,
  Copy,
  Cpu,
  Download,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  Layers,
  Loader2,
  Maximize2,
  Megaphone,
  MessageCircle,
  Minimize2,
  RefreshCw,
  Server,
  Smartphone,
  Sparkles,
  Monitor,
  Wrench,
  X,
} from 'lucide-react';
import { FileIcon } from './FileIcon';
import { MascotEmptyState } from './MascotEmptyState';
import { ProjectDashboardTab } from './ProjectDashboardTab';
import { ProvidersTab } from './ProvidersTab';
import { VirtualPcTab } from './VirtualPcTab';
import { WhatsAppAdminTab } from './WhatsAppAdminTab';
import { WhatsAppLinkTab } from './WhatsAppLinkTab';
import { ApiStudioTab } from './ApiStudioTab';
import {
  buildPreviewDocument,
  downloadArtifactsAsZip,
  downloadTextFile,
  getFileExtBadge,
  type CodeArtifact,
} from '../lib/artifacts';
import { downloadUrlToDownloads } from '../lib/nativeDownloads';
import {
  opencode,
  type FileNode,
  type ProviderListResponse,
} from '../lib/opencode';

export type WorkspaceTab =
  | 'preview'
  | 'artifacts'
  | 'files'
  | 'providers'
  | 'virtual-pc'
  | 'whatsapp'
  | 'wa-admin'
  | 'wa-tools'
  | 'dashboard'
  | 'api-studio';

interface WorkspacePanelProps {
  activeTab: WorkspaceTab;
  onTabChange: (tab: WorkspaceTab) => void;
  onClose: () => void;
  sessionDirectory: string | null;
  sessionTitle?: string;
  artifacts: CodeArtifact[];
  selectedArtifactId: string | null;
  onSelectArtifact: (id: string) => void;
  providerData: ProviderListResponse | null;
  onProvidersUpdated: () => void;
  googleUser?: import('firebase/auth').User | null;
  onGoogleLogin?: () => void;
  onGoogleLogout?: () => void;
  workspaceRefreshKey: number;
  onQuickRevision?: (prompt: string) => void;
  isMobileFullscreen?: boolean;
}

function getPreviewDirKey(sessionDirectory: string | null): string | null {
  if (!sessionDirectory) return null;
  const normalized = sessionDirectory.replace(/\/+$/, '');
  const sessionMatch = normalized.match(/\/sessions\/([^/]+)$/);
  if (sessionMatch?.[1]) return sessionMatch[1];
  if (normalized.endsWith('/workspace')) return 'root';
  return null;
}

function toSafeSlug(title?: string): string {
  const cleaned = (title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return cleaned || 'horus-project';
}

export function WorkspacePanel({
  activeTab,
  onTabChange,
  onClose,
  sessionDirectory,
  sessionTitle,
  artifacts,
  selectedArtifactId,
  onSelectArtifact,
  providerData,
  onProvidersUpdated,
  googleUser,
  onGoogleLogin,
  onGoogleLogout,
  workspaceRefreshKey,
  onQuickRevision,
  isMobileFullscreen = false,
}: WorkspacePanelProps) {
  const [previewViewport, setPreviewViewport] = useState<'mobile' | 'desktop'>('mobile');
  const [previewSource, setPreviewSource] = useState<'artifact' | 'workspace'>('artifact');
  const [trueFullScreen, setTrueFullScreen] = useState(false);
  const [workspaceHtmlFiles, setWorkspaceHtmlFiles] = useState<string[]>([]);
  const [selectedHtmlFile, setSelectedHtmlFile] = useState<string>('');
  const [previewNonce, setPreviewNonce] = useState(0);

  const [currentDir, setCurrentDir] = useState('.');
  const [fileNodes, setFileNodes] = useState<FileNode[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [selectedFilePath, setSelectedFilePath] = useState<string | null>(null);
  const [selectedFileContent, setSelectedFileContent] = useState<string>('');
  const [loadingFileContent, setLoadingFileContent] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [zipLoading, setZipLoading] = useState(false);

  const previewDirKey = useMemo(() => getPreviewDirKey(sessionDirectory), [sessionDirectory]);
  const zipSlug = useMemo(() => toSafeSlug(sessionTitle), [sessionTitle]);

  const previewableArtifacts = useMemo(
    () => artifacts.filter((a) => a.isPreviewable),
    [artifacts],
  );

  const activeArtifact = useMemo(() => {
    if (selectedArtifactId) {
      const exact = artifacts.find((a) => a.id === selectedArtifactId);
      if (exact) return exact;
    }
    if (activeTab === 'preview') {
      return previewableArtifacts[previewableArtifacts.length - 1] || artifacts[artifacts.length - 1] || null;
    }
    return artifacts[artifacts.length - 1] || null;
  }, [artifacts, previewableArtifacts, selectedArtifactId, activeTab]);

  useEffect(() => {
    setCurrentDir('.');
    setFileNodes([]);
    setSelectedFilePath(null);
    setSelectedFileContent('');
    setWorkspaceHtmlFiles([]);
    setSelectedHtmlFile('');
    setPreviewNonce((n) => n + 1);
  }, [sessionDirectory]);

  const fetchHtmlFiles = useCallback(async () => {
    if (!sessionDirectory) {
      setWorkspaceHtmlFiles([]);
      setSelectedHtmlFile('');
      return;
    }
    try {
      const res = await fetch(`/api/workspace/html-files?dir=${encodeURIComponent(sessionDirectory)}`);
      if (!res.ok) return;
      const data = (await res.json()) as { files?: string[]; activePreview?: string | null };
      const list = data.files || [];
      setWorkspaceHtmlFiles(list);
      setSelectedHtmlFile((prev) => {
        if (data.activePreview && list.includes(data.activePreview)) {
          return data.activePreview;
        }
        if (prev && list.includes(prev)) return prev;
        if (list.length === 0) return '';
        const indexFirst = list.find((f) => f === 'index.html' || f.endsWith('/index.html'));
        return indexFirst || list[0];
      });
      if (list.length > 0) {
        setPreviewSource('workspace');
      } else if (previewableArtifacts.length > 0) {
        setPreviewSource('artifact');
      }
    } catch {
      // ignore transient errors
    }
  }, [sessionDirectory, previewableArtifacts.length]);

  const loadDirectory = useCallback(
    async (dirPath: string) => {
      if (!sessionDirectory) {
        setFileNodes([]);
        setCurrentDir('.');
        setLoadingFiles(false);
        return;
      }
      setLoadingFiles(true);
      try {
        const res = await opencode.file.list({
          query: { path: dirPath, directory: sessionDirectory },
        });
        const nodes = (res.data || []).filter((n) => n.name !== 'node_modules' && n.name !== '.git');
        nodes.sort((a, b) => {
          if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
          return a.name.localeCompare(b.name);
        });
        setFileNodes(nodes);
        setCurrentDir(dirPath);
      } catch {
        setFileNodes([]);
      } finally {
        setLoadingFiles(false);
      }
    },
    [sessionDirectory],
  );

  useEffect(() => {
    void fetchHtmlFiles();
    setPreviewNonce((n) => n + 1);
  }, [fetchHtmlFiles, workspaceRefreshKey]);

  useEffect(() => {
    if (activeTab === 'files') {
      void loadDirectory(currentDir);
    }
  }, [activeTab, currentDir, loadDirectory, workspaceRefreshKey]);

  // Sembunyikan juga bar browser/HP bila didukung; kalau tidak, overlay tetap menutupi seluruh halaman
  const openFullScreen = () => {
    setTrueFullScreen(true);
    void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const closeFullScreen = () => {
    setTrueFullScreen(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };

  useEffect(() => {
    if (!trueFullScreen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeFullScreen();
      }
    };
    // Tombol kembali Android keluar dari mode layar penuh browser: tutup juga overlay-nya
    const handleFullscreenChange = () => {
      if (!document.fullscreenElement) setTrueFullScreen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [trueFullScreen]);

  useEffect(() => {
    if (workspaceHtmlFiles.length > 0) {
      setPreviewSource('workspace');
    } else if (activeArtifact?.isPreviewable) {
      setPreviewSource('artifact');
    }
  }, [activeArtifact, workspaceHtmlFiles.length]);

  const handleOpenWorkspaceFile = async (node: FileNode) => {
    if (node.type === 'directory') {
      await loadDirectory(node.path);
      return;
    }
    if (!sessionDirectory) return;
    setSelectedFilePath(node.path);
    setLoadingFileContent(true);
    try {
      const isRichOrBinaryDoc = /\.(pdf|docx?|odt|rtf|xlsx?|xlsm|xlsb|ods|pptx?|odp|epub|zip|apk|jar|aab|ipa|tar|gz|tgz|db|sqlite3?|mp3|wav|m4a|ogg|flac|aac|mp4|mov|webm|mkv|avi|png|jpe?g|gif|webp|bmp|ico|tiff?|avif|heic|exe|bin|wasm|so)$/i.test(
        node.name,
      );
      if (isRichOrBinaryDoc) {
        const res = await fetch('/api/workspace/analyze-file', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ directory: sessionDirectory, filePath: node.path }),
        });
        if (res.ok) {
          const data = (await res.json()) as { report?: string };
          setSelectedFileContent(data.report || '// No readable content extracted');
          return;
        }
      }
      const res = await opencode.file.read({
        query: { path: node.path, directory: sessionDirectory },
      });
      setSelectedFileContent(res.data?.content || '');
    } catch {
      setSelectedFileContent('// Unable to read file');
    } finally {
      setLoadingFileContent(false);
    }
  };

  const handleDownloadWorkspaceZip = async () => {
    if (!sessionDirectory) return;
    setZipLoading(true);
    try {
      await downloadUrlToDownloads(
        `/api/workspace/download-zip?dir=${encodeURIComponent(sessionDirectory)}&name=${encodeURIComponent(zipSlug)}`,
        `${zipSlug}.zip`,
      );
    } finally {
      setTimeout(() => setZipLoading(false), 600);
    }
  };

  const handleDownloadArtifactsZip = async () => {
    if (artifacts.length === 0) return;
    setZipLoading(true);
    try {
      await downloadArtifactsAsZip(artifacts, `${zipSlug}-artifacts.zip`);
    } finally {
      setZipLoading(false);
    }
  };

  const handleCopy = (id: string, content: string) => {
    void navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const previewHtmlDoc = useMemo(() => {
    if (previewSource === 'artifact' && activeArtifact?.isPreviewable) {
      return buildPreviewDocument(activeArtifact, artifacts);
    }
    return '';
  }, [previewSource, activeArtifact, artifacts]);

  const tabs: { id: WorkspaceTab; label: string; icon: typeof Eye; count?: number }[] = [
    { id: 'preview', label: 'Preview', icon: Eye },
    { id: 'artifacts', label: 'Artifacts', icon: Layers, count: artifacts.length },
    { id: 'files', label: 'Files', icon: FolderOpen },
    { id: 'whatsapp', label: 'Tautan WA', icon: MessageCircle },
    { id: 'wa-admin', label: 'WA Admin', icon: Megaphone },
    { id: 'wa-tools', label: 'Tools', icon: Wrench },
    { id: 'dashboard', label: 'Dashboard', icon: ClipboardList },
    { id: 'providers', label: 'Providers', icon: Cpu },
    { id: 'virtual-pc', label: 'Virtual PC', icon: Monitor },
    { id: 'api-studio', label: 'Server Studio', icon: Server },
  ];

  const parentDir = currentDir.includes('/') ? currentDir.split('/').slice(0, -1).join('/') || '.' : '.';

  const visibleTabs = isMobileFullscreen
    ? tabs.filter((t) => t.id !== 'preview')
    : tabs;

  const hasRenderablePreview =
    (previewSource === 'artifact' && Boolean(previewHtmlDoc)) ||
    (previewSource === 'workspace' && Boolean(selectedHtmlFile) && Boolean(previewDirKey));

  return (
    <div className="flex h-full w-full min-w-0 max-w-full flex-col overflow-x-hidden bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100">
      {/* Header + Tabs (hidden on mobile fullscreen preview to maximize viewport) */}
      {!(isMobileFullscreen && activeTab === 'preview') && (
        <div className="flex min-w-0 items-center justify-between gap-2 border-b border-zinc-200/70 dark:border-zinc-800 px-3.5 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto no-scrollbar">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <motion.button
                  key={tab.id}
                  type="button"
                  whileHover={{ scale: active ? 1 : 1.03 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => onTabChange(tab.id)}
                  className={`relative inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'text-white dark:text-zinc-900'
                      : 'bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="ws-tab-pill"
                      transition={{ type: 'spring', stiffness: 520, damping: 30, mass: 0.7 }}
                      className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-white shadow-sm"
                    />
                  )}
                  <Icon className="relative z-10 h-3.5 w-3.5" />
                  <span className="relative z-10">{tab.label}</span>
                  {tab.count !== undefined && tab.count > 0 && (
                    <span
                      className={`relative z-10 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                        active
                          ? 'bg-white/20 dark:bg-zinc-900/15'
                          : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </motion.button>
              );
            })}
          </div>

          {!isMobileFullscreen && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.9 }}
              onClick={onClose}
              aria-label="Close workspace panel"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 active:bg-zinc-200"
            >
              <X className="h-4.5 w-4.5" />
            </motion.button>
          )}
        </div>
      )}

      {/* Tab Body */}
      <div className="min-w-0 flex-1 overflow-hidden flex flex-col">
        <AnimatePresence mode="wait" initial={false}>
        {activeTab === 'preview' && (
          <motion.div
            key="ws-tab-preview"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex h-full flex-col"
          >
            <div className="flex h-full flex-col">
              {/* Slim Preview Controls */}
              <div className="flex items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-800/80 px-3 py-1.5 bg-white dark:bg-[#0B0F17]">
                <div className="flex min-w-0 items-center gap-1.5">
                  {workspaceHtmlFiles.length > 0 && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setPreviewSource('workspace')}
                      className={`relative min-h-[34px] shrink-0 rounded-full px-3 text-xs font-medium transition-colors ${
                        previewSource === 'workspace'
                          ? 'text-white dark:text-zinc-900'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {previewSource === 'workspace' && (
                        <motion.span
                          layoutId="ws-preview-source"
                          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                          className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-white"
                        />
                      )}
                      <span className="relative z-10">Project</span>
                    </motion.button>
                  )}
                  {previewableArtifacts.length > 0 && (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => setPreviewSource('artifact')}
                      className={`relative min-h-[34px] shrink-0 rounded-full px-3 text-xs font-medium transition-colors ${
                        previewSource === 'artifact'
                          ? 'text-white dark:text-zinc-900'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {previewSource === 'artifact' && (
                        <motion.span
                          layoutId="ws-preview-source"
                          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                          className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-white"
                        />
                      )}
                      <span className="relative z-10">Snippet</span>
                    </motion.button>
                  )}
                  {previewSource === 'workspace' && workspaceHtmlFiles.length > 1 && (
                    <select
                      value={selectedHtmlFile}
                      onChange={(e) => setSelectedHtmlFile(e.target.value)}
                      className="h-8 max-w-[135px] rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-xs truncate"
                    >
                      {workspaceHtmlFiles.map((f) => (
                        <option key={f} value={f}>
                          {f === '__horus_runtime_preview__.html'
                            ? 'Live App'
                            : f === '__horus_app_preview__.html'
                              ? 'React App'
                              : f}
                        </option>
                      ))}
                    </select>
                  )}
                  {previewableArtifacts.length === 0 && workspaceHtmlFiles.length === 0 && (
                    <span className="px-1 font-display text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                      Preview
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={() => setPreviewViewport('mobile')}
                    aria-label="Mobile viewport"
                    className={`flex h-8 w-8 items-center justify-center rounded-full ${
                      previewViewport === 'mobile'
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={openFullScreen}
                    aria-label="Full screen preview"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-emerald-500 hover:text-white transition-colors"
                    title="Full screen"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92, rotate: -90 }}
                    onClick={() => {
                      setPreviewNonce((n) => n + 1);
                      void fetchHtmlFiles();
                    }}
                    aria-label="Refresh preview"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </motion.button>
                </div>
              </div>

              {/* Preview Frame — Edge-to-Edge Full Screen on Mobile */}
              <div
                className={`flex-1 overflow-auto flex justify-center ${
                  isMobileFullscreen && previewViewport === 'mobile'
                    ? 'bg-white dark:bg-[#0B0F17] p-0'
                    : 'bg-[#F4F4F5] dark:bg-zinc-950 p-3'
                }`}
              >
                {previewSource === 'artifact' && previewHtmlDoc ? (
                  <iframe
                    key={`art-${activeArtifact?.id}-${previewNonce}`}
                    title={activeArtifact?.filename || 'Preview'}
                    srcDoc={previewHtmlDoc}
                    sandbox="allow-scripts allow-forms allow-modals"
                    className={
                      isMobileFullscreen && previewViewport === 'mobile'
                        ? 'h-full w-full border-0 bg-white'
                        : `h-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white shadow-sm transition-all ${
                            previewViewport === 'mobile' ? 'w-full max-w-[390px]' : 'w-full'
                          }`
                    }
                  />
                ) : previewSource === 'workspace' && selectedHtmlFile && previewDirKey ? (
                  <iframe
                    key={`ws-${previewDirKey}-${selectedHtmlFile}-${previewNonce}`}
                    title={selectedHtmlFile}
                    src={
                      selectedHtmlFile === '__horus_runtime_preview__.html'
                        ? `/api/workspace/app-proxy/${encodeURIComponent(previewDirKey)}/?v=${previewNonce}`
                        : `/api/workspace/preview-dir/${encodeURIComponent(previewDirKey)}/${selectedHtmlFile}?v=${previewNonce}`
                    }
                    sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
                    className={
                      isMobileFullscreen && previewViewport === 'mobile'
                        ? 'h-full w-full border-0 bg-white'
                        : `h-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white shadow-sm transition-all ${
                            previewViewport === 'mobile' ? 'w-full max-w-[390px]' : 'w-full'
                          }`
                    }
                  />
                ) : (
                  <MascotEmptyState
                    variant="preview"
                    title="Belum ada preview nih.."
                    subtitle="Minta Horus buatin web atau game, nanti hasilnya tampil di sini."
                  />
                )}
              </div>
            </div>

            {createPortal(
              <AnimatePresence>
                {trueFullScreen && (
                  <motion.div
                    key="preview-fullscreen"
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                    className="fixed inset-0 z-[100] h-[100dvh] w-screen overflow-hidden bg-white"
                  >
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      onClick={closeFullScreen}
                      className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-10 flex h-9 w-9 items-center justify-center rounded-full bg-zinc-900/70 text-white backdrop-blur-md shadow-md hover:bg-zinc-900/90 transition-colors"
                      aria-label="Exit full screen"
                    >
                      <Minimize2 className="h-4 w-4" />
                    </motion.button>
                    {previewSource === 'artifact' && previewHtmlDoc ? (
                      <iframe
                        title={activeArtifact?.filename || 'Fullscreen Preview'}
                        srcDoc={previewHtmlDoc}
                        sandbox="allow-scripts allow-forms allow-modals"
                        className="h-full w-full border-0 bg-white block"
                      />
                    ) : previewSource === 'workspace' && selectedHtmlFile && previewDirKey ? (
                      <iframe
                        title={selectedHtmlFile}
                        src={
                          selectedHtmlFile === '__horus_runtime_preview__.html'
                            ? `/api/workspace/app-proxy/${encodeURIComponent(previewDirKey)}/?v=${previewNonce}`
                            : `/api/workspace/preview-dir/${encodeURIComponent(previewDirKey)}/${selectedHtmlFile}?v=${previewNonce}`
                        }
                        sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
                        className="h-full w-full border-0 bg-white block"
                      />
                    ) : null}
                  </motion.div>
                )}
              </AnimatePresence>,
              document.body,
            )}
          </motion.div>
        )}

        {activeTab === 'artifacts' && (
          <motion.div
            key="ws-tab-artifacts"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex h-full flex-col"
          >
            <div className="flex items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-800/80 px-3.5 py-2.5">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                {artifacts.length} file terpisah
              </span>
              {artifacts.length > 0 && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  disabled={zipLoading}
                  onClick={() => {
                    if (sessionDirectory && workspaceHtmlFiles.length > 0) {
                      void handleDownloadWorkspaceZip();
                    } else {
                      void handleDownloadArtifactsZip();
                    }
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
                >
                  {zipLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
                  Download ZIP
                </motion.button>
              )}
            </div>

            {artifacts.length === 0 ? (
              <MascotEmptyState
                variant="preview"
                title="Belum ada kode nih.."
                subtitle="File HTML, CSS, dan JS bakal muncul rapi di sini."
                className="flex-1"
              />
            ) : (
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {artifacts.map((art, idx) => {
                    const selected = activeArtifact?.id === art.id;
                    const badge = getFileExtBadge(art.filename);
                    return (
                      <motion.button
                        key={art.id}
                        type="button"
                        initial={{ opacity: 0, scale: 0.94 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.14, delay: Math.min(idx * 0.02, 0.12) }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => onSelectArtifact(art.id)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                          selected
                            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                            : 'bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        <FileIcon filename={art.filename} className="h-4 w-4 shrink-0" />
                        <span>{art.title || art.filename}</span>
                      </motion.button>
                    );
                  })}
                </div>

                <AnimatePresence mode="wait">
                  {activeArtifact && (
                    <motion.div
                      key={activeArtifact.id}
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.16 }}
                      className="overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100"
                    >
                      <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3.5 py-2.5">
                        <span className="truncate font-mono text-xs text-zinc-300">
                          {activeArtifact.title || activeArtifact.filename}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {(activeArtifact.isPreviewable || workspaceHtmlFiles.length > 0) && (
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.93 }}
                              onClick={() => {
                                setPreviewSource(workspaceHtmlFiles.length > 0 ? 'workspace' : 'artifact');
                                onTabChange('preview');
                              }}
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-white px-2.5 text-[11px] font-semibold text-zinc-900"
                            >
                              <Eye className="h-3 w-3" />
                              Preview
                            </motion.button>
                          )}
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.93 }}
                            onClick={() => handleCopy(activeArtifact.id, activeArtifact.code)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-zinc-800 px-2.5 text-[11px] text-zinc-200"
                          >
                            {copiedId === activeArtifact.id ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            Copy
                          </motion.button>
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.93 }}
                            onClick={() => downloadTextFile(activeArtifact.filename, activeArtifact.code)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-zinc-800 px-2.5 text-[11px] text-zinc-200"
                          >
                            <Download className="h-3 w-3" />
                          </motion.button>
                        </div>
                      </div>
                      <pre className="max-h-[48dvh] overflow-auto p-3.5 font-mono text-xs leading-relaxed">
                        <code>{activeArtifact.code}</code>
                      </pre>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        )}

        {activeTab === 'files' && (
          <motion.div
            key="ws-tab-files"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex h-full flex-col"
          >
            <div className="flex items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-800/80 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-mono text-zinc-600 dark:text-zinc-400">
                {currentDir !== '.' && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={() => void loadDirectory(parentDir)}
                    className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1 text-zinc-800 dark:text-zinc-200"
                  >
                    ..
                  </motion.button>
                )}
                <span className="truncate">{currentDir === '.' ? 'workspace/' : currentDir}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92, rotate: -90 }}
                  onClick={() => void loadDirectory(currentDir)}
                  aria-label="Refresh files"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300"
                >
                  <RefreshCw className="h-4 w-4" />
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  disabled={zipLoading || !sessionDirectory || fileNodes.length === 0}
                  onClick={() => void handleDownloadWorkspaceZip()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                >
                  <Archive className="h-3.5 w-3.5" />
                  ZIP
                </motion.button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {loadingFiles ? (
                <div className="flex items-center justify-center py-10 text-zinc-400">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : !sessionDirectory || fileNodes.length === 0 ? (
                <MascotEmptyState
                  variant="files"
                  title="Belum ada file nih.."
                  subtitle="Ayo mulai buat proyek dulu biar file dan ZIP-nya muncul di sini."
                />
              ) : (
                <div className="space-y-1.5">
                  {fileNodes.map((node, idx) => {
                    const badge = node.type === 'file' ? getFileExtBadge(node.name) : null;
                    const selected = selectedFilePath === node.path;
                    return (
                      <motion.button
                        key={node.path}
                        type="button"
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.14, delay: Math.min(idx * 0.02, 0.14) }}
                        whileHover={{ x: 2 }}
                        whileTap={{ scale: 0.985 }}
                        onClick={() => void handleOpenWorkspaceFile(node)}
                        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                          selected
                            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                            : 'bg-[#F7F7F8] dark:bg-zinc-900/70 text-zinc-800 dark:text-zinc-200'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2.5">
                          {node.type === 'directory' ? (
                            <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                          ) : (
                            <FileIcon filename={node.name} className="h-4 w-4 shrink-0" />
                          )}
                          <span className="truncate font-mono text-xs">{node.name}</span>
                        </span>
                        {node.type === 'directory' && (
                          <ChevronRight className="h-4 w-4 shrink-0 opacity-50" />
                        )}
                      </motion.button>
                    );
                  })}
                </div>
              )}

              <AnimatePresence mode="wait">
                {selectedFilePath && (
                  <motion.div
                    key={selectedFilePath}
                    initial={{ opacity: 0, y: 6, scale: 0.99 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.99 }}
                    transition={{ duration: 0.16 }}
                    className="overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100"
                  >
                    <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2 text-xs font-mono">
                      <span className="truncate text-zinc-300">{selectedFilePath}</span>
                      <div className="flex items-center gap-1.5">
                        {onQuickRevision && (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.93 }}
                            onClick={() =>
                              onQuickRevision(
                                `Tolong analisis isi file "${selectedFilePath}" secara lengkap menggunakan analyze_file, lalu jelaskan isi, struktur, dan temuan pentingnya.`,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-full bg-indigo-500 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            <Sparkles className="h-3 w-3" />
                            Analisis
                          </motion.button>
                        )}
                        {/\.(html?|svg)$/i.test(selectedFilePath) && (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.93 }}
                            onClick={() => {
                              setSelectedHtmlFile(selectedFilePath);
                              setPreviewSource('workspace');
                              onTabChange('preview');
                            }}
                            className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-900"
                          >
                            Preview
                          </motion.button>
                        )}
                        {/\.(png|jpe?g|gif|webp|mp4|webm|mov|mp3|wav|m4a)$/i.test(selectedFilePath) && previewDirKey ? (
                          <a
                            href={`/api/workspace/preview-dir/${encodeURIComponent(previewDirKey)}/${selectedFilePath}`}
                            download={selectedFilePath.split('/').pop() || 'media'}
                            className="rounded-full bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200"
                          >
                            Unduh
                          </a>
                        ) : (
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.93 }}
                            onClick={() => downloadTextFile(selectedFilePath.split('/').pop() || 'file.txt', selectedFileContent)}
                            className="rounded-full bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200"
                          >
                            Save
                          </motion.button>
                        )}
                      </div>
                    </div>
                    {/\.(png|jpe?g|gif|webp|svg)$/i.test(selectedFilePath) && previewDirKey ? (
                      <div className="flex items-center justify-center bg-zinc-900 p-4">
                        <img
                          src={`/api/workspace/preview-dir/${encodeURIComponent(previewDirKey)}/${selectedFilePath}`}
                          alt={selectedFilePath}
                          className="max-h-[36dvh] rounded-xl object-contain"
                        />
                      </div>
                    ) : /\.(mp4|webm|mov)$/i.test(selectedFilePath) && previewDirKey ? (
                      <div className="flex items-center justify-center bg-zinc-900 p-4">
                        <video
                          controls
                          playsInline
                          src={`/api/workspace/preview-dir/${encodeURIComponent(previewDirKey)}/${selectedFilePath}`}
                          className="max-h-[36dvh] w-full rounded-xl bg-black"
                        />
                      </div>
                    ) : /\.(mp3|wav|m4a)$/i.test(selectedFilePath) && previewDirKey ? (
                      <div className="flex items-center justify-center bg-zinc-900 p-4">
                        <audio
                          controls
                          src={`/api/workspace/preview-dir/${encodeURIComponent(previewDirKey)}/${selectedFilePath}`}
                          className="w-full"
                        />
                      </div>
                    ) : loadingFileContent ? (
                      <div className="p-4 text-xs text-zinc-400">Loading...</div>
                    ) : (
                      <pre className="max-h-[36dvh] overflow-auto p-3 font-mono text-xs leading-relaxed">
                        <code>{selectedFileContent}</code>
                      </pre>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}

        {activeTab === 'providers' && (
          <motion.div
            key="ws-tab-providers"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex-1 overflow-y-auto"
          >
            <ProvidersTab
              providerData={providerData}
              onProvidersUpdated={onProvidersUpdated}
              googleUser={googleUser}
              onGoogleLogin={onGoogleLogin}
              onGoogleLogout={onGoogleLogout}
            />
          </motion.div>
        )}

        {activeTab === 'virtual-pc' && (
          <motion.div
            key="ws-tab-virtual-pc"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex-1 overflow-hidden"
          >
            <VirtualPcTab />
          </motion.div>
        )}

        {activeTab === 'whatsapp' && (
          <motion.div
            key="ws-tab-whatsapp"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex-1 overflow-y-auto flex flex-col"
          >
            <WhatsAppLinkTab
              onOpenDashboard={() => onTabChange('dashboard')}
              onOpenAdmin={() => onTabChange('wa-admin')}
            />
          </motion.div>
        )}

        {activeTab === 'wa-admin' && (
          <motion.div
            key="ws-tab-wa-admin"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex-1 overflow-y-auto flex flex-col"
          >
            <WhatsAppAdminTab mode="admin" onOpenWhatsAppLink={() => onTabChange('whatsapp')} />
          </motion.div>
        )}

        {activeTab === 'wa-tools' && (
          <motion.div
            key="ws-tab-wa-tools"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex-1 overflow-y-auto flex flex-col"
          >
            <WhatsAppAdminTab mode="tools" onOpenWhatsAppLink={() => onTabChange('whatsapp')} />
          </motion.div>
        )}

        {activeTab === 'dashboard' && (
          <motion.div
            key="ws-tab-dashboard"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex-1 overflow-y-auto flex flex-col"
          >
            <ProjectDashboardTab
              googleUser={googleUser}
              onOpenWhatsApp={() => onTabChange('whatsapp')}
            />
          </motion.div>
        )}

        {activeTab === 'api-studio' && (
          <motion.div
            key="ws-tab-api-studio"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="flex-1 overflow-y-auto flex flex-col"
          >
            <ApiStudioTab
              previewDirKey={previewDirKey}
              sessionDirectory={sessionDirectory}
            />
          </motion.div>
        )}
        </AnimatePresence>
      </div>
    </div>
  );
}
