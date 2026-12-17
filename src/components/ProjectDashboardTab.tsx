import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FolderArchive,
  Globe,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  handleFirestoreError,
  OperationType,
  setDoc,
  db,
  type User,
} from '../lib/firebase';
import { downloadUrlToDownloads } from '../lib/nativeDownloads';

export type WaProjectStatus = 'pending' | 'proses' | 'selesai';
export type WaHostingStatus = 'belum' | 'sudah';

export interface WaProjectItem {
  id: string;
  buyerName: string;
  buyerPhone: string;
  buyerJid: string;
  projectName: string;
  features: string[];
  designBrief?: string;
  revisionNote?: string | null;
  revisionPoints?: string[] | null;
  revisionUpdatedAt?: string | null;
  summary?: string;
  status: WaProjectStatus;
  cloudflareUrl: string | null;
  previewSentToBuyer?: boolean;
  sourceSessionDir?: string | null;
  sourceSessionTitle?: string | null;
  hostingStatus: WaHostingStatus;
  hostingUrl: string;
  zipSent: boolean;
  clientApprovedFinal: boolean;
  buildError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceSessionOption {
  id: string;
  title: string;
  directory: string;
  fileCount: number;
  updatedAt: number;
}

type StatusFilter = 'all' | WaProjectStatus;

function formatDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}

function buildCopyableBriefText(project: WaProjectItem): string {
  const lines: string[] = [
    `Buatkan website untuk proyek: ${project.projectName}`,
    `Klien: ${project.buyerName}`,
  ];
  if (project.features && project.features.length > 0) {
    lines.push('', 'Fitur yang diminta:');
    for (const feat of project.features) {
      lines.push(`- ${feat}`);
    }
  }
  if (project.designBrief?.trim()) {
    lines.push('', `Catatan Desain & Detail: ${project.designBrief.trim()}`);
  }
  if (project.revisionNote?.trim()) {
    lines.push('', `Permintaan Revisi Terbaru: ${project.revisionNote.trim()}`);
  }
  return lines.join('\n');
}

function buildCopyableRevisionText(project: WaProjectItem): string {
  const lines: string[] = [
    `Revisi website untuk proyek: ${project.projectName}`,
    `Klien: ${project.buyerName}`,
  ];
  if (project.revisionNote?.trim()) {
    lines.push(`Ringkasan revisi: ${project.revisionNote.trim()}`);
  }
  if (project.revisionPoints && project.revisionPoints.length > 0) {
    lines.push('', 'Poin revisi yang diminta:');
    for (const pt of project.revisionPoints) {
      lines.push(`- ${pt}`);
    }
  }
  return lines.join('\n');
}

function buildFirestorePayload(project: WaProjectItem, ownerId: string) {
  const features = (project.features || [])
    .map((f) => String(f || '').trim().slice(0, 160))
    .filter(Boolean)
    .slice(0, 30);

  const payload: Record<string, unknown> = {
    id: project.id,
    ownerId,
    buyerName: (project.buyerName || 'Pembeli').slice(0, 120),
    buyerPhone: (project.buyerPhone || '62800000000').slice(0, 40),
    projectName: (project.projectName || 'Proyek Web').slice(0, 160),
    features,
    status: project.status,
    hostingStatus: project.hostingStatus,
    zipSent: Boolean(project.zipSent),
    clientApprovedFinal: Boolean(project.clientApprovedFinal),
    createdAt: (project.createdAt || new Date().toISOString()).slice(0, 64),
    updatedAt: (project.updatedAt || new Date().toISOString()).slice(0, 64),
  };

  if (project.cloudflareUrl && typeof project.cloudflareUrl === 'string') {
    payload.cloudflareUrl = project.cloudflareUrl.slice(0, 500);
  }
  if (project.hostingUrl && typeof project.hostingUrl === 'string') {
    payload.hostingUrl = project.hostingUrl.slice(0, 500);
  }

  return payload;
}

