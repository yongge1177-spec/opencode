import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  CheckCircle2,
  File,
  Folder,
  HardDrive,
  RefreshCw,
  Search,
  ShieldAlert,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import {
  getPhoneStorageStatus,
  isNativeAndroidPhone,
  listPhoneFiles,
  requestPhoneStoragePermission,
  uploadPhoneFileToWorkspace,
  type PhoneFileEntry,
  type StoragePermissionStatus,
} from '../lib/deviceBridge';

interface PhoneFilesModalProps {
  open: boolean;
  onClose: () => void;
  sessionDirectory: string | null;
  ensureSessionDirectory: () => Promise<string>;
  onFileImported: (info: {
    name: string;
    relativePath: string;
    mime: string;
    size: number;
    phonePath: string;
  }) => void;
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function PhoneFilesModal({
  open,
  onClose,
  sessionDirectory,
  ensureSessionDirectory,
  onFileImported,
}: PhoneFilesModalProps) {
  const [status, setStatus] = useState<StoragePermissionStatus | null>(null);
  const [currentDir, setCurrentDir] = useState('');
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<PhoneFileEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [importingPath, setImportingPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const isAndroid = isNativeAndroidPhone();

  const loadDirectory = useCallback(
    async (dirToLoad: string, searchQ: string) => {
      if (!isAndroid) return;
      setLoading(true);
      setError(null);
      try {
        const st = await getPhoneStorageStatus();
        setStatus(st);
        const res = await listPhoneFiles({
          dir: dirToLoad,
          query: searchQ.trim(),
          limit: 140,
          recursive: Boolean(searchQ.trim()),
        });
        setItems(res.items || []);
        setCurrentDir(res.relativeDir || '');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal membaca folder HP');
      } finally {
        setLoading(false);
      }
    },
    [isAndroid],
  );

  useEffect(() => {
    if (!open) return;
    if (isAndroid) {
      void loadDirectory(currentDir, query);
    } else {
      void getPhoneStorageStatus().then(setStatus).catch(() => {});
    }
  }, [open, isAndroid]);

  const handleGrantStorage = async () => {
    setError(null);
    try {
      const res = await requestPhoneStoragePermission();
      const nextSt = await getPhoneStorageStatus();
      setStatus(nextSt);
      if (res.granted || nextSt.granted) {
        void loadDirectory(currentDir, query);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal meminta izin akses file HP');
    }
  };

  const handleGoUp = () => {
    if (!currentDir) return;
    const parts = currentDir.split('/').filter(Boolean);
    parts.pop();
    const parent = parts.join('/');
    setQuery('');
    void loadDirectory(parent, '');
  };

  const handleImportFile = async (entry: PhoneFileEntry) => {
    if (entry.isDirectory || importingPath) return;
    setImportingPath(entry.path);
    setError(null);
    try {
      const dir = sessionDirectory || (await ensureSessionDirectory());
      const res = await uploadPhoneFileToWorkspace({
        phonePath: entry.path,
        sessionDir: dir,
        folder: 'phone-files',
      });
      if (res?.uploaded) {
        onFileImported({
          ...res.uploaded,
          phonePath: entry.path,
        });
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengambil file dari HP');
    } finally {
      setImportingPath(null);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4 backdrop-blur-xs"
          onClick={onClose}
        >
          <motion.div
            initial={{ y: 28, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 20, opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.18 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 px-4 py-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100">
                  <HardDrive className="h-4.5 w-4.5" />
                </div>
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    File Penyimpanan HP
                  </h3>
                  <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                    /{currentDir || 'storage/emulated/0'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {!isAndroid ? (
              <div className="p-6 text-center space-y-3">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                  <Smartphone className="h-6 w-6" />
                </div>
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  Buka dari APK Horus di Android untuk menjelajahi semua folder HP
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Saat aplikasi APK Horus terbuka di HP dan terhubung ke server yang sama, AI Agent juga bisa langsung membaca folder dan APK di HP kamu.
                </p>
              </div>
            ) : (
              <>
                <div className="border-b border-zinc-100 dark:border-zinc-800 px-4 py-2.5 space-y-2">
                  {status && !status.granted ? (
                    <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <div className="flex items-center gap-2 min-w-0">
                        <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
                        <span className="truncate font-medium">
                          Izinkan Akses Semua File agar AI bisa buka semua folder HP
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleGrantStorage()}
                        className="shrink-0 rounded-full bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                      >
                        Izinkan
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-emerald-700">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Akses Semua File HP Aktif
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadDirectory(currentDir, query)}
                        className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-800"
                      >
                        <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
                        Muat ulang
                      </button>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    {currentDir && (
                      <button
                        type="button"
                        onClick={handleGoUp}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200"
                        aria-label="Kembali ke folder sebelumnya"
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </button>
                    )}
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                      <input
                        type="text"
                        value={query}
                        onChange={(e) => {
                          const next = e.target.value;
                          setQuery(next);
                          void loadDirectory(currentDir, next);
                        }}
                        placeholder="Cari nama file di HP..."
                        className="h-9 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 pl-8 pr-3 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                      />
                    </div>
                  </div>
                </div>

                {error && (
                  <div className="mx-4 mt-2 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">
                    {error}
                  </div>
                )}

                <div className="flex-1 overflow-y-auto p-2 space-y-1">
                  {loading && items.length === 0 ? (
                    <div className="py-10 text-center text-xs text-zinc-400">
                      Memindai penyimpanan HP...
                    </div>
                  ) : items.length === 0 ? (
                    <div className="py-10 text-center text-xs text-zinc-400">
                      Folder kosong atau belum ada izin akses file.
                    </div>
                  ) : (
                    items.map((item) => {
                      const isImporting = importingPath === item.path;
                      return (
                        <button
                          key={item.path}
                          type="button"
                          disabled={Boolean(importingPath)}
                          onClick={() => {
                            if (item.isDirectory) {
                              setQuery('');
                              void loadDirectory(item.relativePath, '');
                            } else {
                              void handleImportFile(item);
                            }
                          }}
                          className="flex min-h-[46px] w-full items-center justify-between gap-2.5 rounded-2xl px-3 py-2 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800/80 transition-colors"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
                              {item.isDirectory ? (
                                <Folder className="h-4 w-4 text-amber-500" />
                              ) : (
                                <File className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                                {item.name}
                              </p>
                              <p className="truncate text-[10.5px] text-zinc-500 dark:text-zinc-400">
                                {item.isDirectory ? 'Folder' : formatSize(item.size)}
                              </p>
                            </div>
                          </div>
                          {!item.isDirectory && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-zinc-900 dark:bg-white px-2.5 py-1 text-[10.5px] font-semibold text-white dark:text-zinc-900">
                              <Upload className="h-3 w-3" />
                              {isImporting ? 'Mengirim...' : 'Lampirkan'}
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
