import { useState, useCallback, useEffect } from 'react';
import { Play, Square, Send, RefreshCw, Terminal, CheckCircle2, AlertCircle, Clock, Server } from 'lucide-react';

interface ApiStudioTabProps {
  previewDirKey: string | null;
  sessionDirectory: string | null;
  onQuickRevision?: (prompt: string) => void;
}

interface ServerStatusResponse {
  running: boolean;
  port?: number;
  command?: string;
  logs?: string[];
  status?: string;
  error?: string;
}

export function ApiStudioTab({ previewDirKey, sessionDirectory }: ApiStudioTabProps) {
  const [serverStatus, setServerStatus] = useState<ServerStatusResponse>({ running: false });
  const [loadingServer, setLoadingServer] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);

  // API Tester state
  const [method, setMethod] = useState<'GET' | 'POST' | 'PUT' | 'DELETE'>('GET');
  const [endpoint, setEndpoint] = useState('/api/health');
  const [requestBody, setRequestBody] = useState('{\n  "name": "Horus Client"\n}');
  const [responseStatus, setResponseStatus] = useState<number | null>(null);
  const [responseTime, setResponseTime] = useState<number | null>(null);
  const [responseBody, setResponseBody] = useState<string>('');
  const [testingApi, setTestingApi] = useState(false);

  const fetchServerStatus = useCallback(async () => {
    if (!previewDirKey) return;
    try {
      const res = await fetch(`/api/workspace/app-status/${encodeURIComponent(previewDirKey)}`);
      if (res.ok) {
        const data = (await res.json()) as ServerStatusResponse;
        setServerStatus(data);
        if (Array.isArray(data.logs)) {
          setLogs(data.logs);
        }
      }
    } catch {
      // ignore
    }
  }, [previewDirKey]);

  useEffect(() => {
    void fetchServerStatus();
    const interval = setInterval(fetchServerStatus, 3000);
    return () => clearInterval(interval);
  }, [fetchServerStatus]);

  const handleStartServer = async () => {
    if (!previewDirKey || !sessionDirectory) return;
    setLoadingServer(true);
    try {
      const res = await fetch('/api/agent/run-app-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ directory: sessionDirectory }),
      });
      const data = (await res.json()) as { report?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal menjalankan server.');
      }
      await fetchServerStatus();
    } catch (err) {
      setLogs((prev) => [...prev, `[Error] ${err instanceof Error ? err.message : String(err)}`]);
    } finally {
      setLoadingServer(false);
    }
  };

  const handleStopServer = async () => {
    if (!previewDirKey) return;
    setLoadingServer(true);
    try {
      await fetch(`/api/workspace/app-stop/${encodeURIComponent(previewDirKey)}`, { method: 'POST' });
      setServerStatus({ running: false });
      setLogs((prev) => [...prev, '[Info] Server dihentikan.']);
    } finally {
      setLoadingServer(false);
    }
  };

  const handleSendTestRequest = async () => {
    if (!previewDirKey || !serverStatus.running) return;
    setTestingApi(true);
    setResponseStatus(null);
    setResponseBody('');
    const startTime = performance.now();

    try {
      const cleanPath = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
      const url = `/api/workspace/app-proxy/${encodeURIComponent(previewDirKey)}${cleanPath}`;
      const options: RequestInit = {
        method,
        headers: { 'Content-Type': 'application/json' },
      };
      if (['POST', 'PUT'].includes(method) && requestBody.trim()) {
        try {
          JSON.parse(requestBody);
          options.body = requestBody;
        } catch {
          throw new Error('Request Body harus berupa format JSON yang valid.');
        }
      }

      const res = await fetch(url, options);
      const elapsed = Math.round(performance.now() - startTime);
      setResponseTime(elapsed);
      setResponseStatus(res.status);

      const text = await res.text();
      try {
        const parsed = JSON.parse(text);
        setResponseBody(JSON.stringify(parsed, null, 2));
      } catch {
        setResponseBody(text);
      }
    } catch (err) {
      const elapsed = Math.round(performance.now() - startTime);
      setResponseTime(elapsed);
      setResponseStatus(500);
      setResponseBody(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }, null, 2));
    } finally {
      setTestingApi(false);
    }
  };

  if (!previewDirKey) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center">
        <Server className="h-12 w-12 text-zinc-400 mb-3" />
        <h3 className="font-display text-base font-semibold text-zinc-800 dark:text-zinc-200">
          Belum Ada Sesi Server Aktif
        </h3>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 max-w-xs">
          Buka atau buat chat baru terlebih dahulu untuk mulai membangun dan menguji server backend.
        </p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 max-w-full flex-col overflow-y-auto overflow-x-hidden bg-zinc-50 dark:bg-[#0B0F17] p-4 space-y-4">
      {/* Top Bar: Server Control Card */}
      <div className="min-w-0 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${serverStatus.running ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500'}`}>
              <Server className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display text-sm font-bold text-zinc-900 dark:text-zinc-100">
                  Backend Server Studio
                </h3>
                <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${serverStatus.running ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${serverStatus.running ? 'bg-emerald-500 animate-pulse' : 'bg-zinc-400'}`} />
                  {serverStatus.running ? `Running (Port ${serverStatus.port || 'Live'})` : 'Stopped'}
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 break-words [overflow-wrap:anywhere]">
                {serverStatus.command ? `Command: ${serverStatus.command}` : 'Kelola proses server Node.js / Python & uji API secara real-time'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchServerStatus()}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
              title="Refresh Status"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            {serverStatus.running ? (
              <button
                type="button"
                disabled={loadingServer}
                onClick={() => void handleStopServer()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-4 text-xs font-semibold text-white shadow-xs hover:bg-red-500 transition-colors disabled:opacity-50"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop Server</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={loadingServer}
                onClick={() => void handleStartServer()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-xs hover:bg-emerald-500 transition-colors disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>Start Server</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Middle: API Endpoint Tester */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="font-display text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
            API Endpoint Tester (REST Client)
          </h4>
          <span className="text-[11px] text-zinc-400">Proxied via /api/workspace/app-proxy</span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as any)}
            className="h-10 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800 px-3 text-xs font-bold text-zinc-800 dark:text-zinc-200 focus:outline-none"
          >
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="DELETE">DELETE</option>
          </select>

          <input
            type="text"
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            placeholder="/api/users or /health"
            className="h-10 flex-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800 px-3.5 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none"
          />

          <button
            type="button"
            disabled={!serverStatus.running || testingApi}
            onClick={() => void handleSendTestRequest()}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-xs font-semibold text-white shadow-xs hover:bg-blue-500 transition-colors disabled:opacity-50"
          >
            {testingApi ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>Kirim Request</span>
          </button>
        </div>

        {['POST', 'PUT'].includes(method) && (
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
              Request Body (JSON)
            </label>
            <textarea
              rows={3}
              value={requestBody}
              onChange={(e) => setRequestBody(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800 p-2.5 font-mono text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none"
            />
          </div>
        )}

        {/* Response Viewer */}
        {(responseStatus !== null || responseBody) && (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-zinc-500">Response:</span>
                {responseStatus !== null && (
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${responseStatus >= 200 && responseStatus < 300 ? 'bg-emerald-500/10 text-emerald-600' : 'bg-red-500/10 text-red-600'}`}>
                    {responseStatus >= 200 && responseStatus < 300 ? <CheckCircle2 className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />}
                    {responseStatus}
                  </span>
                )}
              </div>
              {responseTime !== null && (
                <div className="flex items-center gap-1 text-[11px] text-zinc-400">
                  <Clock className="h-3 w-3" />
                  <span>{responseTime} ms</span>
                </div>
              )}
            </div>
            <pre className="max-h-56 max-w-full overflow-auto rounded-lg bg-zinc-900 p-3 font-mono text-xs text-emerald-400 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
              {responseBody || '(Kosong)'}
            </pre>
          </div>
        )}
      </div>

      {/* Bottom: Live Server Logs */}
      <div className="flex-1 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-xs flex flex-col min-h-[220px]">
        <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-zinc-500" />
            <h4 className="font-display text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Live Server Console Logs
            </h4>
          </div>
          <button
            type="button"
            onClick={() => setLogs([])}
            className="text-[11px] font-medium text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
          >
            Clear Logs
          </button>
        </div>
        <div className="mt-3 flex-1 overflow-y-auto rounded-xl bg-zinc-950 p-3 font-mono text-[11px] text-zinc-300 space-y-1 max-h-64">
          {logs.length === 0 ? (
            <p className="text-zinc-600 italic">Belum ada log server. Klik "Start Server" untuk memulai.</p>
          ) : (
            logs.map((l, i) => (
              <div key={i} className="break-all [overflow-wrap:anywhere]">
                <span className="text-zinc-600 mr-2">{i + 1}</span>
                {l}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
