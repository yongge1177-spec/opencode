import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  ChevronRight,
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
  Minimize2,
  Monitor,
  RefreshCw,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { ProvidersTab } from './ProvidersTab';
import {
  buildPreviewDocument,
  downloadArtifactsAsZip,
  downloadTextFile,
  getFileExtBadge,
  type CodeArtifact,
} from '../lib/artifacts';
import {
  opencode,
  type FileNode,
  type ProviderListResponse,
} from '../lib/opencode';

export type WorkspaceTab = 'preview' | 'artifacts' | 'files' | 'providers';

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
  const [showQuickRevisions, setShowQuickRevisions] = useState(false);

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
      const data = (await res.json()) as { files?: string[] };
      const list = data.files || [];
      setWorkspaceHtmlFiles(list);
      setSelectedHtmlFile((prev) => {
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
      const anchor = document.createElement('a');
      anchor.href = `/api/workspace/download-zip?dir=${encodeURIComponent(sessionDirectory)}&name=${encodeURIComponent(zipSlug)}`;
      anchor.download = `${zipSlug}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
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
    { id: 'providers', label: 'Providers', icon: Cpu },
  ];

  const parentDir = currentDir.includes('/') ? currentDir.split('/').slice(0, -1).join('/') || '.' : '.';

  const visibleTabs = isMobileFullscreen
    ? tabs.filter((t) => t.id !== 'preview')
    : tabs;

  const hasRenderablePreview =
    (previewSource === 'artifact' && Boolean(previewHtmlDoc)) ||
    (previewSource === 'workspace' && Boolean(selectedHtmlFile) && Boolean(previewDirKey));

  return (
    <div className="flex h-full flex-col bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100">
      {/* Header + Tabs (hidden on mobile fullscreen preview to maximize viewport) */}
      {!(isMobileFullscreen && activeTab === 'preview') && (
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200/70 dark:border-zinc-800 px-3.5 py-2.5">
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onTabChange(tab.id)}
                  className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                      : 'bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  {tab.count !== undefined && tab.count > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                        active
                          ? 'bg-white/20 dark:bg-zinc-900/15'
                          : 'bg-zinc-200/80 dark:bg-zinc-800'
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {!isMobileFullscreen && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close workspace panel"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 active:bg-zinc-200"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          )}
        </div>
      )}

      {/* Tab Body */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {activeTab === 'preview' && (
          <>
            <div className="flex h-full flex-col">
              {/* Slim Preview Controls */}
              <div className="flex items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-800/80 px-3 py-1.5 bg-white dark:bg-[#0B0F17]">
                <div className="flex min-w-0 items-center gap-1.5">
                  {workspaceHtmlFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPreviewSource('workspace')}
                      className={`min-h-[34px] shrink-0 rounded-full px-3 text-xs font-medium ${
                        previewSource === 'workspace'
                          ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      Project
                    </button>
                  )}
                  {previewableArtifacts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setPreviewSource('artifact')}
                      className={`min-h-[34px] shrink-0 rounded-full px-3 text-xs font-medium ${
                        previewSource === 'artifact'
                          ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      Snippet
                    </button>
                  )}
                  {previewSource === 'workspace' && workspaceHtmlFiles.length > 1 && (
                    <select
                      value={selectedHtmlFile}
                      onChange={(e) => setSelectedHtmlFile(e.target.value)}
                      className="h-8 max-w-[135px] rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-xs truncate"
                    >
                      {workspaceHtmlFiles.map((f) => (
                        <option key={f} value={f}>
                          {f === '__horus_app_preview__.html' ? 'React App' : f}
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
                  {onQuickRevision && hasRenderablePreview && (
                    <button
                      type="button"
                      onClick={() => setShowQuickRevisions((prev) => !prev)}
                      aria-label="Revisi cepat"
                      className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                        showQuickRevisions
                          ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                          : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewViewport('mobile')}
                    aria-label="Mobile viewport"
                    className={`flex h-8 w-8 items-center justify-center rounded-full ${
                      previewViewport === 'mobile'
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewViewport('desktop')}
                    aria-label="Desktop viewport"
                    className={`flex h-8 w-8 items-center justify-center rounded-full ${
                      previewViewport === 'desktop'
                        ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    <Monitor className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTrueFullScreen(true)}
                    aria-label="Full screen preview"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-emerald-500 hover:text-white transition-colors"
                    title="Full Screen / Landscape Mode"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewNonce((n) => n + 1);
                      void fetchHtmlFiles();
                    }}
                    aria-label="Refresh preview"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {onQuickRevision && showQuickRevisions && hasRenderablePreview && (
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-zinc-100 dark:border-zinc-800/80 px-3 py-2 bg-white dark:bg-[#0B0F17]">
                  {[
                    { label: 'Rapikan di HP', prompt: 'Rapikan tata letak dan ukuran tombol supaya lebih nyaman dan responsif di layar HP.' },
                    { label: 'Ubah warna', prompt: 'Segarkan palet warna tampilan web ini agar lebih modern dan kontrasnya nyaman dibaca.' },
                    { label: 'Tambah animasi', prompt: 'Tambahkan animasi transisi yang halus dan interaktif tanpa membuat tampilan berat.' },
                    { label: 'Perbaiki bug', prompt: 'Periksa dan perbaiki jika ada bug atau elemen yang kurang pas pada web yang barusan dibuat.' },
                  ].map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setShowQuickRevisions(false);
                        onQuickRevision(item.prompt);
                      }}
                      className="min-h-[34px] shrink-0 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200 active:scale-95 transition-transform"
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}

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
                    src={`/api/workspace/preview-dir/${encodeURIComponent(previewDirKey)}/${selectedHtmlFile}?v=${previewNonce}`}
                    sandbox="allow-scripts allow-same-origin allow-forms"
                    className={
                      isMobileFullscreen && previewViewport === 'mobile'
                        ? 'h-full w-full border-0 bg-white'
                        : `h-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white shadow-sm transition-all ${
                            previewViewport === 'mobile' ? 'w-full max-w-[390px]' : 'w-full'
                          }`
                    }
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-center px-6 py-12">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-500">
                      <Eye className="h-5 w-5" />
                    </div>
                    <p className="mt-3 font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      Belum ada preview
                    </p>
                    <p className="mt-1 max-w-xs text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                      Minta Horus di mode Build untuk membuat web atau game HTML, lalu hasilnya langsung tampil penuh di sini.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {trueFullScreen && (
              <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-[#0B0F17]">
                <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 bg-white/90 dark:bg-[#0B0F17]/90 backdrop-blur-md">
                  <span className="font-display font-semibold text-sm text-zinc-900 dark:text-white">
                    Full Screen Mode (Landscape / Game)
                  </span>
                  <button
                    type="button"
                    onClick={() => setTrueFullScreen(false)}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 transition-colors"
                    aria-label="Exit full screen"
                  >
                    <Minimize2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex-1 overflow-hidden bg-white">
                  {previewSource === 'artifact' && previewHtmlDoc ? (
                    <iframe
                      title={activeArtifact?.filename || 'Fullscreen Preview'}
                      srcDoc={previewHtmlDoc}
                      sandbox="allow-scripts allow-forms allow-modals"
                      className="h-full w-full border-0 bg-white"
                    />
                  ) : previewSource === 'workspace' && selectedHtmlFile && previewDirKey ? (
                    <iframe
                      title={selectedHtmlFile}
                      src={`/api/workspace/preview-dir/${encodeURIComponent(previewDirKey)}/${selectedHtmlFile}?v=${previewNonce}`}
                      sandbox="allow-scripts allow-same-origin allow-forms"
                      className="h-full w-full border-0 bg-white"
                    />
                  ) : null}
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === 'artifacts' && (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-800/80 px-3.5 py-2.5">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                {artifacts.length} file terpisah
              </span>
              {artifacts.length > 0 && (
                <button
                  type="button"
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
                </button>
              )}
            </div>

            {artifacts.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                <Layers className="h-8 w-8 text-zinc-300 dark:text-zinc-700" />
                <p className="mt-3 text-sm font-medium text-zinc-700 dark:text-zinc-300">
                  Belum ada file kode di chat ini
                </p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  File HTML, CSS, JS, TSX, dan kode lainnya tampil terpisah di sini supaya mudah dibaca atau diunduh sebagai ZIP.
                </p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {artifacts.map((art) => {
                    const selected = activeArtifact?.id === art.id;
                    const badge = getFileExtBadge(art.filename);
                    return (
                      <button
                        key={art.id}
                        type="button"
                        onClick={() => onSelectArtifact(art.id)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                          selected
                            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                            : 'bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide ${
                            selected ? 'bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-900' : badge.colorClass
                          }`}
                        >
                          {badge.label}
                        </span>
                        <span>{art.title || art.filename}</span>
                      </button>
                    );
                  })}
                </div>

                {activeArtifact && (
                  <div className="overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100">
                    <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3.5 py-2.5">
                      <span className="truncate font-mono text-xs text-zinc-300">
                        {activeArtifact.title || activeArtifact.filename}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {(activeArtifact.isPreviewable || workspaceHtmlFiles.length > 0) && (
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewSource(workspaceHtmlFiles.length > 0 ? 'workspace' : 'artifact');
                              onTabChange('preview');
                            }}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-white px-2.5 text-[11px] font-semibold text-zinc-900"
                          >
                            <Eye className="h-3 w-3" />
                            Preview
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopy(activeArtifact.id, activeArtifact.code)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-zinc-800 px-2.5 text-[11px] text-zinc-200"
                        >
                          {copiedId === activeArtifact.id ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          Copy
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadTextFile(activeArtifact.filename, activeArtifact.code)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-zinc-800 px-2.5 text-[11px] text-zinc-200"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <pre className="max-h-[48dvh] overflow-auto p-3.5 font-mono text-xs leading-relaxed">
                      <code>{activeArtifact.code}</code>
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'files' && (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-100 dark:border-zinc-800/80 px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-1.5 text-xs font-mono text-zinc-600 dark:text-zinc-400">
                {currentDir !== '.' && (
                  <button
                    type="button"
                    onClick={() => void loadDirectory(parentDir)}
                    className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-1 text-zinc-800 dark:text-zinc-200"
                  >
                    ..
                  </button>
                )}
                <span className="truncate">{currentDir === '.' ? 'workspace/' : currentDir}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void loadDirectory(currentDir)}
                  aria-label="Refresh files"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={zipLoading || !sessionDirectory || fileNodes.length === 0}
                  onClick={() => void handleDownloadWorkspaceZip()}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                >
                  <Archive className="h-3.5 w-3.5" />
                  ZIP
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {loadingFiles ? (
                <div className="flex items-center justify-center py-10 text-zinc-400">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              ) : !sessionDirectory || fileNodes.length === 0 ? (
                <div className="py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                  Belum ada file di chat ini. Minta Horus membuat web atau proyek untuk melihat file dan mengunduh ZIP khusus chat ini.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {fileNodes.map((node) => {
                    const badge = node.type === 'file' ? getFileExtBadge(node.name) : null;
                    const selected = selectedFilePath === node.path;
                    return (
                      <button
                        key={node.path}
                        type="button"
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
                            <FileCode2 className="h-4 w-4 shrink-0 opacity-70" />
                          )}
                          <span className="truncate font-mono text-xs">{node.name}</span>
                        </span>
                        {node.type === 'directory' ? (
                          <ChevronRight className="h-4 w-4 shrink-0 opacity-50" />
                        ) : (
                          badge && (
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[9.5px] font-bold tracking-wide ${
                                selected
                                  ? 'bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-900'
                                  : badge.colorClass
                              }`}
                            >
                              {badge.label}
                            </span>
                          )
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedFilePath && (
                <div className="overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-950 text-zinc-100">
                  <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2 text-xs font-mono">
                    <span className="truncate text-zinc-300">{selectedFilePath}</span>
                    <div className="flex items-center gap-1.5">
                      {/\.(html?|svg)$/i.test(selectedFilePath) && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedHtmlFile(selectedFilePath);
                            setPreviewSource('workspace');
                            onTabChange('preview');
                          }}
                          className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-900"
                        >
                          Preview
                        </button>
                      )}
                      {!/\.(png|jpe?g|gif|webp)$/i.test(selectedFilePath) && (
                        <button
                          type="button"
                          onClick={() => downloadTextFile(selectedFilePath.split('/').pop() || 'file.txt', selectedFileContent)}
                          className="rounded-full bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-200"
                        >
                          Save
                        </button>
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
                  ) : loadingFileContent ? (
                    <div className="p-4 text-xs text-zinc-400">Loading...</div>
                  ) : (
                    <pre className="max-h-[36dvh] overflow-auto p-3 font-mono text-xs leading-relaxed">
                      <code>{selectedFileContent}</code>
                    </pre>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'providers' && (
          <ProvidersTab
            providerData={providerData}
            onProvidersUpdated={onProvidersUpdated}
          />
        )}
      </div>
    </div>
  );
}
