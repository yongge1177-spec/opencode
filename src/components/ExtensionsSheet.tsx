import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Bot,
  Check,
  Code2,
  FileUp,
  Loader2,
  Package,
  Plug,
  Plus,
  RotateCcw,
  Search,
  Server,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

export interface OpenCodeSkillItem {
  name: string;
  description: string;
  content: string;
  location: string;
  custom: boolean;
}

export interface OpenCodePluginItem {
  id: string;
  label: string;
  kind: 'npm' | 'file' | 'mcp';
  detail?: string;
}

export interface OpenCodeAgentItem {
  name: string;
  roleTitle: string;
  category: 'Planning' | 'Design' | 'Frontend' | 'Backend' | 'Quality' | 'Custom';
  description: string;
  mode: string;
  model?: string;
  prompt: string;
  builtin: boolean;
}

interface ExtensionsSheetProps {
  open: boolean;
  initialTab: 'agents' | 'skills' | 'plugins';
  onClose: () => void;
  onUseSkill?: (skillName: string) => void;
  onUseAgent?: (agentName: string) => void;
  onCountsUpdated?: (counts: { agents: number; skills: number; plugins: number }) => void;
}

const STARTER_SKILLS: Array<{ name: string; description: string; content: string; label: string }> = [
  {
    label: 'Mobile UI Pro',
    name: 'mobile-ui-pro',
    description: 'Use when designing mobile web apps, touch controls, responsive layouts, or full-screen HTML previews.',
    content: `# Mobile UI Pro\n\n- Design touch targets at least 44x44px with generous spacing.\n- Prefer edge-to-edge full viewport layouts (100dvh) with zero horizontal overflow.\n- Keep copy concise and typography crisp for small phone screens.`,
  },
  {
    label: 'Game Juice',
    name: 'game-juice-polish',
    description: 'Use when building HTML5 canvas games, animations, hit feedback, score combos, or Web Audio sound effects.',
    content: `# Game Juice & Feel\n\n- Add subtle screen shake, particle bursts, and crisp easing on collisions or pickups.\n- Synthesize lightweight Web Audio SFX (jump, hit, score) with a mute toggle.\n- Support both touch/tap controls and keyboard controls.`,
  },
  {
    label: 'Bahasa ID Natural',
    name: 'copywriting-indonesia',
    description: 'Use when writing Indonesian UI labels, onboarding copy, or interactive Indonesian web experiences.',
    content: `# Bahasa Indonesia Natural\n\n- Gunakan bahasa Indonesia yang santai, jelas, dan ringkas untuk tombol serta panduan UI.\n- Hindari terjemahan kaku; utamakan istilah yang akrab dipakai pengguna HP di Indonesia.`,
  },
];

const AGENT_CATEGORIES = ['All', 'Planning', 'Design', 'Frontend', 'Backend', 'Quality', 'Custom'] as const;

