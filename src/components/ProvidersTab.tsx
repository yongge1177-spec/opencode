import { useCallback, useEffect, useRef, useState } from 'react';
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
import { opencode, type ProviderListResponse } from '../lib/opencode';

interface ProvidersTabProps {
  providerData: ProviderListResponse | null;
  onProvidersUpdated: () => void;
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

interface ActiveOAuthFlow {
  provider: 'opencode' | 'github-copilot';
  url: string;
  code: string;
  instructions: string;
  attemptID?: string;
}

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

export function ProvidersTab({ providerData, onProvidersUpdated }: ProvidersTabProps) {
  const [consoleState, setConsoleState] = useState<ConsoleState | null>(null);
  const [opencodeConnected, setOpencodeConnected] = useState(false);

  const [copilotType, setCopilotType] = useState<'github.com' | 'enterprise'>('github.com');
  const [enterpriseUrl, setEnterpriseUrl] = useState('');

  const [oauthFlow, setOauthFlow] = useState<ActiveOAuthFlow | null>(null);
  const [oauthBusy, setOauthBusy] = useState(false);
  const [oauthMessage, setOauthMessage] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const [apiKeyProvider, setApiKeyProvider] = useState('google');
  const [apiKeyValue, setApiKeyValue] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState<string | null>(null);

  const pollTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadLoginStatus = useCallback(async () => {
    try {
      const [consoleRes, intRes] = await Promise.all([
        fetch('/api/opencode/experimental/console'),
        fetch('/api/opencode/api/integration/opencode'),
      ]);
      if (consoleRes.ok) {
        const cData = (await consoleRes.json()) as ConsoleState;
        setConsoleState(cData);
      }
      if (intRes.ok) {
        const iJson = (await intRes.json()) as { data?: IntegrationItem };
        const conns = iJson.data?.connections || [];
        setOpencodeConnected(conns.length > 0);
      }
    } catch {
      // ignore transient status fetch errors
    }
  }, []);

  useEffect(() => {
    void loadLoginStatus();
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearInterval(pollTimerRef.current);
      }
      abortRef.current?.abort();
    };
  }, [loadLoginStatus]);

  const cancelOngoingFlow = async () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    abortRef.current?.abort();
    abortRef.current = null;

    if (oauthFlow?.provider === 'opencode' && oauthFlow.attemptID) {
      try {
        await fetch(`/api/opencode/api/integration/attempt/${oauthFlow.attemptID}`, {
          method: 'DELETE',
        });
      } catch {
        // ignore cancel failure
      }
    }

    setOauthFlow(null);
    setOauthBusy(false);
  };

  const handleLoginOpenCodeConsole = async () => {
    await cancelOngoingFlow();
    setOauthBusy(true);
    setOauthError(null);
    setOauthMessage(null);

    try {
      const res = await fetch('/api/opencode/api/integration/opencode/connect/oauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ methodID: 'device', inputs: {} }),
      });

      const json = (await res.json()) as {
        data?: { attemptID: string; url: string; instructions?: string };
        message?: string;
      };

      if (!res.ok || !json.data?.attemptID || !json.data?.url) {
        throw new Error(json.message || 'Gagal memulai login OpenCode Console.');
      }

      const { attemptID, url, instructions = '' } = json.data;
      const code = extractDeviceCode(instructions, url);
      setOauthFlow({
        provider: 'opencode',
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
            setOauthMessage('Berhasil login OpenCode Console!');
            onProvidersUpdated();
            void loadLoginStatus();
          } else if (status === 'failed' || status === 'expired') {
            if (pollTimerRef.current !== null) {
              window.clearInterval(pollTimerRef.current);
              pollTimerRef.current = null;
            }
            setOauthFlow(null);
            setOauthBusy(false);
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
      setOauthError(err instanceof Error ? err.message : 'Gagal memulai login OpenCode Console.');
    }
  };

  const handleLoginCopilot = async () => {
    await cancelOngoingFlow();
    setOauthBusy(true);
    setOauthError(null);
    setOauthMessage(null);

    try {
      const inputs: Record<string, string> = { deploymentType: copilotType };
      if (copilotType === 'enterprise') {
        if (!enterpriseUrl.trim()) {
          throw new Error('Masukkan URL GitHub Enterprise terlebih dahulu.');
        }
        inputs.enterpriseUrl = enterpriseUrl.trim();
      }

      const authRes = await fetch('/api/opencode/provider/github-copilot/oauth/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 0, inputs }),
      });

      const authJson = (await authRes.json()) as {
        url?: string;
        instructions?: string;
        data?: { message?: string };
        message?: string;
      };

      if (!authRes.ok || !authJson.url) {
        throw new Error(authJson.data?.message || authJson.message || 'Gagal memulai login GitHub Copilot.');
      }

      const code = extractDeviceCode(authJson.instructions, authJson.url);
      setOauthFlow({
        provider: 'github-copilot',
        url: authJson.url,
        code,
        instructions: authJson.instructions || '',
      });

      const controller = new AbortController();
      abortRef.current = controller;

      const cbRes = await fetch('/api/opencode/provider/github-copilot/oauth/callback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method: 0 }),
        signal: controller.signal,
      });

      if (!cbRes.ok) {
        const errBody = await cbRes.text().catch(() => '');
        throw new Error(errBody || 'Autentikasi GitHub Copilot dibatalkan atau gagal.');
      }

      setOauthFlow(null);
      setOauthBusy(false);
      setOauthMessage('Berhasil login GitHub Copilot! Model Copilot sudah siap dipakai.');
      onProvidersUpdated();
      void loadLoginStatus();
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setOauthFlow(null);
      setOauthBusy(false);
      setOauthError(err instanceof Error ? err.message : 'Gagal login GitHub Copilot.');
    }
  };

  const handleDisconnectProvider = async (providerId: string) => {
    setOauthError(null);
    setOauthMessage(null);
    try {
      await fetch(`/api/opencode/auth/${providerId}`, { method: 'DELETE' });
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

  const copilotConnected = (providerData?.connected || []).includes('github-copilot');
  const isConsoleActive = opencodeConnected || Boolean(consoleState?.activeOrgName);

  const sortedProviders = [...(providerData?.all || [])].sort((a, b) => {
    const connectedSet = new Set(providerData?.connected || []);
    const aConn = connectedSet.has(a.id) ? 0 : 1;
    const bConn = connectedSet.has(b.id) ? 0 : 1;
    if (aConn !== bConn) return aConn - bConn;
    const priority = ['opencode', 'github-copilot', 'google', 'openai', 'anthropic'];
    const aIdx = priority.indexOf(a.id);
    const bIdx = priority.indexOf(b.id);
    if (aIdx !== -1 || bIdx !== -1) {
      if (aIdx === -1) return 1;
      if (bIdx === -1) return -1;
      return aIdx - bIdx;
    }
    return (a.name || a.id).localeCompare(b.name || b.id);
  });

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

      {/* Active Device Login Step Card */}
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
                <Loader2 className="h-4 w-4 animate-spin text-zinc-900 dark:text-white" />
                <h3 className="font-display text-sm font-semibold">
                  {oauthFlow.provider === 'opencode'
                    ? 'Login OpenCode Console'
                    : 'Login GitHub Copilot'}
                </h3>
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
              Buka halaman login di bawah, masuk dengan akunmu, lalu masukkan kode verifikasi berikut:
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
          </motion.div>
        )}
      </AnimatePresence>

      {/* OAuth Login Cards (OpenCode Console & GitHub Copilot) */}
      <div className="space-y-3">
        <div className="flex items-center gap-2 px-1">
          <ShieldCheck className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
          <h3 className="font-display text-sm font-semibold">Login Akun (Tanpa API Key)</h3>
        </div>

        {/* OpenCode Console Account */}
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <p className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  OpenCode Console
                </p>
                {isConsoleActive && (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    {consoleState?.activeOrgName ? consoleState.activeOrgName : 'Terhubung'}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Masuk dengan akun OpenCode Console (Zen / OpenCode Go) langsung lewat browser.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={oauthBusy}
              onClick={() => void handleLoginOpenCodeConsole()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50 active:scale-95 transition-transform"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{isConsoleActive ? 'Login Ulang Console' : 'Login OpenCode Console'}</span>
            </button>
            {isConsoleActive && (
              <button
                type="button"
                onClick={() => void handleDisconnectProvider('opencode')}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 text-xs font-medium text-zinc-700 dark:text-zinc-200"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Putuskan</span>
              </button>
            )}
          </div>
        </div>

        {/* GitHub Copilot Account */}
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-900/60 p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <p className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  GitHub Copilot
                </p>
                {copilotConnected && (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Terhubung
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                Gunakan langganan GitHub Copilot milikmu via OAuth Device Login.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(['github.com', 'enterprise'] as const).map((typeOpt) => {
              const active = copilotType === typeOpt;
              return (
                <motion.button
                  key={typeOpt}
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => setCopilotType(typeOpt)}
                  className={`relative min-h-[34px] rounded-full px-3 text-xs font-medium transition-colors ${
                    active
                      ? 'text-white dark:text-zinc-900'
                      : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="copilot-deploy-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-full bg-zinc-900 dark:bg-white"
                    />
                  )}
                  <span className="relative z-10">
                    {typeOpt === 'github.com' ? 'GitHub.com' : 'Enterprise'}
                  </span>
                </motion.button>
              );
            })}
          </div>

          <AnimatePresence>
            {copilotType === 'enterprise' && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.16 }}
                className="overflow-hidden"
              >
                <input
                  type="text"
                  value={enterpriseUrl}
                  onChange={(e) => setEnterpriseUrl(e.target.value)}
                  placeholder="company.ghe.com"
                  className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs"
                />
              </motion.div>
            )}
          </AnimatePresence>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={oauthBusy}
              onClick={() => void handleLoginCopilot()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-zinc-900 dark:bg-white px-4 text-xs font-semibold text-white dark:text-zinc-900 disabled:opacity-50 active:scale-95 transition-transform"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>{copilotConnected ? 'Login Ulang Copilot' : 'Login GitHub Copilot'}</span>
            </button>
            {copilotConnected && (
              <button
                type="button"
                onClick={() => void handleDisconnectProvider('github-copilot')}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3.5 text-xs font-medium text-zinc-700 dark:text-zinc-200"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Putuskan</span>
              </button>
            )}
          </div>
        </div>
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

        <div className="grid gap-2.5 sm:grid-cols-[140px_1fr]">
          <select
            value={apiKeyProvider}
            onChange={(e) => setApiKeyProvider(e.target.value)}
            className="h-11 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-sm"
          >
            <option value="google">Google Gemini</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="openrouter">OpenRouter</option>
            <option value="groq">Groq</option>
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
          {sortedProviders.slice(0, 12).map((prov, idx) => {
            const connected = (providerData?.connected || []).includes(prov.id);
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
                <div>
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    {prov.name || prov.id}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {modelCount} model
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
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
