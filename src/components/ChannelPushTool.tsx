import { useMemo, useState } from 'react';
import {
  BadgeCheck,
  Check,
  ExternalLink,
  Loader2,
  Radio,
  Search,
  UserPlus,
  X,
} from 'lucide-react';

interface FoundChannel {
  code: string;
  inviteUrl: string;
  jid: string;
  name: string;
  description: string;
  subscribersCount: number;
  verified: boolean;
  alreadyFollowed: boolean;
}

interface FollowResult {
  input: string;
  jid?: string;
  name?: string;
  status: 'followed' | 'already' | 'failed';
  error?: string;
}

const COUNT_PRESETS = [3, 5, 10, 15, 20];
const DELAY_PRESETS = [2, 3, 5, 10];

function isSafeHttps(url?: string | null): boolean {
  if (!url) return false;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function ChannelPushTool({
  isConnected,
  onOpenWhatsAppLink,
}: {
  isConnected: boolean;
  onOpenWhatsAppLink?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [countInput, setCountInput] = useState('5');
  const [delaySec, setDelaySec] = useState(2);
  const [searching, setSearching] = useState(false);
  const [following, setFollowing] = useState(false);
  const [found, setFound] = useState<FoundChannel[]>([]);
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [results, setResults] = useState<FollowResult[]>([]);
  const [rawLinksFound, setRawLinksFound] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const count = useMemo(() => {
    const n = Math.floor(Number(countInput) || 5);
    return Math.max(1, Math.min(25, n));
  }, [countInput]);

  const directLinks = useMemo(() => {
    const matches = query.match(/whatsapp\.com\/channel\/[A-Za-z0-9_-]{16,40}/gi) || [];
    return Array.from(new Set(matches.map((m) => `https://${m.replace(/^https?:\/\//i, '')}`)));
  }, [query]);

  const toggleCode = (code: string) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code],
    );
  };

  const handleDiscover = async () => {
    setError(null);
    setNotice(null);
    setResults([]);
    if (!isConnected) {
      setError('Hubungkan WhatsApp dulu untuk mencari dan memverifikasi saluran.');
      return;
    }
    setSearching(true);
    try {
      const res = await fetch('/api/whatsapp/channels/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: query.trim(), count }),
      });
      const data = (await res.json()) as {
        channels?: FoundChannel[];
        rawLinksFound?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Gagal mencari saluran WhatsApp.');
      const list = data.channels || [];
      setFound(list);
      setRawLinksFound(typeof data.rawLinksFound === 'number' ? data.rawLinksFound : null);
      const selectable = list.filter((ch) => !ch.alreadyFollowed).map((ch) => ch.code);
      setSelectedCodes(selectable.length > 0 ? selectable : list.map((ch) => ch.code));
      if (list.length === 0) {
        setNotice('Belum ada saluran aktif yang cocok. Coba kata kunci lain atau tempel langsung link salurannya.');
      } else {
        setNotice(`Menemukan ${list.length} saluran aktif yang siap diikuti.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencari saluran WhatsApp.');
    } finally {
      setSearching(false);
    }
  };

  const handleFollowBatch = async (inputs: string[]) => {
    setError(null);
    setNotice(null);
    if (!isConnected) {
      setError('Hubungkan WhatsApp terlebih dahulu.');
      return;
    }
    if (inputs.length === 0) {
      setError('Pilih minimal 1 saluran untuk diikuti.');
      return;
    }
    setFollowing(true);
    try {
      const res = await fetch('/api/whatsapp/channels/follow-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inputs: inputs.slice(0, 25),
          delayMs: delaySec * 1000,
        }),
      });
      const data = (await res.json()) as {
        results?: FollowResult[];
        followedCount?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Gagal mengikuti saluran.');
      const list = data.results || [];
      setResults(list);
      const followedJids = new Set(
        list.filter((r) => r.status === 'followed' || r.status === 'already').map((r) => r.jid),
      );
      setFound((prev) =>
        prev.map((ch) => (followedJids.has(ch.jid) ? { ...ch, alreadyFollowed: true } : ch)),
      );
      const alreadyCount = list.filter((r) => r.status === 'already').length;
      const failedCount = list.filter((r) => r.status === 'failed').length;
      setNotice(
        `Selesai: ${data.followedCount || 0} berhasil diikuti${alreadyCount ? `, ${alreadyCount} sudah diikuti` : ''}${failedCount ? `, ${failedCount} gagal` : ''}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengikuti saluran.');
    } finally {
      setFollowing(false);
    }
  };

  const resultByJid = useMemo(() => {
    const map = new Map<string, FollowResult>();
    for (const r of results) {
      if (r.jid) map.set(r.jid, r);
      map.set(r.input, r);
    }
    return map;
  }, [results]);

  return (
    <div className="space-y-4 min-w-0 max-w-full overflow-x-hidden">
      {error && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
          <span className="min-w-0 break-words">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Tutup error">
            <X className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <span className="min-w-0 break-words">{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Tutup pesan">
            <X className="h-3.5 w-3.5 shrink-0" />
          </button>
        </div>
      )}

      {!isConnected && (
        <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-200">
          <span>Hubungkan WhatsApp dulu agar bisa mencari dan mengikuti saluran secara otomatis.</span>
          {onOpenWhatsAppLink && (
            <button
              type="button"
              onClick={onOpenWhatsAppLink}
              className="rounded-lg bg-zinc-900 dark:bg-white px-3 py-1.5 text-[11px] font-semibold text-white dark:text-zinc-900"
            >
              Hubungkan WA
            </button>
          )}
        </div>
      )}

      {/* Pencarian & Pengaturan Push Saluran */}
      <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-4 min-w-0">
        <div className="flex items-center gap-2">
          <Radio className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-xs font-semibold">Push Saluran WhatsApp</h3>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
            Topik pencarian atau tempel langsung link saluran (bisa banyak sekaligus)
          </label>
          <textarea
            rows={2}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Kosongkan untuk acak, isi topik (misal: addon minecraft), atau tempel link whatsapp.com/channel/..."
            className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-zinc-400 resize-y"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5 min-w-0">
            <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
              Jumlah Saluran (1–25)
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {COUNT_PRESETS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCountInput(String(n))}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-colors ${
                    count === n
                      ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {n}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={25}
                value={countInput}
                onChange={(e) => setCountInput(e.target.value)}
                className="w-16 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-transparent px-2.5 py-1.5 text-xs font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-zinc-400"
                aria-label="Jumlah saluran custom"
              />
            </div>
          </div>

          <div className="space-y-1.5 min-w-0">
            <label className="text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
              Jeda Aman Antar Follow
            </label>
            <div className="flex flex-wrap gap-1.5">
              {DELAY_PRESETS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setDelaySec(sec)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold border transition-colors ${
                    delaySec === sec
                      ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {sec}d
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            onClick={() => void handleDiscover()}
            disabled={searching || following || !isConnected}
            className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90 disabled:opacity-45"
          >
            {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            <span>{searching ? 'Mencari saluran…' : `Cari ${count} Saluran`}</span>
          </button>

          {directLinks.length > 0 && (
            <button
              type="button"
              onClick={() => void handleFollowBatch(directLinks)}
              disabled={searching || following || !isConnected}
              className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45"
            >
              {following ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
              <span>Langsung Follow ({directLinks.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Daftar Saluran Terverifikasi */}
      {found.length > 0 && (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <p className="text-xs font-semibold">Saluran Ditemukan ({found.length})</p>
              {rawLinksFound !== null && rawLinksFound > found.length && (
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Diverifikasi dari {rawLinksFound} kandidat link publik.
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSelectedCodes(
                    selectedCodes.length === found.length ? [] : found.map((c) => c.code),
                  )
                }
                className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:underline"
              >
                {selectedCodes.length === found.length ? 'Lepas semua' : 'Pilih semua'}
              </button>
            </div>
          </div>

          <div className="grid gap-2">
            {found.map((ch) => {
              const checked = selectedCodes.includes(ch.code);
              const res = resultByJid.get(ch.jid) || resultByJid.get(ch.inviteUrl) || resultByJid.get(ch.code);
              return (
                <div
                  key={ch.jid}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 transition-colors min-w-0 ${
                    checked
                      ? 'border-zinc-900 dark:border-white bg-zinc-900/5 dark:bg-white/10'
                      : 'border-zinc-200 dark:border-zinc-800 bg-[#F9F9FA] dark:bg-zinc-800/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleCode(ch.code)}
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                      checked
                        ? 'border-zinc-900 bg-zinc-900 text-white dark:border-white dark:bg-white dark:text-zinc-900'
                        : 'border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                    }`}
                    aria-label={`Pilih ${ch.name}`}
                  >
                    {checked && <Check className="h-3.5 w-3.5" />}
                  </button>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1 min-w-0">
                      <p className="text-xs font-semibold truncate">{ch.name}</p>
                      {ch.verified && (
                        <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {ch.subscribersCount.toLocaleString('id-ID')} pengikut
                      {ch.alreadyFollowed && !res ? ' · Sudah diikuti' : ''}
                    </p>
                    {ch.description && (
                      <p className="text-[11px] text-zinc-600 dark:text-zinc-300 line-clamp-2 break-words">
                        {ch.description}
                      </p>
                    )}
                    {res && (
                      <p
                        className={`text-[11px] font-medium pt-0.5 ${
                          res.status === 'followed'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : res.status === 'already'
                              ? 'text-sky-600 dark:text-sky-400'
                              : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {res.status === 'followed'
                          ? 'Berhasil diikuti'
                          : res.status === 'already'
                            ? 'Sudah diikuti sebelumnya'
                            : res.error || 'Gagal mengikuti'}
                      </p>
                    )}
                  </div>

                  {isSafeHttps(ch.inviteUrl) && (
                    <a
                      href={ch.inviteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 rounded-lg border border-zinc-200 dark:border-zinc-700 p-1.5 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700"
                      title="Buka saluran"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void handleFollowBatch(selectedCodes)}
            disabled={following || selectedCodes.length === 0 || !isConnected}
            className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-45"
          >
            {following ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
            <span>
              {following
                ? 'Sedang mengikuti saluran…'
                : `Ikuti ${selectedCodes.length} Saluran Terpilih`}
            </span>
          </button>
        </div>
      )}

      {/* Ringkasan Hasil Langsung Follow Link */}
      {found.length === 0 && results.length > 0 && (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 p-4 space-y-2 min-w-0">
          <p className="text-xs font-semibold">Hasil Follow Saluran</p>
          <div className="space-y-1.5">
            {results.map((r, i) => (
              <div
                key={`${r.input}-${i}`}
                className="flex items-start justify-between gap-2 rounded-xl bg-[#F9F9FA] dark:bg-zinc-800/40 px-3 py-2 text-xs"
              >
                <span className="min-w-0 truncate font-medium">{r.name || r.input}</span>
                <span
                  className={`shrink-0 text-[11px] font-semibold ${
                    r.status === 'followed'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : r.status === 'already'
                        ? 'text-sky-600 dark:text-sky-400'
                        : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {r.status === 'followed'
                    ? 'Berhasil'
                    : r.status === 'already'
                      ? 'Sudah diikuti'
                      : r.error || 'Gagal'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
