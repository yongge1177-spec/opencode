import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  ArrowLeft,
  Check,
  Code2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FolderCheck,
  Layers,
  LayoutTemplate,
  Package,
  RotateCcw,
  Server,
  SlidersHorizontal,
  UserCheck,
} from 'lucide-react';
import { downloadUrlToDownloads } from '../lib/nativeDownloads';

interface AcodeConnectModalProps {
  open: boolean;
  onClose: () => void;
}

const PUBLIC_HORUS_URL = 'https://horus-1.ai.studio';

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

const sectionVariants = {
  hidden: { opacity: 0, y: 18 },
  visible: (delayIndex: number) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.45,
      delay: delayIndex * 0.06,
      ease: EASE_OUT_EXPO,
    },
  }),
};

const FEATURES = [
  {
    icon: LayoutTemplate,
    title: 'Full-Tab Agentic IDE',
    description:
      'Buka tab penuh Horus AI Agent berdampingan dengan file kode Anda di Acode, lengkap dengan navigasi sesi dan pemilihan folder workspace.',
  },
  {
    icon: SlidersHorizontal,
    title: 'Panel Model & Mode Animasi Bawah',
    description:
      'Bottom sheet interaktif yang muncul halus dari bawah untuk memilih Horus ULTRA, LITE, MAX, atau ANALYST serta mode Build, Ask, dan Plan.',
  },
  {
    icon: Cpu,
    title: 'Proses Berpikir & Progres Real-Time',
    description:
      'Menampilkan blok Thinking Process yang bisa dilipat beserta timeline langkah pengerjaan AI secara langsung saat menulis kode.',
  },
  {
    icon: FileCode2,
    title: 'Konteks Workspace @ & Perintah /',
    description:
      'Pindai isi project Acode secara otomatis agar Anda dapat melampirkan file lewat @ atau menjalankan perintah cepat /map, /review, /fix, dan /new.',
  },
  {
    icon: FolderCheck,
    title: 'Apply & Apply All ke Storage Acode',
    description:
      'Terapkan perubahan satu atau banyak file sekaligus langsung ke penyimpanan proyek Android Anda melalui fsOperation dalam satu ketukan.',
  },
  {
    icon: Server,
    title: 'Koneksi Server Otomatis & Stabil',
    description:
      'Sudah dikonfigurasi otomatis mengarah ke horus-1.ai.studio dengan fallback polling langsung serta dukungan URL server lokal seperti Termux.',
  },
];

const INSTALL_STEPS = [
  {
    step: '01',
    title: 'Buka Pengaturan Plugin di Acode',
    description:
      'Jalankan aplikasi Acode di Android, buka menu samping kiri, masuk ke Pengaturan (Settings), lalu pilih menu Plugin (Plugins).',
  },
  {
    step: '02',
    title: 'Pasang File ZIP atau Tempel URL Plugin',
    description:
      'Ketuk tombol + di kanan atas. Pilih Pasang dari file (Local) untuk memilih horus-acode-plugin.zip dari folder Download, atau gunakan Pasang dari URL (Remote).',
  },
  {
    step: '03',
    title: 'Mulai Sesi Koding di Sidebar Horus AI',
    description:
      'Ketuk ikon Horus AI di panel sidebar Acode, pilih Spin up new session untuk membuka tab penuh Agent, lalu ketik @ untuk menyertakan file workspace.',
  },
];

