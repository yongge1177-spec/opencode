import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Bot,
  Check,
  Code2,
  Copy,
  FileUp,
  Loader2,
  LogIn,
  LogOut,
  Package,
  Plug,
  Plus,
  RotateCcw,
  Search,
  Server,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { PluginLogo } from './PluginLogo';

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

export interface OpenCodeCatalogPluginItem {
  id: string;
  name: string;
  category:
    | 'Design & Editing'
    | 'Backend & DB'
    | 'Code & Git'
    | 'Auth & Pay'
    | 'Infra & Deploy'
    | 'API & Testing';
  description: string;
  packages: string[];
  docsUrl: string;
  enabled: boolean;
  configured: boolean;
  oauthSupported?: boolean;
  oauthConnected?: boolean;
  oauthAccount?: string;
  configFields: Array<{
    key: string;
    label: string;
    placeholder: string;
    secret?: boolean;
    hasValue: boolean;
    maskedValue: string;
    value: string;
  }>;
}

interface ExtensionsSheetProps {
  open: boolean;
  initialTab: 'agents' | 'skills' | 'plugins';
  onClose: () => void;
  onUseSkill?: (skillName: string) => void;
  onUseAgent?: (agentName: string) => void;
  onUsePlugin?: (pluginId: string, pluginName: string) => void;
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
const PLUGIN_CATEGORIES = [
  'All',
  'Aktif',
  'Design & Editing',
  'Backend & DB',
  'Code & Git',
  'Auth & Pay',
  'Infra & Deploy',
  'API & Testing',
] as const;

export function ExtensionsSheet({
  open,
  initialTab,
  onClose,
  onUseSkill,
  onUseAgent,
  onUsePlugin,
  onCountsUpdated,
}: ExtensionsSheetProps) {
  const [tab, setTab] = useState<'agents' | 'skills' | 'plugins'>(initialTab);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [agents, setAgents] = useState<OpenCodeAgentItem[]>([]);
  const [skills, setSkills] = useState<OpenCodeSkillItem[]>([]);
  const [plugins, setPlugins] = useState<OpenCodePluginItem[]>([]);
  const [catalogPlugins, setCatalogPlugins] = useState<OpenCodeCatalogPluginItem[]>([]);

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

  // Add plugin & catalog state
  const [pluginSearch, setPluginSearch] = useState('');
  const [pluginCategory, setPluginCategory] = useState<(typeof PLUGIN_CATEGORIES)[number]>('All');
  const [editingConfigId, setEditingConfigId] = useState<string | null>(null);
  const [configDraft, setConfigDraft] = useState<Record<string, string>>({});
  const [oauthSetupHint, setOauthSetupHint] = useState<{
    pluginId: string;
    providerName: string;
    callbackUrl: string;
    requiredEnv: string[];
    dashboardUrl: string;
  } | null>(null);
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
      let nextCatalog: OpenCodeCatalogPluginItem[] = [];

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
          catalog?: OpenCodeCatalogPluginItem[];
        };
        nextPlugins = [...(data.plugins || []), ...(data.mcpServers || [])];
        nextCatalog = data.catalog || [];
        setPlugins(nextPlugins);
        setCatalogPlugins(nextCatalog);
      }
      onCountsUpdated?.({
        agents: nextAgents.length,
        skills: nextSkills.length,
        plugins: nextCatalog.filter((c) => c.enabled).length + nextPlugins.length,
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

  useEffect(() => {
    if (!open) return;
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      const data = event.data as { type?: string; provider?: string; error?: string } | null;
      if (data?.type === 'OAUTH_AUTH_SUCCESS') {
        setOauthSetupHint(null);
        setFeedback({ type: 'ok', text: `Akun ${data.provider || 'plugin'} berhasil login & terhubung!` });
        void loadAll();
      } else if (data?.type === 'OAUTH_AUTH_ERROR') {
        setFeedback({ type: 'err', text: data.error || 'Login OAuth gagal atau dibatalkan.' });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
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

  const filteredCatalogPlugins = useMemo(() => {
    const q = pluginSearch.trim().toLowerCase();
    return catalogPlugins.filter((p) => {
      if (pluginCategory === 'Aktif' && !p.enabled) return false;
      if (pluginCategory !== 'All' && pluginCategory !== 'Aktif' && p.category !== pluginCategory) return false;
      if (!q) return true;
      return (
        p.id.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.packages.some((pkg) => pkg.toLowerCase().includes(q))
      );
    });
  }, [catalogPlugins, pluginCategory, pluginSearch]);

  const activePluginsTotal = useMemo(
    () => catalogPlugins.filter((p) => p.enabled).length + plugins.length,
    [catalogPlugins, plugins],
  );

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

  const handleToggleCatalogPlugin = async (item: OpenCodeCatalogPluginItem, nextEnabled: boolean) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/opencode-ext/plugins/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, enabled: nextEnabled }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        catalog?: OpenCodeCatalogPluginItem[];
      };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Gagal memperbarui plugin');
      if (data.catalog) {
        setCatalogPlugins(data.catalog);
        onCountsUpdated?.({
          agents: agents.length,
          skills: skills.length,
          plugins: data.catalog.filter((c) => c.enabled).length + plugins.length,
        });
      }
      setFeedback({
        type: 'ok',
        text: nextEnabled ? `Plugin "${item.name}" diaktifkan.` : `Plugin "${item.name}" dinonaktifkan.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui plugin.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleOpenConfig = (item: OpenCodeCatalogPluginItem) => {
    setOauthSetupHint(null);
    if (editingConfigId === item.id) {
      setEditingConfigId(null);
      return;
    }
    const nextDraft: Record<string, string> = {};
    for (const f of item.configFields) {
      nextDraft[f.key] = f.value || '';
    }
    setConfigDraft(nextDraft);
    setEditingConfigId(item.id);
  };

  const handleSaveCatalogConfig = async (item: OpenCodeCatalogPluginItem) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/opencode-ext/plugins/catalog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, enabled: true, config: configDraft }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        catalog?: OpenCodeCatalogPluginItem[];
      };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Gagal menyimpan konfigurasi');
      if (data.catalog) {
        setCatalogPlugins(data.catalog);
        onCountsUpdated?.({
          agents: agents.length,
          skills: skills.length,
          plugins: data.catalog.filter((c) => c.enabled).length + plugins.length,
        });
      }
      setEditingConfigId(null);
      setFeedback({ type: 'ok', text: `Konfigurasi "${item.name}" tersimpan aman.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleOAuthLogin = async (item: OpenCodeCatalogPluginItem) => {
    setSaving(true);
    setFeedback(null);
    setOauthSetupHint(null);
    try {
      const params = new URLSearchParams({ origin: window.location.origin });
      const res = await fetch(`/api/oauth/${encodeURIComponent(item.id)}/url?${params.toString()}`);
      const data = (await res.json()) as {
        configured?: boolean;
        url?: string;
        providerName?: string;
        callbackUrl?: string;
        requiredEnv?: string[];
        dashboardUrl?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menyiapkan login OAuth.');
      }
      if (!data.configured || !data.url) {
        setEditingConfigId(item.id);
        setOauthSetupHint({
          pluginId: item.id,
          providerName: data.providerName || item.name,
          callbackUrl: data.callbackUrl || `${window.location.origin}/api/oauth/${item.id}/callback`,
          requiredEnv: data.requiredEnv || [],
          dashboardUrl: data.dashboardUrl || '',
        });
        return;
      }
      const popup = window.open(data.url, `oauth_${item.id}`, 'width=600,height=720');
      if (!popup) {
        setFeedback({ type: 'err', text: 'Popup diblokir browser. Izinkan popup untuk login.' });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memulai login OAuth.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleOAuthDisconnect = async (item: OpenCodeCatalogPluginItem) => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/oauth/${encodeURIComponent(item.id)}/disconnect`, {
        method: 'POST',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        catalog?: OpenCodeCatalogPluginItem[];
      };
      if (!res.ok || !data.ok) throw new Error('Gagal memutuskan koneksi akun.');
      if (data.catalog) {
        setCatalogPlugins(data.catalog);
      }
      setFeedback({ type: 'ok', text: `Koneksi akun ${item.name} diputus.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memutuskan koneksi.',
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
                {(
                  [
                    { id: 'agents', label: `Agents (${agents.length})`, icon: Bot },
                    { id: 'skills', label: `Skills (${skills.length})`, icon: Sparkles },
                    { id: 'plugins', label: `Plugin (${activePluginsTotal})`, icon: Plug },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tab === item.id;
                  return (
                    <motion.button
                      key={item.id}
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      onClick={() => {
                        setTab(item.id);
                        setFeedback(null);
                      }}
                      className={`relative inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors ${
                        active
                          ? 'text-zinc-900 dark:text-white'
                          : 'text-zinc-500 dark:text-zinc-400'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="extensions-tab-pill"
                          transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                          className="absolute inset-0 rounded-full bg-white dark:bg-zinc-800 shadow-xs"
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center gap-1.5">
                        <Icon className="h-3.5 w-3.5" />
                        <span>{item.label}</span>
                      </span>
                    </motion.button>
                  );
                })}
              </div>

              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={onClose}
                aria-label="Tutup"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors"
              >
                <X className="h-4.5 w-4.5" />
              </motion.button>
            </div>

            {/* Feedback Banner */}
            <AnimatePresence>
              {feedback && (
                <motion.div
                  initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                  animate={{ opacity: 1, height: 'auto', marginBottom: 8 }}
                  exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                  transition={{ duration: 0.18 }}
                  className="mx-4 overflow-hidden"
                >
                  <div
                    className={`flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium ${
                      feedback.type === 'ok'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {feedback.type === 'ok' && <Check className="h-3.5 w-3.5 shrink-0" />}
                    <span className="flex-1">{feedback.text}</span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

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
            <div className="flex-1 overflow-y-auto px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <AnimatePresence mode="wait" initial={false}>
                {tab === 'agents' && (
                  <motion.div
                    key="tab-agents"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          onClick={() => setShowAddAgent((p) => !p)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Buat Agent</span>
                        </motion.button>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          disabled={saving}
                          onClick={() => void handleResetAgents()}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-300"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reset 20</span>
                        </motion.button>
                      </div>
                      <span className="text-[11px] text-zinc-500">
                        Ketik <code className="font-mono">@nama</code> di chat
                      </span>
                    </div>

                    <AnimatePresence>
                      {showAddAgent && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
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
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.96 }}
                                disabled={saving || !agentName.trim() || !agentPrompt.trim()}
                                onClick={() => void handleSaveAgent()}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                              >
                                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                <span>Simpan Agent</span>
                              </motion.button>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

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
                        {AGENT_CATEGORIES.map((cat) => {
                          const active = agentCategory === cat;
                          return (
                            <motion.button
                              key={cat}
                              type="button"
                              whileTap={{ scale: 0.95 }}
                              onClick={() => setAgentCategory(cat)}
                              className={`relative min-h-[32px] shrink-0 rounded-full px-3 text-xs font-medium transition-colors ${
                                active
                                  ? 'text-white dark:text-zinc-900'
                                  : 'bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="ext-agent-cat"
                                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                                  className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-white"
                                />
                              )}
                              <span className="relative z-10">{cat}</span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Agents List */}
                    <div className="space-y-2">
                      {loading ? (
                        <div className="flex justify-center py-8 text-zinc-400">
                          <Loader2 className="h-5 w-5 animate-spin" />
                        </div>
                      ) : (
                        filteredAgents.map((agent, idx) => (
                          <motion.div
                            key={agent.name}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: Math.min(idx * 0.02, 0.16), duration: 0.18 }}
                            whileHover={{ y: -1 }}
                            className="flex items-start justify-between gap-3 rounded-2xl border border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-3.5 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700"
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
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.94 }}
                                  onClick={() => {
                                    onUseAgent(agent.name);
                                    onClose();
                                  }}
                                  className="min-h-[34px] rounded-full bg-zinc-900 dark:bg-white px-3 text-xs font-semibold text-white dark:text-zinc-900"
                                >
                                  Panggil
                                </motion.button>
                              )}
                              {!agent.builtin && (
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.9 }}
                                  disabled={saving}
                                  aria-label={`Hapus agent ${agent.name}`}
                                  onClick={() => void handleDeleteAgent(agent.name)}
                                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </motion.button>
                              )}
                            </div>
                          </motion.div>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}

                {tab === 'skills' && (
                  <motion.div
                    key="tab-skills"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-3"
                  >
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        onClick={() => setShowAddSkill((p) => !p)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Buat Skill</span>
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.95 }}
                        disabled={saving}
                        onClick={() => skillFileRef.current?.click()}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3.5 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                      >
                        <FileUp className="h-3.5 w-3.5" />
                        <span>Upload .md</span>
                      </motion.button>
                    </div>

                    <AnimatePresence>
                      {showAddSkill && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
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
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.96 }}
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
                              </motion.button>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div>
                      <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                        Tambah Cepat
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {STARTER_SKILLS.filter((tpl) => !skills.some((s) => s.name === tpl.name)).map((tpl) => (
                          <motion.button
                            key={tpl.name}
                            type="button"
                            whileTap={{ scale: 0.95 }}
                            disabled={saving}
                            onClick={() =>
                              void handleSaveSkill({
                                name: tpl.name,
                                description: tpl.description,
                                content: tpl.content,
                              })
                            }
                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200"
                          >
                            <Plus className="h-3 w-3 text-zinc-500" />
                            <span>{tpl.label}</span>
                          </motion.button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-2">
                      {loading ? (
                        <div className="flex justify-center py-8 text-zinc-400">
                          <Loader2 className="h-5 w-5 animate-spin" />
                        </div>
                      ) : (
                        skills.map((skill, idx) => (
                          <motion.div
                            key={skill.name}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: Math.min(idx * 0.02, 0.16), duration: 0.18 }}
                            whileHover={{ y: -1 }}
                            className="flex items-start justify-between gap-3 rounded-2xl border border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-3.5 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700"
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
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.94 }}
                                  onClick={() => {
                                    onUseSkill(skill.name);
                                    onClose();
                                  }}
                                  className="min-h-[34px] rounded-full bg-zinc-900 dark:bg-white px-3 text-xs font-semibold text-white dark:text-zinc-900"
                                >
                                  Pakai
                                </motion.button>
                              )}
                              {skill.custom && (
                                <motion.button
                                  type="button"
                                  whileTap={{ scale: 0.9 }}
                                  disabled={saving}
                                  aria-label={`Hapus skill ${skill.name}`}
                                  onClick={() => void handleDeleteSkill(skill.name)}
                                  className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </motion.button>
                              )}
                            </div>
                          </motion.div>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}

                {tab === 'plugins' && (
                  <motion.div
                    key="tab-plugins"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    className="space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          onClick={() => setShowAddPlugin((p) => !p)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Custom / MCP</span>
                        </motion.button>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.95 }}
                          disabled={saving}
                          onClick={() => pluginFileRef.current?.click()}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3.5 text-xs font-medium text-zinc-800 dark:text-zinc-200"
                        >
                          <FileUp className="h-3.5 w-3.5" />
                          <span>Upload .ts / .js</span>
                        </motion.button>
                      </div>
                    </div>

                    <AnimatePresence>
                      {showAddPlugin && (
                        <motion.div
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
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
                                    className={`relative flex flex-1 min-h-[32px] items-center justify-center gap-1.5 rounded-full text-[11.5px] font-semibold transition-colors ${
                                      active
                                        ? 'text-zinc-900 dark:text-white'
                                        : 'text-zinc-500'
                                    }`}
                                  >
                                    {active && (
                                      <motion.span
                                        layoutId="ext-plugin-kind"
                                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                                        className="absolute inset-0 rounded-full bg-white dark:bg-zinc-800 shadow-xs"
                                      />
                                    )}
                                    <span className="relative z-10 inline-flex items-center gap-1.5">
                                      <Icon className="h-3 w-3" />
                                      <span>{opt.label}</span>
                                    </span>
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
                                  {(['remote', 'local'] as const).map((t) => {
                                    const active = mcpType === t;
                                    return (
                                      <button
                                        key={t}
                                        type="button"
                                        onClick={() => setMcpType(t)}
                                        className={`relative flex-1 min-h-[34px] rounded-full text-xs font-medium transition-colors ${
                                          active
                                            ? 'text-white dark:text-zinc-900'
                                            : 'bg-white dark:bg-zinc-950 text-zinc-600'
                                        }`}
                                      >
                                        {active && (
                                          <motion.span
                                            layoutId="ext-mcp-type"
                                            transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                                            className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-white"
                                          />
                                        )}
                                        <span className="relative z-10">
                                          {t === 'remote' ? 'Remote URL' : 'Local Command'}
                                        </span>
                                      </button>
                                    );
                                  })}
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
                              <motion.button
                                type="button"
                                whileTap={{ scale: 0.96 }}
                                disabled={saving}
                                onClick={() => void handleSavePlugin()}
                                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                              >
                                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                <span>Pasang & Aktifkan</span>
                              </motion.button>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* Search + Category Pills for Backend Plugins */}
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                        <input
                          type="text"
                          value={pluginSearch}
                          onChange={(e) => setPluginSearch(e.target.value)}
                          placeholder="Cari plugin (GitHub, Supabase, Firebase, Redis, Stripe...)"
                          className="w-full rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F7F7F8] dark:bg-zinc-900 py-2.5 pl-10 pr-3.5 text-sm focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        {PLUGIN_CATEGORIES.map((cat) => {
                          const active = pluginCategory === cat;
                          return (
                            <motion.button
                              key={cat}
                              type="button"
                              whileTap={{ scale: 0.95 }}
                              onClick={() => setPluginCategory(cat)}
                              className={`relative min-h-[32px] shrink-0 rounded-full px-3 text-xs font-medium transition-colors ${
                                active
                                  ? 'text-white dark:text-zinc-900'
                                  : 'bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                              }`}
                            >
                              {active && (
                                <motion.span
                                  layoutId="ext-plugin-cat"
                                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                                  className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-white"
                                />
                              )}
                              <span className="relative z-10">{cat}</span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Curated Backend & Cloud Integrations */}
                    {loading ? (
                      <div className="flex justify-center py-8 text-zinc-400">
                        <Loader2 className="h-5 w-5 animate-spin" />
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {filteredCatalogPlugins.map((item, idx) => {
                          const isConfigOpen = editingConfigId === item.id;
                          return (
                            <motion.div
                              key={item.id}
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: Math.min(idx * 0.02, 0.16), duration: 0.18 }}
                              className="rounded-2xl border border-zinc-200/70 dark:border-zinc-800 bg-white dark:bg-zinc-900/50 p-3.5 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700"
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex min-w-0 flex-1 items-start gap-3">
                                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-zinc-200/70 dark:border-zinc-800 bg-[#F7F7F8] dark:bg-zinc-950">
                                    <PluginLogo id={item.id} className="h-5 w-5" />
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                        {item.name}
                                      </span>
                                      <span className="rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                                        {item.category}
                                      </span>
                                      {item.enabled && (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                          {item.oauthConnected
                                            ? `Login: ${item.oauthAccount || 'Tersambung'}`
                                            : item.configured
                                              ? 'Terkoneksi'
                                              : 'Aktif'}
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                                      {item.description}
                                    </p>
                                    {item.packages.length > 0 && (
                                      <p className="mt-1 truncate font-mono text-[10.5px] text-zinc-400">
                                        {item.packages.join(' · ')}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                <div className="flex shrink-0 flex-col items-end gap-1.5">
                                  <div className="flex items-center gap-1.5">
                                    {item.enabled ? (
                                      <>
                                        {onUsePlugin && (
                                          <motion.button
                                            type="button"
                                            whileTap={{ scale: 0.94 }}
                                            onClick={() => {
                                              onUsePlugin(item.id, item.name);
                                              onClose();
                                            }}
                                            className="min-h-[34px] rounded-full bg-zinc-900 dark:bg-white px-3 text-xs font-semibold text-white dark:text-zinc-900"
                                          >
                                            Pakai
                                          </motion.button>
                                        )}
                                        <motion.button
                                          type="button"
                                          whileTap={{ scale: 0.95 }}
                                          onClick={() => handleOpenConfig(item)}
                                          className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-all ${
                                            isConfigOpen || item.configured || item.oauthConnected
                                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                              : 'bg-[#F4F4F5] dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                                          }`}
                                        >
                                          <Settings2 className="h-3.5 w-3.5" />
                                          <span>{item.oauthConnected || item.configured ? 'Kelola' : 'Login / Config'}</span>
                                        </motion.button>
                                      </>
                                    ) : (
                                      <motion.button
                                        type="button"
                                        whileTap={{ scale: 0.94 }}
                                        disabled={saving}
                                        onClick={() => void handleToggleCatalogPlugin(item, true)}
                                        className="min-h-[34px] rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900"
                                      >
                                        Sambungkan
                                      </motion.button>
                                    )}
                                  </div>

                                  {item.enabled && (
                                    <button
                                      type="button"
                                      disabled={saving}
                                      onClick={() => void handleToggleCatalogPlugin(item, false)}
                                      className="text-[11px] font-medium text-zinc-400 hover:text-red-500"
                                    >
                                      Nonaktifkan
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Inline Credentials / OAuth Login Configuration */}
                              <AnimatePresence initial={false}>
                                {isConfigOpen && (item.configFields.length > 0 || item.oauthSupported) && (
                                  <motion.div
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: 'auto' }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                                    className="overflow-hidden"
                                  >
                                    <div className="mt-3 space-y-2.5 border-t border-zinc-100 dark:border-zinc-800 pt-3">
                                      {item.oauthSupported && (
                                        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FB] dark:bg-zinc-950 p-3 space-y-2">
                                          <div className="flex items-center justify-between gap-2">
                                            <div className="min-w-0">
                                              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                                {item.oauthConnected
                                                  ? `Terhubung ke ${item.name}`
                                                  : `Login Resmi ${item.name} (OAuth)`}
                                              </p>
                                              <p className="text-[11px] text-zinc-500 truncate">
                                                {item.oauthConnected
                                                  ? item.oauthAccount || 'Sesi aktif'
                                                  : `Masuk langsung ke akun ${item.name} lewat jendela popup resmi.`}
                                              </p>
                                            </div>
                                            {item.oauthConnected ? (
                                              <motion.button
                                                type="button"
                                                whileTap={{ scale: 0.95 }}
                                                disabled={saving}
                                                onClick={() => void handleOAuthDisconnect(item)}
                                                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 text-xs font-semibold text-red-600 dark:text-red-300"
                                              >
                                                <LogOut className="h-3.5 w-3.5" />
                                                <span>Putuskan</span>
                                              </motion.button>
                                            ) : (
                                              <motion.button
                                                type="button"
                                                whileTap={{ scale: 0.95 }}
                                                disabled={saving}
                                                onClick={() => void handleOAuthLogin(item)}
                                                className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900"
                                              >
                                                <LogIn className="h-3.5 w-3.5" />
                                                <span>Login {item.name}</span>
                                              </motion.button>
                                            )}
                                          </div>

                                          <AnimatePresence>
                                            {oauthSetupHint?.pluginId === item.id && (
                                              <motion.div
                                                initial={{ opacity: 0, height: 0 }}
                                                animate={{ opacity: 1, height: 'auto' }}
                                                exit={{ opacity: 0, height: 0 }}
                                                className="overflow-hidden"
                                              >
                                                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 space-y-1.5">
                                                  <p className="font-semibold">
                                                    Lengkapi Secrets OAuth di AI Studio agar tombol Login {oauthSetupHint.providerName} langsung terbuka:
                                                  </p>
                                                  <p className="font-mono text-[10.5px]">
                                                    {oauthSetupHint.requiredEnv.join(' & ')}
                                                  </p>
                                                  <div className="flex items-center gap-1.5">
                                                    <code className="flex-1 truncate rounded bg-white/80 dark:bg-zinc-900 px-2 py-1 font-mono text-[10px]">
                                                      {oauthSetupHint.callbackUrl}
                                                    </code>
                                                    <motion.button
                                                      type="button"
                                                      whileTap={{ scale: 0.94 }}
                                                      onClick={() => {
                                                        void navigator.clipboard.writeText(oauthSetupHint.callbackUrl);
                                                        setFeedback({ type: 'ok', text: 'Callback URL disalin!' });
                                                      }}
                                                      className="inline-flex items-center gap-1 rounded bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 px-2 py-1 text-[10px] font-medium"
                                                    >
                                                      <Copy className="h-3 w-3" />
                                                      Salin URL
                                                    </motion.button>
                                                  </div>
                                                </div>
                                              </motion.div>
                                            )}
                                          </AnimatePresence>
                                        </div>
                                      )}

                                      {item.configFields.map((field) => (
                                        <div key={field.key}>
                                          <label className="mb-1 flex items-center justify-between text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                                            <span>{field.label}</span>
                                            {field.hasValue && (
                                              <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                                                Tersimpan ({field.maskedValue})
                                              </span>
                                            )}
                                          </label>
                                          <input
                                            type={field.secret ? 'password' : 'text'}
                                            value={configDraft[field.key] ?? ''}
                                            onChange={(e) =>
                                              setConfigDraft((prev) => ({ ...prev, [field.key]: e.target.value }))
                                            }
                                            placeholder={
                                              field.hasValue && field.secret
                                                ? `Isi baru untuk ganti (${field.maskedValue})`
                                                : field.placeholder
                                            }
                                            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-[#F9F9FB] dark:bg-zinc-950 px-3 py-2 text-xs font-mono focus:outline-none"
                                          />
                                        </div>
                                      ))}
                                      <div className="flex justify-end gap-2 pt-1">
                                        <button
                                          type="button"
                                          onClick={() => setEditingConfigId(null)}
                                          className="min-h-[34px] rounded-full px-3 text-xs font-medium text-zinc-500"
                                        >
                                          Tutup
                                        </button>
                                        {item.configFields.length > 0 && (
                                          <motion.button
                                            type="button"
                                            whileTap={{ scale: 0.95 }}
                                            disabled={saving}
                                            onClick={() => void handleSaveCatalogConfig(item)}
                                            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900"
                                          >
                                            {saving && <Loader2 className="h-3 w-3 animate-spin" />}
                                            <span>Simpan Config</span>
                                          </motion.button>
                                        )}
                                      </div>
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </motion.div>
                          );
                        })}
                      </div>
                    )}

                    {/* Installed Custom Plugins & MCP Servers */}
                    {plugins.length > 0 && (
                      <div className="space-y-2 pt-2">
                        <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                          Custom Plugin & MCP Server ({plugins.length})
                        </p>
                        {plugins.map((item) => (
                          <motion.div
                            key={`${item.kind}-${item.id}`}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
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
                            <motion.button
                              type="button"
                              whileTap={{ scale: 0.9 }}
                              disabled={saving}
                              aria-label={`Hapus plugin ${item.label}`}
                              onClick={() => void handleDeletePlugin(item)}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </motion.button>
                          </motion.div>
                        ))}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
