import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { opencode, type ProviderListResponse } from '../lib/opencode';
import { BrandLogo, detectProviderBrand } from './BrandLogo';

interface ProvidersTabProps {
  providerData: ProviderListResponse | null;
  onProvidersUpdated: () => void;
  googleUser?: User | null;
  onGoogleLogin?: () => void;
  onGoogleLogout?: () => void;
}

interface ConsoleState {
  consoleManagedProviders: string[];
  activeOrgName?: string;
  switchableOrgCount: number;
}

interface IntegrationItem {
  id: string;
  name: string;
  connections?: Array<{ id?: string; label?: string; methodID?: string }>;
}

interface AuthPromptSpec {
  type: 'text' | 'select';
  key: string;
  message: string;
  placeholder?: string;
  options?: Array<{ label: string; value: string; hint?: string }>;
  when?: { key: string; op: 'eq' | 'neq'; value: string };
}

interface ProviderAuthMethodSpec {
  type: 'oauth' | 'api';
  label: string;
  prompts?: AuthPromptSpec[];
}

type ProviderAuthMap = Record<string, ProviderAuthMethodSpec[]>;

interface ActiveOAuthFlow {
  provider: string;
  title: string;
  methodIndex: number;
  methodType: 'auto' | 'code';
  url: string;
  code: string;
  instructions: string;
  attemptID?: string;
}

interface OAuthCardMeta {
  id: string;
  title: string;
  subtitle: string;
}

interface AntigravityStatusSummary {
  signedIn: boolean | null;
  oauthConnected?: boolean;
  activeEmail?: string | null;
  accountCount?: number;
  quotaSummary?: {
    geminiFlashPct: number | null;
    geminiProPct: number | null;
    claudePct: number | null;
    resetTime?: string;
  } | null;
  availableModels?: string[];
}

const CURATED_OAUTH_PROVIDERS: OAuthCardMeta[] = [
  {
    id: 'opencode',
    title: 'OpenCode Console',
    subtitle: 'Masuk dengan akun OpenCode Console (Zen / OpenCode Go) langsung lewat browser.',
  },
  {
    id: 'antigravity',
    title: 'Google Antigravity',
    subtitle: 'Masuk via OAuth open-source (opencode-antigravity-auth) dengan kode otorisasi. Jatah akun Google-mu dipakai untuk Horus Float & OpenCode.',
  },
  {
    id: 'openai',
    title: 'ChatGPT Pro / Plus',
    subtitle: 'Pakai kuota langganan ChatGPT Plus atau Pro milikmu tanpa API key.',
  },
  {
    id: 'github-copilot',
    title: 'GitHub Copilot',
    subtitle: 'Gunakan langganan GitHub Copilot (GitHub.com atau Enterprise) via OAuth.',
  },
  {
    id: 'poe',
    title: 'Poe',
    subtitle: 'Login akun Poe untuk akses ratusan model populer lewat langganan Poe.',
  },
  {
    id: 'xai',
    title: 'xAI / SuperGrok',
    subtitle: 'Hubungkan akun SuperGrok Subscription untuk memakai keluarga model Grok.',
  },
  {
    id: 'gitlab',
    title: 'GitLab Duo',
    subtitle: 'Masuk dengan akun GitLab.com atau instance GitLab self-hosted milikmu.',
  },
  {
    id: 'digitalocean',
    title: 'DigitalOcean',
    subtitle: 'Login dengan akun DigitalOcean GenAI untuk akses model cloud tanpa API key.',
  },
  {
    id: 'snowflake-cortex',
    title: 'Snowflake Cortex',
    subtitle: 'Masuk via External Browser SSO menggunakan Snowflake Account Identifier.',
  },
];

function extractDeviceCode(instructions?: string, url?: string): string {
  if (instructions) {
    const match = instructions.match(/([A-Z0-9]{4,}-[A-Z0-9]{4,})/i);
    if (match?.[1]) return match[1].toUpperCase();
  }
  if (url) {
    try {
      const parsed = new URL(url);
      const fromQuery = parsed.searchParams.get('user_code');
      if (fromQuery) return fromQuery;
    } catch {
      // ignore invalid URL
    }
  }
  return '';
}

function shouldShowPrompt(prompt: AuthPromptSpec, values: Record<string, string>): boolean {
  if (!prompt.when) return true;
  const targetVal = values[prompt.when.key] ?? '';
  if (prompt.when.op === 'eq') return targetVal === prompt.when.value;
  if (prompt.when.op === 'neq') return targetVal !== prompt.when.value;
  return true;
}