export function AcodeConnectModal({ open, onClose }: AcodeConnectModalProps) {
  const initialServer =
    typeof window !== 'undefined' && !/ais-dev-.*\.run\.app/i.test(window.location.origin)
      ? window.location.origin
      : PUBLIC_HORUS_URL;

  const [serverUrl, setServerUrl] = useState(initialServer);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedServer, setCopiedServer] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [pingStatus, setPingStatus] = useState<'idle' | 'checking' | 'ok' | 'fail'>('idle');
  const [pingMs, setPingMs] = useState<number | null>(null);

  const cleanServerUrl = serverUrl.trim().replace(/\/$/, '') || PUBLIC_HORUS_URL;
  const originBase = typeof window !== 'undefined' ? window.location.origin : PUBLIC_HORUS_URL;
  const pluginDownloadUrl = `${originBase}/api/acode/horus-plugin.zip?server=${encodeURIComponent(cleanServerUrl)}`;

  const copyToClipboard = async (text: string, isServer = false) => {
    try {
      await navigator.clipboard.writeText(text);
      if (isServer) {
        setCopiedServer(true);
        setTimeout(() => setCopiedServer(false), 2000);
      } else {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
      }
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadPlugin = async () => {
    setDownloading(true);
    try {
      await downloadUrlToDownloads(pluginDownloadUrl, 'horus-acode-plugin.zip');
    } catch {
      // handled inside download helper
    } finally {
      setDownloading(false);
    }
  };

  const testPing = async () => {
    setPingStatus('checking');
    const start = performance.now();
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        setPingMs(Math.round(performance.now() - start));
        setPingStatus('ok');
      } else {
        setPingStatus('fail');
      }
    } catch {
      setPingStatus('fail');
    }
  };

  useEffect(() => {
    if (!open) return;
    void testPing();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="acode-fullscreen-view"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
          className="fixed inset-0 z-50 overflow-y-auto bg-white text-zinc-950"
          role="dialog"
          aria-modal="true"
          aria-label="Koneksi Acode Android"
        >
          {/* Sticky Top Bar - Pure White */}
          <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur-md">
            <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4 sm:px-8">
              <button
                type="button"
                onClick={onClose}
                className="flex min-h-[44px] items-center gap-2 rounded-xl pr-3 text-sm font-semibold text-zinc-900 transition-colors hover:text-zinc-600"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-200 bg-white">
                  <ArrowLeft className="h-4 w-4" />
                </span>
                <span>Kembali</span>
              </button>

              <span className="font-display text-sm font-bold tracking-tight text-zinc-950 sm:text-base">
                Koneksi Acode
              </span>

              <motion.button
                whileTap={{ scale: 0.97 }}
                type="button"
                disabled={downloading}
                onClick={() => void handleDownloadPlugin()}
                className="flex min-h-[40px] items-center gap-2 rounded-xl bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-zinc-800 disabled:opacity-60 sm:px-4"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{downloading ? 'Mengunduh...' : 'Unduh ZIP'}</span>
              </motion.button>
            </div>
          </header>

          {/* Main Full-Screen Content */}
          <main className="mx-auto max-w-5xl bg-white px-4 pb-20 pt-6 sm:px-8 sm:pt-8">
            {/* Real Icon + Single-Line Title Hero (No Banner) */}
            <motion.section
              custom={0}
              initial="hidden"
              animate="visible"
              variants={sectionVariants}
              className="rounded-3xl border border-zinc-200 bg-white p-5 sm:p-7"
            >
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-4 sm:gap-5">
                  <motion.div
                    initial={{ scale: 0.9, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ duration: 0.4, ease: EASE_OUT_EXPO }}
                    className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-zinc-200 bg-white p-1.5 sm:h-20 sm:w-20 sm:rounded-3xl sm:p-2"
                  >
                    <img
                      src="/assets/acode-plugin-icon.png"
                      alt="Icon Asli Horus AI Agent"
                      className="h-full w-full rounded-xl object-contain sm:rounded-2xl"
                    />
                  </motion.div>

                  <div className="min-w-0 flex-1">
                    <h1 className="whitespace-nowrap font-display text-xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">
                      Horus AI Agent
                    </h1>
                    <p className="mt-1 truncate text-xs font-semibold text-zinc-600 sm:text-sm">
                      Horus AI Studio · Versi 2.1.0 · Acode Android
                    </p>
                  </div>
                </div>

                {/* Primary & Secondary Actions */}
                <div className="flex flex-wrap items-center gap-3 pt-1 sm:pb-1">
                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    disabled={downloading}
                    onClick={() => void handleDownloadPlugin()}
                    className="flex h-12 flex-1 items-center justify-center gap-2.5 rounded-2xl bg-zinc-950 px-6 text-sm font-semibold text-white transition-colors hover:bg-zinc-800 disabled:opacity-60 sm:flex-none"
                  >
                    <Download className="h-4 w-4" />
                    <span>{downloading ? 'Menyiapkan File...' : 'Download Plugin ZIP'}</span>
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    onClick={() => void copyToClipboard(pluginDownloadUrl, false)}
                    className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-zinc-300 bg-white px-5 text-sm font-semibold text-zinc-950 transition-colors hover:border-zinc-950"
                  >
                    {copiedUrl ? <Check className="h-4 w-4 text-zinc-950" /> : <Copy className="h-4 w-4" />}
                    <span>{copiedUrl ? 'Link Tersalin' : 'Salin URL Plugin'}</span>
                  </motion.button>
                </div>
              </div>
            </motion.section>

            {/* Creator & Metadata Grid */}
            <motion.section
              custom={1}
              initial="hidden"
              animate="visible"
              variants={sectionVariants}
              className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4"
            >
              <div className="rounded-2xl border border-zinc-200 bg-white p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-500">
                  <UserCheck className="h-4 w-4 text-zinc-900" />
                  <span>Pembuat</span>
                </div>
                <p className="mt-2 font-display text-sm font-bold text-zinc-950 sm:text-base">
                  Horus AI Studio
                </p>
                <p className="mt-0.5 text-xs font-medium text-zinc-600">support@horus.ai</p>
              </div>

              <div className="rounded-2xl border border-zinc-200 bg-white p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-500">
                  <Package className="h-4 w-4 text-zinc-900" />
                  <span>ID Paket</span>
                </div>
                <p className="mt-2 font-mono text-sm font-semibold text-zinc-950">
                  horus.ai.studio
                </p>
                <p className="mt-0.5 text-xs font-medium text-zinc-600">Plugin Resmi Gratis</p>
              </div>

              <div className="rounded-2xl border border-zinc-200 bg-white p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-zinc-500">
                  <Layers className="h-4 w-4 text-zinc-900" />
                  <span>Versi & Dukungan</span>
                </div>
                <p className="mt-2 font-display text-sm font-bold text-zinc-950 sm:text-base">
                  v2.1.0
                </p>
                <p className="mt-0.5 text-xs font-medium text-zinc-600">Acode minVersion 290</p>
              </div>

              <div className="rounded-2xl border border-zinc-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2 text-xs font-semibold text-zinc-500">
                  <span className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-zinc-900" />
                    <span>Status Server</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void testPing()}
                    title="Cek ulang koneksi server"
                    className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 transition-colors hover:border-zinc-950 hover:text-zinc-950"
                  >
                    <RotateCcw className={`h-3.5 w-3.5 ${pingStatus === 'checking' ? 'animate-spin' : ''}`} />
                  </button>
                </div>
                <p className="mt-2 font-display text-sm font-bold text-zinc-950 sm:text-base">
                  {pingStatus === 'ok' && `Aktif (${pingMs}ms)`}
                  {pingStatus === 'checking' && 'Memeriksa...'}
                  {pingStatus === 'fail' && 'Offline'}
                  {pingStatus === 'idle' && 'Siap'}
                </p>
                <p className="mt-0.5 truncate font-mono text-xs font-medium text-zinc-600">
                  {cleanServerUrl}
                </p>
              </div>
            </motion.section>

            {/* Description Section */}
            <motion.section
              custom={2}
              initial="hidden"
              animate="visible"
              variants={sectionVariants}
              className="mt-8 rounded-3xl border border-zinc-200 bg-white p-6 sm:p-8"
            >
              <div className="flex items-center gap-2.5">
                <Code2 className="h-5 w-5 text-zinc-950" />
                <h2 className="font-display text-lg font-bold tracking-tight text-zinc-950 sm:text-xl">
                  Deskripsi Plugin
                </h2>
              </div>
              <div className="mt-3.5 space-y-3 text-[15px] font-medium leading-relaxed text-zinc-700 sm:text-base">
                <p>
                  Horus AI Agent menghadirkan asisten koding agentic penuh langsung ke dalam aplikasi Acode Android.
                  Dirancang mengikuti pengalaman kerja Horus AI Studio, plugin ini membuka tab khusus berdampingan
                  dengan editor kode sehingga Anda dapat berdiskusi, memetakan struktur proyek, meninjau bug, dan
                  menulis kode multi-file tanpa berpindah aplikasi.
                </p>
                <p>
                  Setiap respons AI dilengkapi panel Thinking Process serta langkah eksekusi real-time, pilihan model
                  Horus melalui animasi bottom sheet, serta integrasi langsung ke sistem file perangkat Android untuk
                  menerapkan perubahan kode secara instan.
                </p>
              </div>
            </motion.section>

            {/* Features Grid */}
            <motion.section
              custom={3}
              initial="hidden"
              animate="visible"
              variants={sectionVariants}
              className="mt-10"
            >
              <div className="mb-5">
                <h2 className="font-display text-lg font-bold tracking-tight text-zinc-950 sm:text-xl">
                  Fitur Utama
                </h2>
                <p className="mt-1 text-sm font-medium text-zinc-600">
                  Kemampuan penuh yang terintegrasi langsung di editor Acode Android Anda
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {FEATURES.map((feature, index) => {
                  const Icon = feature.icon;
                  return (
                    <motion.div
                      key={feature.title}
                      initial={{ opacity: 0, y: 14 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.4,
                        delay: 0.22 + index * 0.05,
                        ease: EASE_OUT_EXPO,
                      }}
                      whileHover={{ y: -2 }}
                      className="rounded-2xl border border-zinc-200 bg-white p-5 transition-colors hover:border-zinc-400"
                    >
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-950">
                        <Icon className="h-5 w-5" />
                      </div>
                      <h3 className="mt-4 font-display text-base font-bold text-zinc-950">
                        {feature.title}
                      </h3>
                      <p className="mt-2 text-sm font-medium leading-relaxed text-zinc-600">
                        {feature.description}
                      </p>
                    </motion.div>
                  );
                })}
              </div>
            </motion.section>

            {/* Installation Steps & Server URL Configuration */}
            <motion.section
              custom={4}
              initial="hidden"
              animate="visible"
              variants={sectionVariants}
              className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12"
            >
              {/* Step-by-Step Guide */}
              <div className="rounded-3xl border border-zinc-200 bg-white p-6 sm:p-7 lg:col-span-7">
                <h2 className="font-display text-lg font-bold tracking-tight text-zinc-950 sm:text-xl">
                  Cara Memasang di Acode
                </h2>
                <div className="mt-5 space-y-4">
                  {INSTALL_STEPS.map((item) => (
                    <div
                      key={item.step}
                      className="flex gap-4 rounded-2xl border border-zinc-200 bg-white p-4"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-300 bg-white font-display text-xs font-extrabold text-zinc-950">
                        {item.step}
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-bold text-zinc-950 sm:text-[15px]">
                          {item.title}
                        </h3>
                        <p className="mt-1 text-sm font-medium leading-relaxed text-zinc-600">
                          {item.description}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Server URL & Direct Remote Plugin Link */}
              <div className="flex flex-col justify-between gap-5 rounded-3xl border border-zinc-200 bg-white p-6 sm:p-7 lg:col-span-5">
                <div>
                  <h2 className="font-display text-lg font-bold tracking-tight text-zinc-950 sm:text-xl">
                    Konfigurasi Server
                  </h2>
                  <p className="mt-1.5 text-sm font-medium leading-relaxed text-zinc-600">
                    Pastikan URL server di bawah sesuai dengan alamat Horus Studio yang aktif agar plugin Acode
                    dapat langsung terhubung.
                  </p>

                  <div className="mt-5">
                    <label
                      htmlFor="acode-server-url"
                      className="block text-xs font-bold uppercase tracking-wider text-zinc-500"
                    >
                      URL Server Horus
                    </label>
                    <div className="mt-2 flex items-center gap-2 rounded-2xl border border-zinc-300 bg-white p-1.5 pl-3.5 focus-within:border-zinc-950">
                      <input
                        id="acode-server-url"
                        type="url"
                        value={serverUrl}
                        onChange={(e) => setServerUrl(e.target.value)}
                        placeholder={PUBLIC_HORUS_URL}
                        className="min-w-0 flex-1 bg-white font-mono text-xs font-semibold text-zinc-950 focus:outline-none sm:text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(cleanServerUrl, true)}
                        className="flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-950 transition-colors hover:border-zinc-950"
                      >
                        {copiedServer ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedServer ? 'Tersalin' : 'Salin'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="mt-5">
                    <span className="block text-xs font-bold uppercase tracking-wider text-zinc-500">
                      URL Instalasi Langsung (Remote)
                    </span>
                    <div className="mt-2 flex items-center gap-2 rounded-2xl border border-zinc-200 bg-white p-2 pl-3.5">
                      <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-zinc-700">
                        {pluginDownloadUrl}
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(pluginDownloadUrl, false)}
                        className="flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 text-xs font-semibold text-zinc-950 transition-colors hover:border-zinc-950"
                      >
                        {copiedUrl ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedUrl ? 'Tersalin' : 'Salin'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <p className="border-t border-zinc-200 pt-4 text-xs font-medium leading-relaxed text-zinc-600">
                  Untuk penggunaan lokal di perangkat Android yang sama melalui Termux, ubah URL server ke{' '}
                  <code className="font-mono font-semibold text-zinc-950">http://localhost:3000</code>.
                </p>
              </div>
            </motion.section>
          </main>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