export function ProjectDashboardTab({
  googleUser,
  onOpenWhatsApp,
}: {
  googleUser?: User | null;
  onOpenWhatsApp?: () => void;
}) {
  const [projects, setProjects] = useState<WaProjectItem[]>([]);
  const [chatSessions, setChatSessions] = useState<WorkspaceSessionOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedBriefId, setCopiedBriefId] = useState<string | null>(null);
  const [copiedRevisionId, setCopiedRevisionId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Manual project add form
  const [showAddForm, setShowAddForm] = useState(false);
  const [buyerName, setBuyerName] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [projectName, setProjectName] = useState('');
  const [featuresText, setFeaturesText] = useState('');
  const [designBrief, setDesignBrief] = useState('');
  const [creating, setCreating] = useState(false);

  // Per-project drafts
  const [cloudflareDrafts, setCloudflareDrafts] = useState<Record<string, string>>({});
  const [sessionDrafts, setSessionDrafts] = useState<Record<string, string>>({});
  const [hostingUrlDrafts, setHostingUrlDrafts] = useState<Record<string, string>>({});

  const lastSyncedSigRef = useRef<Map<string, string>>(new Map());

  const syncProjectsToFirestore = useCallback(
    async (items: WaProjectItem[]) => {
      if (!googleUser?.uid || !googleUser.emailVerified) return;
      for (const p of items) {
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(p.id)) continue;
        const payload = buildFirestorePayload(p, googleUser.uid);
        const sig = JSON.stringify(payload);
        if (lastSyncedSigRef.current.get(p.id) === sig) continue;
        try {
          await setDoc(doc(db, 'wa_projects', p.id), payload, { merge: true });
          lastSyncedSigRef.current.set(p.id, sig);
        } catch (err) {
          try {
            handleFirestoreError(err, OperationType.WRITE, `wa_projects/${p.id}`);
          } catch {
            // Keep local dashboard working even if Firestore rules reject an edit
          }
        }
      }
    },
    [googleUser?.uid, googleUser?.emailVerified],
  );

  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch('/api/workspace/sessions');
      if (!res.ok) return;
      const data = (await res.json()) as { sessions?: WorkspaceSessionOption[] };
      if (Array.isArray(data.sessions)) {
        setChatSessions(data.sessions);
      }
    } catch {
      // ignore transient poll failures
    }
  }, []);

  const fetchProjects = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [projRes] = await Promise.all([fetch('/api/wa-projects'), fetchSessions()]);
        if (!projRes.ok) return;
        const data = (await projRes.json()) as { projects?: WaProjectItem[] };
        const list = Array.isArray(data.projects) ? data.projects : [];
        setProjects(list);
        void syncProjectsToFirestore(list);
      } catch {
        // ignore transient poll failures
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [fetchSessions, syncProjectsToFirestore],
  );

  useEffect(() => {
    void fetchProjects(false);
    const timer = window.setInterval(() => {
      void fetchProjects(true);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [fetchProjects]);

  const counts = useMemo(() => {
    let pending = 0;
    let proses = 0;
    let selesai = 0;
    let revisi = 0;
    for (const p of projects) {
      if (p.status === 'pending') pending += 1;
      else if (p.status === 'proses') proses += 1;
      else if (p.status === 'selesai') selesai += 1;
      if (p.revisionNote || (p.revisionPoints && p.revisionPoints.length > 0)) {
        revisi += 1;
      }
    }
    return { all: projects.length, pending, proses, selesai, revisi };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    if (filter === 'all') return projects;
    return projects.filter((p) => p.status === filter);
  }, [projects, filter]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!buyerName.trim() || !projectName.trim()) {
      setErrorMsg('Nama pembeli dan nama proyek wajib diisi.');
      return;
    }
    setCreating(true);
    try {
      const res = await fetch('/api/wa-projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          buyerName: buyerName.trim(),
          buyerPhone: buyerPhone.trim(),
          projectName: projectName.trim(),
          features: featuresText
            .split(/[\n,]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          ...(designBrief.trim() ? { designBrief: designBrief.trim() } : {}),
        }),
      });
      const data = (await res.json()) as { project?: WaProjectItem; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal menambah proyek.');
        return;
      }
      setBuyerName('');
      setBuyerPhone('');
      setProjectName('');
      setFeaturesText('');
      setDesignBrief('');
      setShowAddForm(false);
      await fetchProjects(true);
    } catch {
      setErrorMsg('Gagal menambah proyek.');
    } finally {
      setCreating(false);
    }
  };

  const handleSendPreview = async (project: WaProjectItem) => {
    const draft = (
      cloudflareDrafts[project.id] !== undefined
        ? cloudflareDrafts[project.id]
        : project.cloudflareUrl || ''
    ).trim();

    if (!draft) {
      setErrorMsg('Masukkan link Try Cloudflare terlebih dahulu.');
      return;
    }

    setErrorMsg(null);
    setBusyId(project.id);
    try {
      const res = await fetch(`/api/wa-projects/${encodeURIComponent(project.id)}/send-preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: draft }),
      });
      const data = (await res.json()) as { project?: WaProjectItem; error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal mengirim link preview ke WhatsApp.');
      } else if (data.project?.cloudflareUrl) {
        setCloudflareDrafts((prev) => ({
          ...prev,
          [project.id]: data.project!.cloudflareUrl || draft,
        }));
      }
      await fetchProjects(true);
    } catch {
      setErrorMsg('Gagal mengirim link preview.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSelectSession = async (project: WaProjectItem, directory: string) => {
    setErrorMsg(null);
    setSessionDrafts((prev) => ({ ...prev, [project.id]: directory }));
    const matched = chatSessions.find((s) => s.directory === directory);
    try {
      const res = await fetch(`/api/wa-projects/${encodeURIComponent(project.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceSessionDir: directory || null,
          sourceSessionTitle: matched?.title || null,
        }),
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setErrorMsg(data.error || 'Gagal menyimpan pilihan sesi chat.');
      }
      await fetchProjects(true);
    } catch {
      setErrorMsg('Gagal menyimpan pilihan sesi chat.');
    }
  };

  const handleSendZip = async (project: WaProjectItem) => {
    const selectedDir =
      sessionDrafts[project.id] !== undefined
        ? sessionDrafts[project.id]
        : project.sourceSessionDir || '';
    const matched = chatSessions.find((s) => s.directory === selectedDir);

    setErrorMsg(null);
    setBusyId(project.id);
    try {
      const res = await fetch(`/api/wa-projects/${encodeURIComponent(project.id)}/send-zip`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(selectedDir ? { sessionDir: selectedDir } : {}),
          ...(matched?.title ? { sessionTitle: matched.title } : {}),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal mengirim ZIP ke WhatsApp.');
      }
      await fetchProjects(true);
    } catch {
      setErrorMsg('Gagal mengirim ZIP.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadZip = async (project: WaProjectItem) => {
    setErrorMsg(null);
    const selectedDir =
      sessionDrafts[project.id] !== undefined
        ? sessionDrafts[project.id]
        : project.sourceSessionDir || '';
    const slug =
      project.projectName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || project.id;

    if (selectedDir) {
      await downloadUrlToDownloads(
        `/api/workspace/download-zip?dir=${encodeURIComponent(selectedDir)}&name=${encodeURIComponent(slug)}`,
        `${slug}.zip`,
      );
      return;
    }

    const fallbackUrl = `/api/wa-projects/${encodeURIComponent(project.id)}/zip`;
    try {
      const head = await fetch(fallbackUrl, { method: 'GET' });
      if (!head.ok) {
        setErrorMsg('Pilih sesi chat proyek terlebih dahulu sebelum mengunduh ZIP.');
        return;
      }
    } catch {
      setErrorMsg('Pilih sesi chat proyek terlebih dahulu.');
      return;
    }
    await downloadUrlToDownloads(fallbackUrl, `${slug}.zip`);
  };

  const handleUpdateHosting = async (
    project: WaProjectItem,
    nextStatus: WaHostingStatus,
    nextUrl?: string,
  ) => {
    setErrorMsg(null);
    setBusyId(project.id);
    try {
      const res = await fetch(`/api/wa-projects/${encodeURIComponent(project.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostingStatus: nextStatus,
          ...(nextUrl !== undefined ? { hostingUrl: nextUrl.trim() } : {}),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error || 'Gagal memperbarui status hosting.');
      }
      await fetchProjects(true);
    } catch {
      setErrorMsg('Gagal memperbarui status hosting.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProject = async (id: string) => {
    setErrorMsg(null);
    setBusyId(id);
    try {
      const res = await fetch(`/api/wa-projects/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setConfirmDeleteId(null);
        setProjects((prev) => prev.filter((p) => p.id !== id));
        if (googleUser?.uid && googleUser.emailVerified) {
          void deleteDoc(doc(db, 'wa_projects', id)).catch(() => {});
        }
      }
    } catch {
      setErrorMsg('Gagal menghapus proyek.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyText = async (
    id: string,
    text: string,
    target: 'url' | 'brief' | 'revision',
  ) => {
    try {
      await navigator.clipboard.writeText(text);
      if (target === 'brief') {
        setCopiedBriefId(id);
        setTimeout(() => setCopiedBriefId(null), 1600);
      } else if (target === 'revision') {
        setCopiedRevisionId(id);
        setTimeout(() => setCopiedRevisionId(null), 1600);
      } else {
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 1600);
      }
    } catch {
      // ignore
    }
  };

  const filterTabs: { id: StatusFilter; label: string; count: number }[] = [
    { id: 'all', label: 'Semua', count: counts.all },
    { id: 'pending', label: 'Pending', count: counts.pending },
    { id: 'proses', label: 'Proses', count: counts.proses },
    { id: 'selesai', label: 'Selesai', count: counts.selesai },
  ];

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4 text-zinc-900 dark:text-zinc-100">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="font-display text-base font-semibold tracking-tight">Dashboard Proyek</h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {counts.all} proyek · {counts.pending} pending{counts.revisi > 0 ? ` (${counts.revisi} revisi)` : ''} · {counts.proses} proses · {counts.selesai} selesai
          </p>
        </div>

        <div className="flex items-center gap-2">
          {onOpenWhatsApp && (
            <button
              type="button"
              onClick={onOpenWhatsApp}
              className="min-h-[40px] shrink-0 whitespace-nowrap rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
            >
              Tautan WA
            </button>
          )}
          <button
            type="button"
            onClick={() => void fetchProjects(false)}
            aria-label="Muat ulang proyek"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Proyek</span>
          </button>
        </div>
      </div>

      {/* Segmented Status Filter */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl bg-zinc-100 dark:bg-zinc-900 p-1">
        {filterTabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`inline-flex min-h-[36px] flex-1 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              <span className="tabular-nums opacity-70">{tab.count}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Manual Add Form */}
      {showAddForm && (
        <form
          onSubmit={handleCreateProject}
          className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-3"
        >
          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              placeholder="Nama pembeli"
              className="h-10 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
            />
            <input
              type="tel"
              value={buyerPhone}
              onChange={(e) => setBuyerPhone(e.target.value)}
              placeholder="Nomor WhatsApp (cth: 628123...)"
              className="h-10 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs font-mono tabular-nums placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
            />
          </div>
          <input
            type="text"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            placeholder="Nama proyek (cth: Landing Page Kopi Senja)"
            className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
          />
          <textarea
            rows={2}
            value={featuresText}
            onChange={(e) => setFeaturesText(e.target.value)}
            placeholder="Fitur-fitur (pisahkan dengan koma atau baris baru)"
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 p-3 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
          />
          <input
            type="text"
            value={designBrief}
            onChange={(e) => setDesignBrief(e.target.value)}
            placeholder="Brief desain opsional (misal: elegan gelap emas, kafe artisan hangat)"
            className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="min-h-[38px] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 text-xs font-medium"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={creating}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
            >
              {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Simpan Proyek</span>
            </button>
          </div>
        </form>
      )}

      {/* Project List */}
      {loading && projects.length === 0 ? (
        <div className="flex items-center justify-center py-12 text-zinc-400">
          <Loader2 className="h-5 w-5 animate-spin" />
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/50 p-8 text-center space-y-1.5">
          <p className="text-sm font-semibold">Belum ada proyek</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Proyek dan rangkuman fitur dari chat WhatsApp pembeli otomatis masuk ke sini.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredProjects.map((project) => {
            const isBusy = busyId === project.id;
            const cloudflareDraft =
              cloudflareDrafts[project.id] !== undefined
                ? cloudflareDrafts[project.id]
                : project.cloudflareUrl || '';
            const selectedSessionDir =
              sessionDrafts[project.id] !== undefined
                ? sessionDrafts[project.id]
                : project.sourceSessionDir || '';
            const hostingDraft =
              hostingUrlDrafts[project.id] !== undefined
                ? hostingUrlDrafts[project.id]
                : project.hostingUrl || '';
            const briefCopyText = buildCopyableBriefText(project);
            const hasRevision = Boolean(
              project.revisionNote?.trim() ||
                (project.revisionPoints && project.revisionPoints.length > 0),
            );
            const revisionCopyText = hasRevision ? buildCopyableRevisionText(project) : '';

            const statusConfig =
              project.status === 'selesai'
                ? {
                    label: 'Selesai',
                    Icon: CheckCircle2,
                    cls: 'text-emerald-700 dark:text-emerald-400',
                  }
                : project.status === 'proses'
                  ? {
                      label: 'Proses',
                      Icon: Clock,
                      cls: 'text-amber-700 dark:text-amber-400',
                    }
                  : {
                      label: hasRevision ? 'Pending · Revisi' : 'Pending',
                      Icon: Clock,
                      cls: hasRevision
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-zinc-600 dark:text-zinc-400',
                    };
            const StatusIcon = statusConfig.Icon;

            const hasSelectedSessionInList =
              !selectedSessionDir || chatSessions.some((s) => s.directory === selectedSessionDir);

            return (
              <div
                key={project.id}
                className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-4 space-y-3.5"
              >
                {/* Row 1: Project Title + Status + Delete */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {project.projectName}
                      </h3>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold ${statusConfig.cls}`}
                      >
                        <StatusIcon className="h-3.5 w-3.5" />
                        <span>{statusConfig.label}</span>
                      </span>
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                      {project.buyerName} · {project.buyerPhone} · {formatDateTime(project.createdAt)}
                    </p>
                  </div>

                  {confirmDeleteId === project.id ? (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDeleteProject(project.id)}
                        className="min-h-[32px] rounded-lg bg-red-600 px-2.5 text-[11px] font-semibold text-white"
                      >
                        Hapus
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[32px] rounded-lg border border-zinc-200 dark:border-zinc-700 px-2 text-[11px]"
                      >
                        Batal
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(project.id)}
                      aria-label={`Hapus ${project.projectName}`}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-900 hover:text-red-500 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Copyable Revision Summary (when client requested revisions on WA) */}
                {hasRevision && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/25 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                          Rangkuman Revisi Klien
                        </span>
                        {project.revisionUpdatedAt && (
                          <span className="ml-2 text-[11px] text-amber-700/80 dark:text-amber-400/80 tabular-nums">
                            {formatDateTime(project.revisionUpdatedAt)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(project.id, revisionCopyText, 'revision')}
                        className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-lg border border-amber-300/80 dark:border-amber-700 bg-white dark:bg-zinc-950 px-2.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-zinc-900 transition-colors"
                      >
                        {copiedRevisionId === project.id ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedRevisionId === project.id ? 'Tersalin' : 'Salin Revisi'}</span>
                      </button>
                    </div>

                    {project.revisionNote &&
                      (!project.revisionPoints ||
                        project.revisionPoints.length === 0 ||
                        project.revisionPoints.length > 1 ||
                        project.revisionPoints[0] !== project.revisionNote) && (
                        <p className="text-xs font-medium text-amber-950 dark:text-amber-100 leading-relaxed">
                          {project.revisionNote}
                        </p>
                      )}

                    {project.revisionPoints && project.revisionPoints.length > 0 && (
                      <ul className="space-y-1 text-xs text-amber-900 dark:text-amber-200">
                        {project.revisionPoints.map((pt, idx) => (
                          <li key={`${project.id}-rev-${idx}`} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400" />
                            <span className="leading-relaxed">{pt}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* Copyable Feature Summary */}
                <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                      Rangkuman Fitur Klien
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyText(project.id, briefCopyText, 'brief')}
                      className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-colors"
                    >
                      {copiedBriefId === project.id ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedBriefId === project.id ? 'Tersalin' : 'Salin Rangkuman'}</span>
                    </button>
                  </div>

                  {project.features && project.features.length > 0 ? (
                    <ul className="space-y-1 text-xs text-zinc-700 dark:text-zinc-300">
                      {project.features.map((feat, idx) => (
                        <li key={`${project.id}-feat-${idx}`} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-400 dark:bg-zinc-500" />
                          <span className="leading-relaxed">{feat}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Belum ada daftar fitur terperinci.
                    </p>
                  )}

                  {project.designBrief && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed border-t border-zinc-200/70 dark:border-zinc-800 pt-2">
                      <span className="font-semibold text-zinc-500 dark:text-zinc-400">Brief: </span>
                      {project.designBrief}
                    </p>
                  )}
                </div>

                {/* Manual Try Cloudflare Link Input + Send */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[210px]">
                      <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="url"
                        value={cloudflareDraft}
                        onChange={(e) =>
                          setCloudflareDrafts((prev) => ({
                            ...prev,
                            [project.id]: e.target.value,
                          }))
                        }
                        placeholder="https://....trycloudflare.com"
                        className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-8 pr-3 text-xs font-mono placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={isBusy || !cloudflareDraft.trim()}
                      onClick={() => void handleSendPreview(project)}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-45"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {project.previewSentToBuyer &&
                        cloudflareDraft.trim() === (project.cloudflareUrl || '').trim()
                          ? 'Kirim Ulang Link'
                          : 'Kirim Link ke WA'}
                      </span>
                    </button>
                  </div>

                  {project.cloudflareUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F7F7F8] dark:bg-zinc-900 px-3 py-2 text-xs">
                      <a
                        href={project.cloudflareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-w-0 flex-1 items-center gap-1.5 font-mono text-sky-700 dark:text-sky-400 hover:underline truncate"
                      >
                        <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{project.cloudflareUrl}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(project.id, project.cloudflareUrl!, 'url')}
                        className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 text-[11px] font-medium"
                      >
                        {copiedId === project.id ? (
                          <Check className="h-3 w-3 text-emerald-600" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>{copiedId === project.id ? 'Tersalin' : 'Salin'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Chat Session ZIP Selector + Actions */}
                <div className="space-y-2 border-t border-zinc-100 dark:border-zinc-800/80 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative flex-1 min-w-[210px]">
                      <FolderArchive className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                      <select
                        value={selectedSessionDir}
                        onChange={(e) => void handleSelectSession(project, e.target.value)}
                        className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-8 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
                      >
                        <option value="">Pilih sesi chat untuk ZIP...</option>
                        {!hasSelectedSessionInList && selectedSessionDir && (
                          <option value={selectedSessionDir}>
                            {project.sourceSessionTitle || 'Sesi terpilih'}
                          </option>
                        )}
                        {chatSessions.map((sess) => (
                          <option key={sess.id + sess.directory} value={sess.directory}>
                            {sess.title} ({sess.fileCount} file)
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDownloadZip(project)}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 text-xs font-semibold hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      <span>Unduh ZIP</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSendZip(project)}
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {project.status === 'selesai' ? 'Kirim Ulang ZIP' : 'Kirim ZIP & Selesai'}
                      </span>
                    </button>
                  </div>

                  {project.clientApprovedFinal && !project.zipSent && (
                    <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      Klien sudah oke di WhatsApp · siap kirim ZIP
                    </p>
                  )}
                </div>

                {/* Hosting Control (Owner manages final hosting) */}
                <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 dark:border-zinc-800/80 pt-3">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void handleUpdateHosting(
                        project,
                        project.hostingStatus === 'sudah' ? 'belum' : 'sudah',
                      )
                    }
                    className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                      project.hostingStatus === 'sudah'
                        ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                        : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    <Globe className="h-3.5 w-3.5" />
                    <span>
                      {project.hostingStatus === 'sudah' ? 'Sudah Hosting' : 'Belum Hosting'}
                    </span>
                  </button>

                  {project.hostingStatus === 'sudah' && (
                    <div className="flex flex-1 min-w-[200px] items-center gap-1.5">
                      <input
                        type="url"
                        value={hostingDraft}
                        onChange={(e) =>
                          setHostingUrlDrafts((prev) => ({ ...prev, [project.id]: e.target.value }))
                        }
                        placeholder="https://domain-klien.com"
                        className="h-[34px] flex-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2.5 text-xs font-mono placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-zinc-400/40"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleUpdateHosting(project, 'sudah', hostingDraft)}
                        className="min-h-[34px] shrink-0 rounded-lg bg-zinc-900 dark:bg-white px-3 text-[11px] font-semibold text-white dark:text-zinc-900"
                      >
                        Simpan
                      </button>
                    </div>
                  )}

                  {project.zipSent ? (
                    <span className="ml-auto text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                      ZIP terkirim ke WA
                    </span>
                  ) : project.cloudflareUrl ? (
                    <span className="ml-auto text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                      Link preview terkirim ke WA
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