export function ProvidersTab({
  providerData,
  onProvidersUpdated,
  googleUser,
  onGoogleLogin,
  onGoogleLogout,
}: ProvidersTabProps) {
  const [consoleState, setConsoleState] = useState<ConsoleState | null>(null);
  const [opencodeConnected, setOpencodeConnected] = useState(false);
  const [antigravityStatus, setAntigravityStatus] = useState<AntigravityStatusSummary | null>(null);
  const [authMap, setAuthMap] = useState<ProviderAuthMap>({});

  // Per-provider selected OAuth method index & form inputs
  const [selectedMethodMap, setSelectedMethodMap] = useState<Record<string, number>>({
    openai: 1, // Default to headless device code for iframe/remote compatibility
  });
  const [promptValuesMap, setPromptValuesMap] = useState<Record<string, Record<string, string>>>({
    'github-copilot': { deploymentType: 'github.com', enterpriseUrl: '' },
    gitlab: { instanceUrl: 'https://gitlab.com' },
    'snowflake-cortex': { account: '', role: '' },
  });

  const [oauthFlow, setOauthFlow] = useState<ActiveOAuthFlow | null>(null);
  const [manualCodeInput, setManualCodeInput] = useState('');
  const [oauthBusy, setOauthBusy] = useState(false);
  const [busyProviderId, setBusyProviderId] = useState<string | null>(null);
  const [oauthMessage, setOauthMessage] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [apiKeyProvider, setApiKeyProvider] = useState('google');
  const [apiKeyValue, setApiKeyValue] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadLoginStatus = useCallback((checkAntigravityQuota = false, retryCount = 0) => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    // Fetch each status source independently so slow/external calls (e.g. /experimental/console)
    // never block Antigravity, OAuth method specs (/provider/auth), or OpenCode connection status.
    void (async () => {
      try {
        const agRes = await fetch(`/api/antigravity/status${checkAntigravityQuota ? '?check=1' : ''}`, {
          signal: AbortSignal.timeout(8000),
        });
        if (agRes.ok) {
          const agData = (await agRes.json()) as AntigravityStatusSummary;
          setAntigravityStatus(agData);
        }
      } catch {
        // ignore transient error
      }
    })();

    void (async () => {
      let needRetry = false;
      try {
        const authRes = await fetch('/api/opencode/provider/auth', {
          signal: AbortSignal.timeout(10000),
        });
        if (authRes.ok) {
          const aData = (await authRes.json()) as ProviderAuthMap;
          setAuthMap(aData || {});
        } else if (authRes.status === 503) {
          needRetry = true;
        }
      } catch {
        needRetry = true;
      }

      if (needRetry && retryCount < 4) {
        retryTimerRef.current = window.setTimeout(() => {
          onProvidersUpdated();
          loadLoginStatus(false, retryCount + 1);
        }, 2000);
      }
    })();

    void (async () => {
      try {
        const intRes = await fetch('/api/opencode/api/integration/opencode', {
          signal: AbortSignal.timeout(8000),
        });
        if (intRes.ok) {
          const iJson = (await intRes.json()) as { data?: IntegrationItem };
          const conns = iJson.data?.connections || [];
          setOpencodeConnected(conns.length > 0);
        }
      } catch {
        // ignore transient error
      }
    })();

    void (async () => {
      try {
        const consoleRes = await fetch('/api/opencode/experimental/console', {
          signal: AbortSignal.timeout(10000),
        });
        if (consoleRes.ok) {
          const cData = (await consoleRes.json()) as ConsoleState;
          setConsoleState(cData);
        }
      } catch {
        // ignore transient error
      }
    })();
  }, [onProvidersUpdated]);

  useEffect(() => {
    loadLoginStatus();
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
      }
      abortRef.current?.abort();
    };
  }, [loadLoginStatus]);

  const cancelOngoingFlow = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    abortRef.current?.abort();
    abortRef.current = null;

    if (oauthFlow?.provider === 'opencode' && oauthFlow.attemptID) {
      void fetch(`/api/opencode/api/integration/attempt/${oauthFlow.attemptID}`, {
        method: 'DELETE',
      }).catch(() => {});
    } else if (oauthFlow?.provider === 'antigravity') {
      void fetch('/api/antigravity/login/cancel', { method: 'POST' }).catch(() => {});
    }

    setOauthFlow(null);
    setManualCodeInput('');
    setOauthBusy(false);
    setBusyProviderId(null);
  };

  const handleLoginAntigravity = async () => {
    cancelOngoingFlow();
    setOauthBusy(true);
    setBusyProviderId('antigravity');
    setOauthError(null);
    setOauthMessage(null);
    setManualCodeInput('');

    try {
      const res = await fetch('/api/antigravity/login/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(20000),
      });
      const json = (await res.json()) as {
        url?: string;
        instructions?: string;
        error?: string;
      };
      if (!res.ok || !json.url) {
        throw new Error(json.error || 'Gagal memulai login Google Antigravity.');
      }
      setOauthFlow({
        provider: 'antigravity',
        title: 'Login Google Antigravity',
        methodIndex: 0,
        methodType: 'code',
        url: json.url,
        code: '',
        instructions:
          json.instructions ||
          'Buka halaman login Google, pilih akunmu, lalu klik Copy kode otorisasi di halaman Google Antigravity dan tempel di bawah.',
      });
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : 'Gagal memulai login Antigravity.');
    } finally {
      setOauthBusy(false);
      setBusyProviderId(null);
    }
  };

  const handleLoginOpenCodeConsole = async () => {
    cancelOngoingFlow();
    setOauthBusy(true);
    setBusyProviderId('opencode');
    setOauthError(null);
    setOauthMessage(null);

    try {
      let res = await fetch('/api/opencode/api/integration/opencode/connect/oauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ methodID: 'device', inputs: {} }),
        signal: AbortSignal.timeout(20000),
      });
      if (res.status === 500 || res.status === 503) {
        await new Promise((r) => setTimeout(r, 1200));
        res = await fetch('/api/opencode/api/integration/opencode/connect/oauth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ methodID: 'device', inputs: {} }),
          signal: AbortSignal.timeout(20000),
        });
      }

      const json = (await res.json()) as {
        data?: { attemptID: string; url: string; instructions?: string };
        message?: string;
        error?: string;
      };

      if (!res.ok || !json.data?.attemptID || !json.data?.url) {
        throw new Error(json.message || json.error || 'Gagal memulai login OpenCode Console.');
      }

      const { attemptID, url, instructions = '' } = json.data;
      const code = extractDeviceCode(instructions, url);
      setBusyProviderId(null);
      setOauthFlow({
        provider: 'opencode',
        title: 'Login OpenCode Console',
        methodIndex: 0,
        methodType: 'auto',
        url,
        code,
        instructions,
        attemptID,
      });

      const controller = new AbortController();
      abortRef.current = controller;

      pollTimerRef.current = window.setInterval(async () => {
        if (controller.signal.aborted) return;
        try {
          const pollRes = await fetch(`/api/opencode/api/integration/attempt/${attemptID}`, {
            signal: controller.signal,
          });
          if (!pollRes.ok) return;
          const pollJson = (await pollRes.json()) as {
            data?: { status: 'pending' | 'complete' | 'failed' | 'expired'; message?: string };
          };
          const status = pollJson.data?.status;

          if (status === 'complete') {
            if (pollTimerRef.current !== null) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            setOauthFlow(null);
            setOauthBusy(false);
            setBusyProviderId(null);
            setOauthMessage('Berhasil login OpenCode Console!');
            onProvidersUpdated();
            loadLoginStatus();
          } else if (status === 'failed' || status === 'expired') {
            if (pollTimerRef.current !== null) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            setOauthFlow(null);
            setOauthBusy(false);
            setBusyProviderId(null);
            setOauthError(
              pollJson.data?.message ||
                (status === 'expired'
                  ? 'Kode login OpenCode Console kedaluwarsa, silakan coba lagi.'
                  : 'Login OpenCode Console gagal.'),
            );
          }
        } catch {
          // ignore single poll error
        }
      }, 2200);
    } catch (err) {
      setOauthBusy(false);
      setBusyProviderId(null);
      setOauthError(err instanceof Error ? err.message : 'Gagal memulai login OpenCode Console.');
    }
  };

  const handleStartGenericOAuth = async (meta: OAuthCardMeta) => {
    cancelOngoingFlow();
    setOauthBusy(true);
    setBusyProviderId(meta.id);
    setOauthError(null);
    setOauthMessage(null);
    setManualCodeInput('');

    try {
      const methods = authMap[meta.id] || [];
      const oauthEntries = methods
        .map((m, index) => ({ ...m, index }))
        .filter((m) => m.type === 'oauth');

      const fallbackMethodIdx = meta.id === 'openai' ? 1 : 0;
      const chosenIdx =
        selectedMethodMap[meta.id] !== undefined
          ? selectedMethodMap[meta.id]
          : (oauthEntries[0]?.index ?? fallbackMethodIdx);

      const activeMethod = methods[chosenIdx];
      const rawInputs = promptValuesMap[meta.id] || {};
      const inputs: Record<string, string> = {};

      if (activeMethod?.prompts?.length) {
        for (const prompt of activeMethod.prompts) {
          if (!shouldShowPrompt(prompt, rawInputs)) continue;
          const val = (rawInputs[prompt.key] || '').trim();
          const isOptional = /optional|opsional/i.test(prompt.message);
          if (!val && !isOptional) {
            if (prompt.type === 'select' && prompt.options?.[0]) {
              inputs[prompt.key] = prompt.options[0].value;
            } else if (prompt.key === 'instanceUrl') {
              inputs[prompt.key] = 'https://gitlab.com';
            } else {
              throw new Error(`Isi "${prompt.message}" untuk ${meta.title} terlebih dahulu.`);
            }
          } else if (val) {
            inputs[prompt.key] = val;
          }
        }
      } else if (meta.id === 'github-copilot') {
        const depType = rawInputs.deploymentType || 'github.com';
        inputs.deploymentType = depType;
        if (depType === 'enterprise') {
          if (!(rawInputs.enterpriseUrl || '').trim()) {
            throw new Error('Masukkan URL GitHub Enterprise terlebih dahulu.');
          }
          inputs.enterpriseUrl = rawInputs.enterpriseUrl.trim();
        }
      }

      let authRes = await fetch(`/api/opencode/provider/${encodeURIComponent(meta.id)}/oauth/authorize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          method: chosenIdx,
          ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (authRes.status === 500 || authRes.status === 503) {
        await new Promise((r) => setTimeout(r, 1200));
        authRes = await fetch(`/api/opencode/provider/${encodeURIComponent(meta.id)}/oauth/authorize`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            method: chosenIdx,
            ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
          }),
          signal: AbortSignal.timeout(20000),
        });
      }

      const authJson = (await authRes.json()) as {
        url?: string;
        method?: 'auto' | 'code';
        instructions?: string;
        data?: { message?: string };
        message?: string;
        error?: string;
      };

      if (!authRes.ok || !authJson.url) {
        throw new Error(
          authJson.data?.message || authJson.message || authJson.error || `Gagal memulai login ${meta.title}.`,
        );
      }

      const flowMethodType: 'auto' | 'code' = authJson.method === 'code' ? 'code' : 'auto';
      const code = extractDeviceCode(authJson.instructions, authJson.url);

      setBusyProviderId(null);
      setOauthFlow({
        provider: meta.id,
        title: `Login ${meta.title}`,
        methodIndex: chosenIdx,
        methodType: flowMethodType,
        url: authJson.url,
        code,
        instructions: authJson.instructions || '',
      });

      if (flowMethodType === 'code') {
        // User opens URL, logs in, and submits authorization code / callback URL manually
        setOauthBusy(false);
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;

      const cbRes = await fetch(`/api/opencode/provider/${encodeURIComponent(meta.id)}/oauth/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: chosenIdx }),
        signal: controller.signal,
      });

      if (!cbRes.ok) {
        const errBody = await cbRes.text().catch(() => '');
        throw new Error(errBody || `Autentikasi ${meta.title} dibatalkan atau gagal.`);
      }

      setOauthFlow(null);
      setOauthBusy(false);
      setOauthMessage(`Berhasil login ${meta.title}! Model dari ${meta.title} sudah siap dipakai.`);
      onProvidersUpdated();
      loadLoginStatus();
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setOauthFlow(null);
      setOauthBusy(false);
      setBusyProviderId(null);
      setOauthError(err instanceof Error ? err.message : `Gagal login ${meta.title}.`);
    }
  };

  const handleSubmitManualOAuthCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oauthFlow || !manualCodeInput.trim()) return;

    setOauthBusy(true);
    setOauthError(null);
    try {
      if (oauthFlow.provider === 'antigravity') {
        const res = await fetch('/api/antigravity/login/code', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: manualCodeInput.trim() }),
        });
        const data = (await res.json()) as { ok?: boolean; email?: string; error?: string };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Kode otorisasi Antigravity tidak valid atau kedaluwarsa.');
        }
        setOauthFlow(null);
        setManualCodeInput('');
        setOauthBusy(false);
        setOauthMessage(
          `Berhasil login Google Antigravity${data.email ? ` (${data.email})` : ''}! Jatah Antigravity siap dipakai di Horus Float & OpenCode.`,
        );
        onProvidersUpdated();
        void loadLoginStatus(false);
        return;
      }

      const cbRes = await fetch(
        `/api/opencode/provider/${encodeURIComponent(oauthFlow.provider)}/oauth/callback`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            method: oauthFlow.methodIndex,
            code: manualCodeInput.trim(),
          }),
        },
      );

      if (!cbRes.ok) {
        const errBody = await cbRes.text().catch(() => '');
        throw new Error(errBody || 'Kode otorisasi tidak valid atau kedaluwarsa.');
      }

      const title = oauthFlow.title.replace(/^Login\s+/i, '');
      setOauthFlow(null);
      setManualCodeInput('');
      setOauthBusy(false);
      setOauthMessage(`Berhasil login ${title}! Model dari ${title} sudah siap dipakai.`);
      onProvidersUpdated();
      void loadLoginStatus();
    } catch (err) {
      setOauthBusy(false);
      setOauthError(err instanceof Error ? err.message : 'Gagal memverifikasi kode login.');
    }
  };

  const handleDisconnectProvider = async (providerId: string) => {
    setOauthError(null);
    setOauthMessage(null);
    try {
      if (providerId === 'antigravity') {
        await fetch('/api/antigravity/auth', { method: 'DELETE' });
        onProvidersUpdated();
        void loadLoginStatus(false);
        setOauthMessage('Sesi Google Antigravity berhasil diputuskan.');
        return;
      }
      await fetch(`/api/opencode/auth/${encodeURIComponent(providerId)}`, { method: 'DELETE' });
      onProvidersUpdated();
      void loadLoginStatus();
      setOauthMessage(`Sesi ${providerId} berhasil diputuskan.`);
    } catch {
      setOauthError(`Gagal memutuskan ${providerId}.`);
    }
  };

  const handleSaveProviderKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiKeyValue.trim()) return;
    setSavingKey(true);
    setKeyFeedback(null);
    try {
      await opencode.auth.set({
        path: { id: apiKeyProvider },
        body: { type: 'api', key: apiKeyValue.trim() },
      });
      setApiKeyValue('');
      setKeyFeedback(`API key untuk ${apiKeyProvider} berhasil disimpan.`);
      onProvidersUpdated();
    } catch (err) {
      setKeyFeedback(err instanceof Error ? err.message : 'Gagal menyimpan API key.');
    } finally {
      setSavingKey(false);
    }
  };

  const handleCopyCode = (code: string) => {
    if (!code) return;
    void navigator.clipboard.writeText(code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const providerById = useMemo(() => {
    const map = new Map<string, (NonNullable<ProviderListResponse['all']>[number])>();
    for (const p of providerData?.all || []) {
      map.set(p.id, p);
    }
    return map;
  }, [providerData]);

  const connectedSet = useMemo(
    () => new Set(providerData?.connected || []),
    [providerData?.connected],
  );
  const isConsoleActive = opencodeConnected || Boolean(consoleState?.activeOrgName);

  // Merge curated OAuth cards + any extra OAuth providers discovered dynamically from /provider/auth
  const oauthCards = useMemo(() => {
    const seen = new Set(CURATED_OAUTH_PROVIDERS.map((c) => c.id));
    const extras: OAuthCardMeta[] = [];
    for (const [provId, methods] of Object.entries(authMap)) {
      if (seen.has(provId)) continue;
      if (!Array.isArray(methods) || !methods.some((m) => m.type === 'oauth')) continue;
      const info = providerById.get(provId);
      extras.push({
        id: provId,
        title: info?.name || provId,
        subtitle: `Masuk dengan akun ${info?.name || provId} via OAuth tanpa API key.`,
      });
    }
    return [...CURATED_OAUTH_PROVIDERS, ...extras];
  }, [authMap, providerById]);

  const sortedProviders = useMemo(() => {
    return [...(providerData?.all || [])].sort((a, b) => {
      const aConn = connectedSet.has(a.id) ? 0 : 1;
      const bConn = connectedSet.has(b.id) ? 0 : 1;
      if (aConn !== bConn) return aConn - bConn;
      const priority = [
        'pollinations',
        'opencode',
        'openai',
        'github-copilot',
        'poe',
        'xai',
        'gitlab',
        'digitalocean',
        'snowflake-cortex',
        'google',
        'anthropic',
      ];
      const aIdx = priority.indexOf(a.id);
      const bIdx = priority.indexOf(b.id);
      if (aIdx !== -1 || bIdx !== -1) {
        if (aIdx === -1) return 1;
        if (bIdx === -1) return -1;
        return aIdx - bIdx;
      }
      return (a.name || a.id).localeCompare(b.name || b.id);
    });
  }, [providerData?.all, connectedSet]);

  const visibleProviders = useMemo(() => {
    const connectedOnes = sortedProviders.filter((p) => connectedSet.has(p.id));
    const others = sortedProviders.filter((p) => !connectedSet.has(p.id)).slice(0, 12);
    return [...connectedOnes, ...others];
  }, [sortedProviders, connectedSet]);

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      {/* Feedback Banners */}
      <AnimatePresence>
        {oauthMessage && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-300"
          >
            {oauthMessage}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {oauthError && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            className="rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
          >
            {oauthError}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active OAuth Step Card (Supports both Device-Auto and Manual-Code OAuth) */}
      <AnimatePresence>
        {oauthFlow && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="rounded-3xl border border-zinc-900/15 dark:border-zinc-700 bg-[#F4F4F5] dark:bg-zinc-900 p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {oauthBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin text-zinc-900 dark:text-white" />
                ) : (
                  <BrandLogo brand={detectProviderBrand(oauthFlow.provider)} className="h-4 w-4" />
                )}
                <h3 className="font-display text-sm font-semibold">{oauthFlow.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => void cancelOngoingFlow()}
                className="rounded-full px-2.5 py-1 text-xs font-medium text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
              >
                Batal
              </button>
            </div>

            <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
              {oauthFlow.instructions ||
                (oauthFlow.methodType === 'code'
                  ? 'Buka halaman login di bawah, masuk dengan akunmu, lalu tempel kode atau URL callback-nya di kolom bawah.'
                  : 'Buka halaman login di bawah, masuk dengan akunmu, lalu masukkan kode verifikasi berikut:')}
            </p>

            {oauthFlow.code && (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-white dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800 px-4 py-3">
                <span className="font-mono text-lg font-bold tracking-widest text-zinc-900 dark:text-white select-all">
                  {oauthFlow.code}
                </span>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={() => handleCopyCode(oauthFlow.code)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-3 text-xs font-semibold text-zinc-800 dark:text-zinc-100"
                >
                  {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCode ? 'Disalin' : 'Salin'}
                </motion.button>
              </div>
            )}

            <motion.a
              whileTap={{ scale: 0.98 }}
              href={oauthFlow.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900"
            >
              <span>Buka Halaman Login</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </motion.a>

            {oauthFlow.methodType === 'code' && (
              <form onSubmit={handleSubmitManualOAuthCode} className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={manualCodeInput}
                  onChange={(e) => setManualCodeInput(e.target.value)}
                  placeholder="Tempel kode otorisasi / URL callback..."
                  className="h-10 flex-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs"
                />
                <button
                  type="submit"
                  disabled={oauthBusy || !manualCodeInput.trim()}
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
                >
                  {oauthBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>Konfirmasi</span>
                </button>
              </form>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* All Account-Login (OAuth) Providers */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
            <h3 className="font-display text-sm font-semibold">Login Akun (Tanpa API Key)</h3>
          </div>
          <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2.5 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
            {oauthCards.length} provider
          </span>
        </div>

        {oauthCards.map((card) => {
          const isOpenCode = card.id === 'opencode';
          const isAntigravity = card.id === 'antigravity';
          const isConnected = isAntigravity
            ? Boolean(antigravityStatus?.oauthConnected || antigravityStatus?.signedIn)
            : isOpenCode
              ? isConsoleActive
              : connectedSet.has(card.id);
          const providerInfo = providerById.get(card.id);
          const modelCount = isAntigravity
            ? Math.max(4, antigravityStatus?.availableModels?.length || 0)
            : Object.keys(providerInfo?.models || {}).length;
          const brand = detectProviderBrand(card.id);

          const methods = authMap[card.id] || [];
          const oauthMethods = methods
            .map((m, index) => ({ ...m, index }))
            .filter((m) => m.type === 'oauth');

          const activeMethodIdx =
            selectedMethodMap[card.id] !== undefined
              ? selectedMethodMap[card.id]
              : card.id === 'openai' && oauthMethods.length > 1
                ? 1
                : (oauthMethods[0]?.index ?? 0);

          const activeMethodSpec = methods[activeMethodIdx];
          const cardPromptValues = promptValuesMap[card.id] || {};
          const promptsToRender: AuthPromptSpec[] = activeMethodSpec?.prompts?.length
            ? activeMethodSpec.prompts
            : card.id === 'github-copilot'
              ? [
                  {
                    type: 'select',
                    key: 'deploymentType',
                    message: 'Deployment GitHub',
                    options: [
                      { label: 'GitHub.com', value: 'github.com' },
                      { label: 'Enterprise', value: 'enterprise' },
                    ],
                  },
                  {
                    type: 'text',
                    key: 'enterpriseUrl',
                    message: 'URL GitHub Enterprise',
                    placeholder: 'company.ghe.com',
                    when: { key: 'deploymentType', op: 'eq', value: 'enterprise' },
                  },
                ]
              : [];

          return (
            <div
              key={card.id}
              className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
                    <BrandLogo brand={brand} className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {card.title}
                      </p>
                      {isConnected && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {isAntigravity
                            ? `Terhubung${antigravityStatus?.activeEmail ? ` (${antigravityStatus.activeEmail})` : ''}`
                            : isOpenCode && consoleState?.activeOrgName
                              ? consoleState.activeOrgName
                              : 'Terhubung'}
                        </span>
                      )}
                      {modelCount > 0 && (
                        <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                          · {isAntigravity ? `${modelCount} model (OAuth)` : `${modelCount} model`}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                      {card.subtitle}
                    </p>
                  </div>
                </div>
              </div>

              {isAntigravity && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="rounded-md bg-blue-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                    opencode-antigravity-auth
                  </span>
                  {antigravityStatus?.quotaSummary?.geminiFlashPct != null && (
                    <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                      Flash {antigravityStatus.quotaSummary.geminiFlashPct}%
                    </span>
                  )}
                  {antigravityStatus?.quotaSummary?.geminiProPct != null && (
                    <span className="rounded-md bg-zinc-200/70 dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                      Pro {antigravityStatus.quotaSummary.geminiProPct}%
                    </span>
                  )}
                  {antigravityStatus?.quotaSummary?.claudePct != null && (
                    <span className="rounded-md bg-zinc-200/70 dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                      Claude {antigravityStatus.quotaSummary.claudePct}%
                    </span>
                  )}
                  <span className="text-zinc-500 dark:text-zinc-400 text-[11px]">
                    OAuth Kode Otorisasi · Horus Float
                  </span>
                </div>
              )}

              {/* Multiple OAuth method selector (e.g., ChatGPT Pro/Plus Headless vs Browser) */}
              {!isOpenCode && oauthMethods.length > 1 && (
                <div className="flex flex-wrap items-center gap-2">
                  {oauthMethods.map((m) => {
                    const active = activeMethodIdx === m.index;
                    const shortLabel = m.label
                      .replace(/^ChatGPT Pro\/Plus\s*/i, '')
                      .replace(/[()]/g, '')
                      .trim();
                    const displayLabel =
                      card.id === 'openai' && shortLabel.toLowerCase() === 'headless'
                        ? 'Kode Perangkat (Disarankan)'
                        : shortLabel || m.label;

                    return (
                      <button
                        key={`${card.id}-method-${m.index}`}
                        type="button"
                        onClick={() =>
                          setSelectedMethodMap((prev) => ({ ...prev, [card.id]: m.index }))
                        }
                        className={`min-h-[34px] rounded-full px-3 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                            : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {displayLabel}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Provider-specific OAuth Prompts (GitHub Enterprise, GitLab URL, Snowflake Account/Role) */}
              {!isOpenCode && promptsToRender.length > 0 && (
                <div className="space-y-2">
                  {promptsToRender.map((prompt) => {
                    if (!shouldShowPrompt(prompt, cardPromptValues)) return null;
                    const val = cardPromptValues[prompt.key] ?? '';

                    if (prompt.type === 'select' && prompt.options) {
                      return (
                        <div key={prompt.key} className="flex flex-wrap items-center gap-2">
                          {prompt.options.map((opt) => {
                            const active = (val || prompt.options?.[0]?.value) === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  setPromptValuesMap((prev) => ({
                                    ...prev,
                                    [card.id]: { ...(prev[card.id] || {}), [prompt.key]: opt.value },
                                  }))
                                }
                                className={`min-h-[34px] rounded-full px-3 text-xs font-medium transition-colors ${
                                  active
                                    ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900'
                                    : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      );
                    }

                    return (
                      <div key={prompt.key} className="space-y-1">
                        <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          {prompt.message}
                        </label>
                        <input
                          type="text"
                          value={val}
                          onChange={(e) =>
                            setPromptValuesMap((prev) => ({
                              ...prev,
                              [card.id]: { ...(prev[card.id] || {}), [prompt.key]: e.target.value },
                            }))
                          }
                          placeholder={prompt.placeholder || prompt.message}
                          className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs"
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={oauthBusy}
                  onClick={() => {
                    if (isAntigravity) {
                      void handleLoginAntigravity();
                    } else if (isOpenCode) {
                      void handleLoginOpenCodeConsole();
                    } else {
                      void handleStartGenericOAuth(card);
                    }
                  }}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50 active:scale-95 transition-transform"
                >
                  {busyProviderId === card.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  ) : isAntigravity ? (
                    <BrandLogo brand="antigravity" className="h-4 w-4 shrink-0" />
                  ) : (
                    <LogIn className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {busyProviderId === card.id
                      ? 'Menyiapkan login...'
                      : isAntigravity
                        ? isConnected
                          ? 'Tambah / Login Ulang Antigravity'
                          : 'Login Google Antigravity'
                        : isConnected
                          ? `Login Ulang ${card.title}`
                          : `Login ${card.title}`}
                  </span>
                </button>
                {isConnected && isAntigravity && (
                  <button
                    type="button"
                    disabled={oauthBusy}
                    onClick={() => loadLoginStatus(true)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
                  >
                    <span>Cek Kuota</span>
                  </button>
                )}
                {isConnected && (
                  <button
                    type="button"
                    onClick={() => void handleDisconnectProvider(card.id)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-red-50 dark:hover:bg-red-950/20 hover:text-red-600 transition-colors"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>Putuskan</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Optional API Key Section */}
      <form
        onSubmit={handleSaveProviderKey}
        className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-3"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
          <h3 className="font-display text-sm font-semibold">API Key (Opsional)</h3>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-[150px_1fr]">
          <select
            value={apiKeyProvider}
            onChange={(e) => setApiKeyProvider(e.target.value)}
            className="h-11 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-sm"
          >
            {[
              { id: 'google', label: 'Google Gemini' },
              { id: 'openai', label: 'OpenAI' },
              { id: 'anthropic', label: 'Anthropic' },
              { id: 'openrouter', label: 'OpenRouter' },
              { id: 'groq', label: 'Groq' },
              { id: 'deepseek', label: 'DeepSeek' },
              { id: 'xai', label: 'xAI Grok' },
              { id: 'mistral', label: 'Mistral' },
              { id: 'poe', label: 'Poe' },
              { id: 'pollinations', label: 'Pollinations AI' },
              ...sortedProviders
                .filter(
                  (p) =>
                    ![
                      'google',
                      'openai',
                      'anthropic',
                      'openrouter',
                      'groq',
                      'deepseek',
                      'xai',
                      'mistral',
                      'poe',
                      'pollinations',
                    ].includes(p.id),
                )
                .map((p) => ({ id: p.id, label: p.name || p.id })),
            ].map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <input
            type="password"
            value={apiKeyValue}
            onChange={(e) => setApiKeyValue(e.target.value)}
            placeholder="Tempel API key..."
            className="h-11 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-sm"
          />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-emerald-600 dark:text-emerald-400">
            {keyFeedback || ''}
          </span>
          <button
            type="submit"
            disabled={savingKey || !apiKeyValue.trim()}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-40"
          >
            {savingKey && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Simpan Key
          </button>
        </div>
      </form>

      {/* Connected & Available Providers List */}
      <div className="space-y-2 pb-4">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-zinc-400 px-1">
          Provider Tersedia
        </h4>
        <div className="space-y-1.5">
          {visibleProviders.map((prov, idx) => {
            const connected = connectedSet.has(prov.id);
            const modelCount = Object.keys(prov.models || {}).length;
            return (
              <motion.div
                key={prov.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(idx * 0.02, 0.16), duration: 0.18 }}
                whileHover={{ x: 2 }}
                className="flex items-center justify-between rounded-2xl border border-zinc-200/70 dark:border-zinc-800 px-3.5 py-2.5 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandLogo brand={detectProviderBrand(prov.id)} className="h-4 w-4 shrink-0" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {prov.name || prov.id}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {modelCount} model
                    </p>
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                    connected
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'
                  }`}
                >
                  {connected ? 'Connected' : 'Ready'}
                </span>
              </motion.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