export function ExtensionsSheet({
  open,
  initialTab,
  onClose,
  onUseSkill,
  onUseAgent,
  onCountsUpdated,
}: ExtensionsSheetProps) {
  const [tab, setTab] = useState<'agents' | 'skills' | 'plugins'>(initialTab);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [agents, setAgents] = useState<OpenCodeAgentItem[]>([]);
  const [skills, setSkills] = useState<OpenCodeSkillItem[]>([]);
  const [plugins, setPlugins] = useState<OpenCodePluginItem[]>([]);

  // Agents filter & form
  const [agentSearch, setAgentSearch] = useState('');
  const [agentCategory, setAgentCategory] = useState<(typeof AGENT_CATEGORIES)[number]>('All');
  const [showAddAgent, setShowAddAgent] = useState(false);
  const [agentName, setAgentName] = useState('');
  const [agentDesc, setAgentDesc] = useState('');
  const [agentPrompt, setAgentPrompt] = useState('');

  // Add skill state
  const [showAddSkill, setShowAddSkill] = useState(false);
  const [skillName, setSkillName] = useState('');
  const [skillDesc, setSkillDesc] = useState('');
  const [skillBody, setSkillBody] = useState('');
  const skillFileRef = useRef<HTMLInputElement>(null);

  // Add plugin state
  const [showAddPlugin, setShowAddPlugin] = useState(false);
  const [pluginKind, setPluginKind] = useState<'npm' | 'file' | 'mcp'>('npm');
  const [npmSpec, setNpmSpec] = useState('');
  const [pluginFilename, setPluginFilename] = useState('custom-plugin.ts');
  const [pluginCode, setPluginCode] = useState('');
  const [mcpName, setMcpName] = useState('');
  const [mcpType, setMcpType] = useState<'remote' | 'local'>('remote');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpCommand, setMcpCommand] = useState('');
  const pluginFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setFeedback(null);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [agentsRes, skillsRes, pluginsRes] = await Promise.all([
        fetch('/api/opencode-ext/agents'),
        fetch('/api/opencode-ext/skills'),
        fetch('/api/opencode-ext/plugins'),
      ]);

      let nextAgents: OpenCodeAgentItem[] = [];
      let nextSkills: OpenCodeSkillItem[] = [];
      let nextPlugins: OpenCodePluginItem[] = [];

      if (agentsRes.ok) {
        const data = (await agentsRes.json()) as { agents?: OpenCodeAgentItem[] };
        nextAgents = data.agents || [];
        setAgents(nextAgents);
      }
      if (skillsRes.ok) {
        const data = (await skillsRes.json()) as { skills?: OpenCodeSkillItem[] };
        nextSkills = data.skills || [];
        setSkills(nextSkills);
      }
      if (pluginsRes.ok) {
        const data = (await pluginsRes.json()) as {
          plugins?: OpenCodePluginItem[];
          mcpServers?: OpenCodePluginItem[];
        };
        nextPlugins = [...(data.plugins || []), ...(data.mcpServers || [])];
        setPlugins(nextPlugins);
      }
      onCountsUpdated?.({
        agents: nextAgents.length,
        skills: nextSkills.length,
        plugins: nextPlugins.length,
      });
    } catch {
      setFeedback({ type: 'err', text: 'Gagal memuat daftar agent, skill & plugin.' });
    } finally {
      setLoading(false);
    }
  }, [onCountsUpdated]);

  useEffect(() => {
    if (open) {
      void loadAll();
    }
  }, [open, loadAll]);

  const filteredAgents = useMemo(() => {
    const q = agentSearch.trim().toLowerCase();
    return agents.filter((a) => {
      if (agentCategory !== 'All' && a.category !== agentCategory) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.roleTitle.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q)
      );
    });
  }, [agents, agentCategory, agentSearch]);

  const handleSaveAgent = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/opencode-ext/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: agentName,
          description: agentDesc,
          prompt: agentPrompt,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; name?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Gagal menyimpan agent');
      setAgentName('');
      setAgentDesc('');
      setAgentPrompt('');
      setShowAddAgent(false);
      setFeedback({ type: 'ok', text: `Agent "@${data.name}" aktif & siap dipanggil kapan saja.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menyimpan agent.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAgent = async (name: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/opencode-ext/agents/${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Gagal menghapus agent');
      setFeedback({ type: 'ok', text: `Agent "@${name}" dihapus.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal menghapus agent.' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetAgents = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/opencode-ext/agents/reset', { method: 'POST' });
      if (!res.ok) throw new Error('Gagal mereset daftar agent');
      setFeedback({ type: 'ok', text: '20 agent spesialis dipulihkan & aktif di OpenCode.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal mereset agent.' });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSkill = async (payload: {
    name?: string;
    description?: string;
    content?: string;
    rawMarkdown?: string;
    fallbackName?: string;
  }) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/opencode-ext/skills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; skill?: OpenCodeSkillItem };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Gagal menyimpan skill');
      }
      setSkillName('');
      setSkillDesc('');
      setSkillBody('');
      setShowAddSkill(false);
      setFeedback({
        type: 'ok',
        text: `Skill "${data.skill?.name}" aktif & dimuat ke OpenCode.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan skill.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSkill = async (name: string) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/opencode-ext/skills/${encodeURIComponent(name)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Gagal menghapus skill');
      setFeedback({ type: 'ok', text: `Skill "${name}" dihapus.` });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus skill.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUploadSkillFile = async (file: File) => {
    const rawMarkdown = await file.text();
    const fallbackName = file.name.replace(/\.(md|markdown|txt)$/i, '');
    await handleSaveSkill({ rawMarkdown, fallbackName });
  };

  const handleSavePlugin = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const payload =
        pluginKind === 'npm'
          ? { kind: 'npm', spec: npmSpec }
          : pluginKind === 'file'
            ? { kind: 'file', filename: pluginFilename, code: pluginCode }
            : { kind: 'mcp', name: mcpName, mcpType, url: mcpUrl, command: mcpCommand };

      const res = await fetch('/api/opencode-ext/plugins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Gagal memasang plugin');
      }
      setNpmSpec('');
      setPluginCode('');
      setMcpName('');
      setMcpUrl('');
      setMcpCommand('');
      setShowAddPlugin(false);
      setFeedback({ type: 'ok', text: 'Plugin terpasang & aktif di OpenCode.' });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memasang plugin.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePlugin = async (item: OpenCodePluginItem) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/opencode-ext/plugins', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: item.kind, id: item.id }),
      });
      if (!res.ok) throw new Error('Gagal menghapus plugin');
      setFeedback({ type: 'ok', text: `Plugin "${item.label}" dihapus.` });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus plugin.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUploadPluginFile = async (file: File) => {
    const code = await file.text();
    setPluginKind('file');
    setPluginFilename(file.name);
    setPluginCode(code);
    setShowAddPlugin(true);
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Agents, Skills, dan Plugin OpenCode"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.96 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.96 }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="relative z-10 flex max-h-[88dvh] md:max-h-[82dvh] w-full md:max-w-lg flex-col rounded-t-3xl md:rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100 shadow-2xl overflow-hidden"
          >
            {/* Mobile grab handle */}
            <div className="flex justify-center pt-2.5 pb-1 md:hidden">
              <span className="h-1.5 w-10 rounded-full bg-zinc-300 dark:bg-zinc-700" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-4 pt-2.5 pb-2">
              <div className="flex items-center overflow-x-auto no-scrollbar rounded-full bg-[#F4F4F5] dark:bg-zinc-900 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setTab('agents');
                    setFeedback(null);
                  }}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all ${
                    tab === 'agents'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Bot className="h-3.5 w-3.5" />
                  <span>Agents ({agents.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('skills');
                    setFeedback(null);
                  }}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all ${
                    tab === 'skills'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Skills ({skills.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('plugins');
                    setFeedback(null);
                  }}
                  className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all ${
                    tab === 'plugins'
                      ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Plug className="h-3.5 w-3.5" />
                  <span>Plugin ({plugins.length})</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 active:scale-95 transition-transform"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* Feedback Banner */}
            {feedback && (
              <div
                className={`mx-4 mb-2 flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                }`}
              >
                {feedback.type === 'ok' && <Check className="h-3.5 w-3.5 shrink-0" />}
                <span className="flex-1">{feedback.text}</span>
              </div>
            )}

            {/* Hidden File Pickers */}
            <input
              ref={skillFileRef}
              type="file"
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handleUploadSkillFile(f);
              }}
            />
            <input
              ref={pluginFileRef}
              type="file"
              accept=".ts,.js,.mjs,text/javascript,application/typescript"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void handleUploadPluginFile(f);
              }}
            />

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3">
              {tab === 'agents' && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAddAgent((p) => !p)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 active:scale-95 transition-transform"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Buat Agent</span>
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleResetAgents()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-300 active:scale-95 transition-transform"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Reset 20</span>
                      </button>
                    </div>
                    <span className="text-[11px] text-zinc-500">
                      Ketik <code className="font-mono">@nama</code> di chat
                    </span>
                  </div>

                  {showAddAgent && (
                    <div className="rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FB] dark:bg-zinc-900/70 p-3.5 space-y-2.5">
                      <input
                        type="text"
                        value={agentName}
                        onChange={(e) => setAgentName(e.target.value)}
                        placeholder="Nama agent (contoh: seo-specialist)"
                        className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm font-mono focus:outline-none"
                      />
                      <input
                        type="text"
                        value={agentDesc}
                        onChange={(e) => setAgentDesc(e.target.value)}
                        placeholder="Peran singkat (contoh: Spesialis SEO & schema JSON-LD)"
                        className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm focus:outline-none"
                      />
                      <textarea
                        rows={4}
                        value={agentPrompt}
                        onChange={(e) => setAgentPrompt(e.target.value)}
                        placeholder="Instruksi & keahlian khusus agent ini..."
                        className="w-full resize-none rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm focus:outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddAgent(false)}
                          className="min-h-[38px] rounded-full px-3.5 text-xs font-medium text-zinc-500"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={saving || !agentName.trim() || !agentPrompt.trim()}
                          onClick={() => void handleSaveAgent()}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                        >
                          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>Simpan Agent</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Search + Category Pills */}
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="text"
                        value={agentSearch}
                        onChange={(e) => setAgentSearch(e.target.value)}
                        placeholder="Cari 20+ agent (contoh: backend, ui, qa)..."
                        className="w-full rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F7F7F8] dark:bg-zinc-900 py-2.5 pl-10 pr-3.5 text-sm focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      {AGENT_CATEGORIES.map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setAgentCategory(cat)}
                          className={`min-h-[32px] shrink-0 rounded-full px-3 text-xs font-medium transition-colors ${
                            agentCategory === cat
                              ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                              : 'bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Agents List */}
                  <div className="space-y-2">
                    {loading ? (
                      <div className="flex justify-center py-8 text-zinc-400">
                        <Loader2 className="h-5 w-5 animate-spin" />
                      </div>
                    ) : (
                      filteredAgents.map((agent) => (
                        <div
                          key={agent.name}
                          className="flex items-start justify-between gap-3 rounded-2xl border border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-3.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                @{agent.name}
                              </span>
                              <span className="rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                                {agent.category}
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                              {agent.description}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            {onUseAgent && (
                              <button
                                type="button"
                                onClick={() => {
                                  onUseAgent(agent.name);
                                  onClose();
                                }}
                                className="min-h-[34px] rounded-full bg-zinc-900 dark:bg-white px-3 text-xs font-semibold text-white dark:text-zinc-900 active:scale-95 transition-transform"
                              >
                                Panggil
                              </button>
                            )}
                            {!agent.builtin && (
                              <button
                                type="button"
                                disabled={saving}
                                aria-label={`Hapus agent ${agent.name}`}
                                onClick={() => void handleDeleteAgent(agent.name)}
                                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {tab === 'skills' && (
                <>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAddSkill((p) => !p)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 active:scale-95 transition-transform"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Buat Skill</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => skillFileRef.current?.click()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 active:scale-95 transition-transform"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Upload .md</span>
                    </button>
                  </div>

                  {showAddSkill && (
                    <div className="rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FB] dark:bg-zinc-900/70 p-3.5 space-y-2.5">
                      <input
                        type="text"
                        value={skillName}
                        onChange={(e) => setSkillName(e.target.value)}
                        placeholder="Nama skill (contoh: ui-polish)"
                        className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm focus:outline-none"
                      />
                      <input
                        type="text"
                        value={skillDesc}
                        onChange={(e) => setSkillDesc(e.target.value)}
                        placeholder="Kapan skill dipakai (contoh: Saat merapikan tampilan HP)"
                        className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm focus:outline-none"
                      />
                      <textarea
                        rows={4}
                        value={skillBody}
                        onChange={(e) => setSkillBody(e.target.value)}
                        placeholder="Instruksi skill dalam format Markdown..."
                        className="w-full resize-none rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm focus:outline-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddSkill(false)}
                          className="min-h-[38px] rounded-full px-3.5 text-xs font-medium text-zinc-500"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={saving || !skillName.trim() || !skillBody.trim()}
                          onClick={() =>
                            void handleSaveSkill({
                              name: skillName,
                              description: skillDesc,
                              content: skillBody,
                            })
                          }
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                        >
                          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>Simpan Skill</span>
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                      Tambah Cepat
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {STARTER_SKILLS.filter((tpl) => !skills.some((s) => s.name === tpl.name)).map((tpl) => (
                        <button
                          key={tpl.name}
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            void handleSaveSkill({
                              name: tpl.name,
                              description: tpl.description,
                              content: tpl.content,
                            })
                          }
                          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200 active:scale-95 transition-transform"
                        >
                          <Plus className="h-3 w-3 text-zinc-500" />
                          <span>{tpl.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {loading ? (
                      <div className="flex justify-center py-8 text-zinc-400">
                        <Loader2 className="h-5 w-5 animate-spin" />
                      </div>
                    ) : (
                      skills.map((skill) => (
                        <div
                          key={skill.name}
                          className="flex items-start justify-between gap-3 rounded-2xl border border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-3.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {skill.name}
                              </span>
                              <span className="rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                                {skill.custom ? 'Custom' : 'Built-in'}
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                              {skill.description}
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            {onUseSkill && (
                              <button
                                type="button"
                                onClick={() => {
                                  onUseSkill(skill.name);
                                  onClose();
                                }}
                                className="min-h-[34px] rounded-full bg-zinc-900 dark:bg-white px-3 text-xs font-semibold text-white dark:text-zinc-900 active:scale-95 transition-transform"
                              >
                                Pakai
                              </button>
                            )}
                            {skill.custom && (
                              <button
                                type="button"
                                disabled={saving}
                                aria-label={`Hapus skill ${skill.name}`}
                                onClick={() => void handleDeleteSkill(skill.name)}
                                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {tab === 'plugins' && (
                <>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAddPlugin((p) => !p)}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 active:scale-95 transition-transform"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Tambah Plugin</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => pluginFileRef.current?.click()}
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 active:scale-95 transition-transform"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Upload .ts / .js</span>
                    </button>
                  </div>

                  {showAddPlugin && (
                    <div className="rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FB] dark:bg-zinc-900/70 p-3.5 space-y-3">
                      <div className="flex items-center gap-1 rounded-full bg-zinc-200/60 dark:bg-zinc-950 p-1">
                        {[
                          { id: 'npm', label: 'Paket npm', icon: Package },
                          { id: 'file', label: 'Script .ts/.js', icon: Code2 },
                          { id: 'mcp', label: 'MCP Server', icon: Server },
                        ].map((opt) => {
                          const Icon = opt.icon;
                          const active = pluginKind === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setPluginKind(opt.id as 'npm' | 'file' | 'mcp')}
                              className={`flex flex-1 min-h-[32px] items-center justify-center gap-1.5 rounded-full text-[11.5px] font-semibold transition-all ${
                                active
                                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                                  : 'text-zinc-500'
                              }`}
                            >
                              <Icon className="h-3 w-3" />
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      {pluginKind === 'npm' && (
                        <input
                          type="text"
                          value={npmSpec}
                          onChange={(e) => setNpmSpec(e.target.value)}
                          placeholder="Nama paket plugin (contoh: opencode-gemini-auth)"
                          className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm focus:outline-none"
                        />
                      )}

                      {pluginKind === 'file' && (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={pluginFilename}
                            onChange={(e) => setPluginFilename(e.target.value)}
                            placeholder="Nama file (contoh: my-plugin.ts)"
                            className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2 text-sm font-mono focus:outline-none"
                          />
                          <textarea
                            rows={5}
                            value={pluginCode}
                            onChange={(e) => setPluginCode(e.target.value)}
                            placeholder={'export default async () => ({})'}
                            className="w-full resize-none rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 font-mono text-xs focus:outline-none"
                          />
                        </div>
                      )}

                      {pluginKind === 'mcp' && (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={mcpName}
                            onChange={(e) => setMcpName(e.target.value)}
                            placeholder="Nama MCP (contoh: github atau playwright)"
                            className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm focus:outline-none"
                          />
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => setMcpType('remote')}
                              className={`flex-1 min-h-[34px] rounded-full text-xs font-medium ${
                                mcpType === 'remote'
                                  ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                                  : 'bg-white dark:bg-zinc-950 text-zinc-600'
                              }`}
                            >
                              Remote URL
                            </button>
                            <button
                              type="button"
                              onClick={() => setMcpType('local')}
                              className={`flex-1 min-h-[34px] rounded-full text-xs font-medium ${
                                mcpType === 'local'
                                  ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                                  : 'bg-white dark:bg-zinc-950 text-zinc-600'
                              }`}
                            >
                              Local Command
                            </button>
                          </div>
                          {mcpType === 'remote' ? (
                            <input
                              type="url"
                              value={mcpUrl}
                              onChange={(e) => setMcpUrl(e.target.value)}
                              placeholder="https://mcp.example.com/sse"
                              className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 text-sm focus:outline-none"
                            />
                          ) : (
                            <input
                              type="text"
                              value={mcpCommand}
                              onChange={(e) => setMcpCommand(e.target.value)}
                              placeholder="npx -y @playwright/mcp"
                              className="w-full rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3.5 py-2.5 font-mono text-xs focus:outline-none"
                            />
                          )}
                        </div>
                      )}

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddPlugin(false)}
                          className="min-h-[38px] rounded-full px-3.5 text-xs font-medium text-zinc-500"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleSavePlugin()}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                        >
                          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          <span>Pasang & Aktifkan</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {loading ? (
                    <div className="flex justify-center py-8 text-zinc-400">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                  ) : plugins.length === 0 ? (
                    <div className="rounded-3xl bg-[#F7F7F8] dark:bg-zinc-900/60 px-5 py-8 text-center">
                      <Plug className="mx-auto h-7 w-7 text-zinc-400" />
                      <p className="mt-2.5 text-sm font-medium text-zinc-800 dark:text-zinc-200">
                        Belum ada plugin terpasang
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                        Pasang paket plugin OpenCode, unggah file .ts/.js, atau tambahkan MCP server agar bisa dipakai di semua chat.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {plugins.map((item) => (
                        <div
                          key={`${item.kind}-${item.id}`}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-3.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                {item.label}
                              </span>
                              <span className="rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium uppercase text-zinc-500">
                                {item.kind}
                              </span>
                            </div>
                            {item.detail && (
                              <p className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                                {item.detail}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={saving}
                            aria-label={`Hapus plugin ${item.label}`}
                            onClick={() => void handleDeletePlugin(item)}
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
