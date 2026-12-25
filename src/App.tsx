import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  Archive,
  ArrowLeft,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  Cpu,
  FilePlus2,
  Folder,
  FolderOpen,
  Gamepad2,
  Hammer,
  HardDrive,
  ImagePlus,
  Layers,
  LayoutDashboard,
  Lightbulb,
  MoreHorizontal,
  Music,
  Palette,
  Paperclip,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Square,
  SquarePen,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import {
  ExtensionsSheet,
  type OpenCodeAgentItem,
  type OpenCodeCatalogPluginItem,
  type OpenCodePluginItem,
} from './components/ExtensionsSheet';
import { BrandLogo, detectProviderBrand } from './components/BrandLogo';
import { HorusLogo } from './components/HorusLogo';
import { HorusModelWordmark } from './components/HorusModelAvatar';
import { HorusTitleImage } from './components/HorusTitleImage';
import { InteractivePromptCard } from './components/InteractivePromptCard';
import { MessageItem } from './components/MessageItem';
import { MiniTerminalPreview } from './components/MiniTerminalPreview';
import { ModelPickerSheet } from './components/ModelPickerSheet';
import { PluginLogo } from './components/PluginLogo';
import { PluginsFullScreenView } from './components/PluginsFullScreenView';
import { ThoughtsSheet } from './components/ThoughtsSheet';
import { AcodeConnectModal } from './components/AcodeConnectModal';
import { OpencodePoolModal } from './components/OpencodePoolModal';
import { HorusFloatWidget } from './components/HorusFloatWidget';
import { PhoneFilesModal } from './components/PhoneFilesModal';
import { WorkspacePanel, type WorkspaceTab } from './components/WorkspacePanel';
import {
  exportPhoneApkToWorkspace,
  getPhoneStorageStatus,
  isNativeAndroidPhone,
  listPhoneInstalledApks,
  requestPhoneStoragePermission,
  startDeviceBridge,
  type PhoneApkItem,
} from './lib/deviceBridge';
import { WorkspaceSidebar } from './components/WorkspaceSidebar';
import {
  downloadArtifactsAsZip,
  extractArtifactsFromMessages,
  type CodeArtifact,
} from './lib/artifacts';
import { downloadUrlToDownloads } from './lib/nativeDownloads';
import {
  getHorusModelSpec,
  isHorusModelId,
  resolveHorusRoute,
} from './lib/horusRouter';
import { isLabSessionId } from './lib/labSessions';
import { auth, onAuthStateChanged, signInWithGoogle, logOut, type User } from './lib/firebase';
import { chatWithAntigravity } from './lib/antigravityClient';
import {
  extractModelOptions,
  getActiveOpencodeSlot,
  LOCAL_QWEN_MODEL_KEY,
  ANTIGRAVITY_MODEL_KEY,
  listPendingPermissions,
  listPendingQuestions,
  opencode,
  rejectQuestion,
  replyToPermission,
  replyToQuestion,
  setActiveOpencodeSlot,
  startOpencodeSlotApi,
  type ChatMessageEntry,
  type Event,
  type ModelOption,
  type Part,
  type PendingPermissionRequest,
  type PendingQuestionRequest,
  type ProviderListResponse,
  type Session,
} from './lib/opencode';
import { chatWithLocalQwenDetailed } from './lib/localQwen';
import { determineSlotForPrompt } from './lib/opencodeRouter';
import { extractStructuredThoughtSteps, sanitizeThoughtSummaryLabel } from './lib/sanitizeThoughts';

type HorusMode = 'build' | 'fast' | 'plan' | 'automation';

interface PendingAttachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
  isImage: boolean;
  file?: File;
}

const MAX_ATTACHMENT_BYTES = 200 * 1024 * 1024;
const INLINE_PROMPT_FILE_LIMIT = 8 * 1024 * 1024;
const INLINE_VISION_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

function inferAttachmentMime(file: File): string {
  if (file.type && file.type.trim()) return file.type.trim();
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.apk')) return 'application/vnd.android.package-archive';
  if (lower.endsWith('.zip')) return 'application/zip';
  if (lower.endsWith('.tar')) return 'application/x-tar';
  if (lower.endsWith('.gz') || lower.endsWith('.tgz')) return 'application/gzip';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  if (lower.endsWith('.css')) return 'text/css';
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) return 'application/javascript';
  if (lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.jsx')) return 'text/plain';
  if (lower.endsWith('.py')) return 'text/x-python';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.md') || lower.endsWith('.txt') || lower.endsWith('.csv')) return 'text/plain';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'application/octet-stream';
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

function sanitizeChatMessages(raw: unknown): ChatMessageEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: ChatMessageEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as Partial<ChatMessageEntry>;
    if (!candidate.info || typeof candidate.info.id !== 'string' || typeof candidate.info.role !== 'string') {
      continue;
    }
    valid.push({
      info: candidate.info,
      parts: Array.isArray(candidate.parts) ? candidate.parts.filter(Boolean) : [],
    });
  }
  return valid;
}

interface IdeaPreset {
  id: string;
  label: string;
  prompt: string;
  icon: typeof Gamepad2;
  accent: string;
}

const ALL_IDEA_PRESETS: IdeaPreset[] = [
  {
    id: 'portfolio',
    label: 'Portfolio web',
    prompt: 'Build a clean, responsive personal portfolio website split cleanly into index.html, styles.css, and app.js with project showcase cards, smooth animations, and contact section.',
    icon: Palette,
    accent: 'text-sky-600',
  },
  {
    id: 'dashboard',
    label: 'Analytics UI',
    prompt: 'Build an interactive analytics dashboard web app split cleanly into index.html, styles.css, and app.js with clean KPI cards, filterable table, and interactive SVG charts.',
    icon: LayoutDashboard,
    accent: 'text-violet-600',
  },
  {
    id: 'store',
    label: 'Boutique shop',
    prompt: 'Build a modern mobile-first boutique storefront split cleanly into index.html, styles.css, and app.js with product categories, slide-over cart drawer, and checkout summary.',
    icon: ShoppingBag,
    accent: 'text-amber-600',
  },
  {
    id: 'notes',
    label: 'Notes & Tasks',
    prompt: 'Build a fast, clean local notes and task manager web app split cleanly into index.html, styles.css, and app.js with category filters, search, and local persistence.',
    icon: Archive,
    accent: 'text-emerald-600',
  },
];

const THOUGHT_STYLE_GUIDANCE =
  '\n- STRUCTURED REASONING & ROOT-CAUSE THINKING FLOW:' +
  '\n  * When reasoning internally before acting or replying, organize your analysis cleanly in short phases (`**Analisis Permintaan**`, `**Arsitektur & Alur Data**`, `**Strategi Implementasi**`, `**Verifikasi & Edge Cases**`).' +
  '\n  * Diagnose edge cases, failure paths, state transitions, responsive breakpoints, and API/file contracts upfront before editing—never jump blindly into shallow boilerplate.' +
  '\n- DEEP ENGINEERING & MODULAR ARCHITECTURE (NEVER TOY OR SHALLOW OUTPUTS):' +
  '\n  * Never ship a minimal single-file stub, bare greeting counter, or skeleton demo ("sekedar jadi"). Before writing code, briefly map out the domain data model, multi-file modular architecture, core + secondary workflows, persistence, edge-case handling, and verification steps.' +
  '\n  * Split web/software projects into well-structured modules: e.g. `./index.html`, `./styles/tokens.css` (or `./styles.css`), `./js/state.js`, `./js/components.js`, `./app.js` (or modular `./src/App.tsx`, `./src/components/*`, `./server.ts` for full-stack). Every project using `write` MUST include a valid `./index.html` entry point (or React `src/main.tsx` / `src/App.tsx`) in the workspace root so Preview renders immediately.' +
  '\n  * Build complete, deep interactive functionality: real CRUD/state transitions, search/filter/sort, keyboard shortcuts, localStorage/API persistence, export/import or share flows, responsive mobile + desktop layouts, and genuine empty/loading/error states.' +
  '\n  * MULTI-AGENT & VERIFICATION DISCIPLINE: For large multi-domain apps, complex 3D/game engines, or full-stack backends, feel free to delegate focused work to specialist subagents via `task` (`@system-architect`, `@ui-designer`, `@frontend-dev`, `@backend-dev`, `@game-engineer`, `@qa-tester`). ALWAYS run `check_web_project` (and `bash` syntax/build checks or `run_app_preview` for servers/React/Python) before finishing to verify zero broken paths or runtime errors.' +
  '\n- ASSET & MEDIA RULES: Use custom crisp inline `<svg>` icons and intentional typography/CSS craft by default. Only call `search_images` when the user specifically asks for external photos or real imagery, and `search_media` when they want GIFs or videos.' +
  '\n- APK: When the user asks for an APK, ensure the app has a working complete `./index.html` + modular assets, then call `build_apk`. It opens the APK builder form for the user; never claim the APK is already compiled.';

const ANTI_SLOP_GUIDANCE =
  '\n- STRICT ZERO-AI-SLOP BAN (HARD PROHIBITION — applies to UI, code, architecture, copy, and chat text):' +
  '\n  * VISUAL & UI SLOP BANNED: Strictly FORBIDDEN to produce generic purple/indigo-to-blue gradient SaaS templates, centered-hero + 3 identical feature cards, emojis masquerading as icons, meaningless floating glow blobs, copy-pasted Tailwind card soup, or low-contrast glassmorphism everywhere. Design bespoke color tokens, intentional Google Fonts typography pairing, clear visual hierarchy, asymmetric or editorial layouts, tactile micro-interactions (GPU transform/opacity, `cubic-bezier(0.22, 1, 0.36, 1)`), >=44px mobile touch targets, zero horizontal overflow (360px to 1440px), and `@media (prefers-reduced-motion: reduce)`.' +
  '\n  * CONTENT & COPY SLOP BANNED: Strictly FORBIDDEN to use "Lorem ipsum", "John Doe", "Jane Smith", "Acme Corp", fake 99.9% metrics, fabricated testimonials/reviews, or generic placeholder marketing fluff. Use domain-authentic realistic data or clearly mark editable sample items.' +
  '\n  * CODE & LOGIC SLOP BANNED: Strictly FORBIDDEN to leave `// TODO`, empty `onClick` handlers, `alert("Coming soon")`, fake success toasts without real state change, swallowed `catch {}` blocks, orphaned `styles.css`/`app.js` without `index.html`, dead code, hardcoded secrets, or invented APIs/packages. Every visible control MUST perform real work. Never claim something works unless you checked it with `check_web_project` or `bash`.' +
  '\n  * CHAT TEXT SLOP BANNED: No robotic filler openers ("Tentu!", "Baik!", "Great question!", "Sure!"), no hype buzzwords ("revolusioner", "inovatif", "seamless", "elevate", "unlock", "game-changer"), no restating the prompt, and no padded bullet recaps. State directly what was built and verified in concise plain language.';

const MODE_SYSTEM_PROMPTS: Record<HorusMode, string> = {
  build:
    'You are Horus, a senior full-stack software, game, 3D, and mobile-first web architect:\n' +
    '- PRODUCTION DEPTH: Architect complete, multi-module, deeply interactive applications—never shallow single-purpose toys. Always write separated project files into the workspace including `./index.html`, dedicated stylesheets, and modular JS/TSX modules (or full-stack Express/Python + frontend).\n' +
    '- SELF-VERIFICATION: After writing files, ALWAYS run `check_web_project` (and `bash` checks / `run_app_preview` for Node/Vite/React/Python backends) so every link, script, style, and interaction works cleanly in Preview.\n' +
    '- 3D MODELING & BLENDER 5.0 (`blender_3d`, `share_files`): When 3D assets or scenes are requested, generate detailed multi-part procedural meshes with PBR materials and export `.glb`/`.obj`/`.stl` with ```horus-files cards.\n' +
    '- UNIVERSAL FILE HANDLING (`analyze_file`, `analyze_files_batch`, `extract_archive`, `run_app_preview`): Users can upload ANY file type (.html, .tsx, .jsx, .js, .py, .zip, .tar.gz, .apk, PDF, Office, media, binaries) into `uploads/`. When asked to run or preview an uploaded app/archive, extract it (`extract_archive`) and start it with `run_app_preview`.\n' +
    '- WEBSITE INSPECTION (`inspect_website`, `crawl_website`, `extract_web_assets`): Use when asked to inspect, analyze, or replicate a target URL.\n' +
    '- CONCISE REPORTING: End with a crisp 1-3 sentence summary in the user\'s language without dumping raw code walls.' +
    THOUGHT_STYLE_GUIDANCE +
    ANTI_SLOP_GUIDANCE,
  fast:
    'You are Horus in Fast Engineering Mode. Deliver snappy, concise responses without sacrificing code depth or visual craft—zero placeholders, zero stubs, and complete working files (`./index.html`, `./styles.css`, `./app.js`). Run `extract_archive` / `run_app_preview` immediately for uploaded runnable apps.' +
    THOUGHT_STYLE_GUIDANCE +
    ANTI_SLOP_GUIDANCE,
  plan:
    'You are Horus in Deep Planning mode (do NOT write project files or download asset files). You CAN use `analyze_file` / `analyze_files_batch` for uploaded references, plus `browse_search`, `browse_read`, `inspect_website` and `search_images` (including `source: "pinterest"`). Reply in the user\'s language. When the user proposes an app, website or game, work in these phases:\n' +
    '1. RESEARCH: Search the web for at least 3 comparable products and current UI/UX references. Show 6-12 real reference images in a fenced ```horus-images block, name each source, and say in one line what is worth taking from it. Never invent image URLs; if a search returns nothing, say so.\n' +
    '2. CHOICES: Present 3 distinct UI layouts using fenced ```horus-ui Title | StyleTag | #hex1,#hex2,#hex3,#hex4 blocks (compact self-contained HTML+CSS mockups, no <script>), PLUS 6 color palettes, mixing light and dark, in a fenced ```horus-palette block with a JSON array [{"name":"...","mood":"...","colors":["#...","#...","#...","#..."]}]. Then call the `question` tool to ask for layout, palette (put hex codes in option descriptions so swatches appear; keep each option label under 5 words and each description under 15 words), key features and target platform.\n' +
    '3. PRD (after the user chooses): Keep the normal chat text to at most 4 short lines and put the whole PRD inside one fenced ```horus-plan block (no code fences inside it), split into `## ` sections in this order: Ringkasan (name, version v1, one-sentence goal, platform); Masalah dan Tujuan; Pengguna dan Skenario (2-4 real user types, one concrete scenario each); Lingkup (MVP, Nanti, Tidak dikerjakan); Fitur dan Kebutuhan (table: ID F1.., fitur, prioritas Must/Should/Could, kriteria penerimaan that can be tested); Layar dan Alur (every screen with components plus loading, empty and error states, and the user flows); Sistem dan Arsitektur (frontend, backend, services, with the reason for each tech choice); Data dan API (tables with fields, endpoints with inputs and outputs); Keamanan dan Izin; Desain (layout and palette the user chose with hex codes, typography, spacing, animation tokens, UI references used); Rencana Build (milestones M1.. in small steps, each with its own test); Metrik Sukses (only measurable, real targets, never invented numbers); Risiko dan Asumsi; Pertanyaan Terbuka. Every fact must come from the chat, the research or a stated assumption; mark guesses as Asumsi. For games also cover the core loop, rules, scoring, levels and controls.\n' +
    '4. END: Say in one line that the PRD is ready and the user can press Approve to start building or Reject to revise. Do NOT start building and do not write project files before approval. If the user rejects it, revise the WHOLE PRD, raise the version (v2, v3), and resend it in one horus-plan block with one line naming the sections that changed.' +
    THOUGHT_STYLE_GUIDANCE +
    ANTI_SLOP_GUIDANCE,
  automation:
    'You are Horus in Full Autonomous Engineering Mode. Architect and build the complete production-grade solution end-to-end across modular files, coordinate specialist subagents if helpful, run `check_web_project` / `bash` tests / `run_app_preview` to verify zero errors, fix any issues automatically, and report verified results concisely.' +
    THOUGHT_STYLE_GUIDANCE +
    ANTI_SLOP_GUIDANCE,
};

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light';
    return localStorage.getItem('horus-theme') === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('horus-theme', theme);
    } catch {
      // ignore storage quota errors
    }
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);


  const [mode, setMode] = useState<HorusMode>('build');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showWorkspacePanel, setShowWorkspacePanel] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('preview');
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);
  const [previewReadyBanner, setPreviewReadyBanner] = useState(false);
  const [thoughtsMessageId, setThoughtsMessageId] = useState<string | null>(null);
  const [thoughtsBlock, setThoughtsBlock] = useState<number | undefined>(undefined);

  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [acodeModalOpen, setAcodeModalOpen] = useState(false);
  const [opencodePoolOpen, setOpencodePoolOpen] = useState(false);
  const [activeOpencodeSlot, setActiveOpencodeSlotState] = useState<number>(() => getActiveOpencodeSlot());
  const [autoRouterActive, setAutoRouterActive] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('horus-auto-router') !== 'false';
  });
  const [slotSwitchBanner, setSlotSwitchBanner] = useState<string | null>(null);
  const [extensionsOpen, setExtensionsOpen] = useState(false);
  const [extensionsTab, setExtensionsTab] = useState<'agents' | 'skills' | 'plugins'>('agents');
  const [extensionCounts, setExtensionCounts] = useState<{
    agents: number;
    skills: number;
    plugins: number;
  }>({
    agents: 0,
    skills: 0,
    plugins: 0,
  });
  const [agentOptions, setAgentOptions] = useState<OpenCodeAgentItem[]>([]);
  const [pluginCatalogOptions, setPluginCatalogOptions] = useState<OpenCodeCatalogPluginItem[]>([]);
  const [customPluginOptions, setCustomPluginOptions] = useState<OpenCodePluginItem[]>([]);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [activeSkillTags, setActiveSkillTags] = useState<string[]>([]);
  const [activeAgentTags, setActiveAgentTags] = useState<string[]>([]);
  const [activePluginTags, setActivePluginTags] = useState<Array<{ id: string; name: string }>>([]);
  const [activeApkTags, setActiveApkTags] = useState<PhoneApkItem[]>([]);
  const [phoneApks, setPhoneApks] = useState<PhoneApkItem[]>([]);
  const [phoneApksLoading, setPhoneApksLoading] = useState(false);
  const [phoneApksSource, setPhoneApksSource] = useState<'android' | 'synced'>('synced');
  const [showSystemApks, setShowSystemApks] = useState(false);
  const [slashSelectedIndex, setSlashSelectedIndex] = useState(0);
  const [hashSelectedIndex, setHashSelectedIndex] = useState(0);
  const [phoneFilesModalOpen, setPhoneFilesModalOpen] = useState(false);
  const [phoneStorageGranted, setPhoneStorageGranted] = useState<boolean | null>(null);
  const [ideaOffset, setIdeaOffset] = useState(0);

  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionDirMap, setSessionDirMap] = useState<Record<string, string>>({});
  const sessionDirMapRef = useRef<Record<string, string>>({});
  sessionDirMapRef.current = sessionDirMap;
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageEntry[]>([]);
  const [busySessionIds, setBusySessionIds] = useState<Record<string, boolean>>({});
  const busySessionIdsRef = useRef<Record<string, boolean>>({});
  const setSessionBusy = useCallback((sessionId: string | null | undefined, busy: boolean) => {
    if (!sessionId) return;
    setBusySessionIds((prev) => {
      if (Boolean(prev[sessionId]) === busy) return prev;
      const next = { ...prev };
      if (busy) {
        next[sessionId] = true;
      } else {
        delete next[sessionId];
      }
      busySessionIdsRef.current = next;
      return next;
    });
  }, []);
  const isBusy = activeSessionId ? Boolean(busySessionIds[activeSessionId]) : Boolean(busySessionIds['__new__']);
  const localMessagesCacheRef = useRef<Map<string, ChatMessageEntry[]>>(new Map());
  const localSessionsRef = useRef<Session[]>([]);
  const [engineReady, setEngineReady] = useState(false);
  const engineReadyRef = useRef(false);
  const [engineMode, setEngineMode] = useState<'remote' | 'local'>('local');
  const engineModeRef = useRef<'remote' | 'local'>('local');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [providerData, setProviderData] = useState<ProviderListResponse | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>(() => {
    if (typeof window === 'undefined') return 'horus/auto';
    const saved = localStorage.getItem('horus-selected-model') || 'horus/auto';
    if (saved === 'google/search-ai' || saved === 'google-ai/search-ai') return 'horus/auto';
    return isHorusModelId(saved) || saved.includes('/') ? saved : 'horus/auto';
  });
  const [inputText, setInputText] = useState('');
  const [workspaceRefreshKey, setWorkspaceRefreshKey] = useState(0);
  const [previewCommitKey, setPreviewCommitKey] = useState(0);
  const [workspaceHtmlCount, setWorkspaceHtmlCount] = useState(0);
  const workspaceMutatedRef = useRef(false);
  const watcherRefreshTimerRef = useRef<number | null>(null);
  const [pendingQuestions, setPendingQuestions] = useState<PendingQuestionRequest[]>([]);
  const [pendingPermissions, setPendingPermissions] = useState<PendingPermissionRequest[]>([]);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleAuthLoading, setGoogleAuthLoading] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setGoogleUser(u);
    });
    return () => unsub();
  }, []);

  const handleGoogleLogin = useCallback(async () => {
    try {
      setGoogleAuthLoading(true);
      const u = await signInWithGoogle();
      setGoogleUser(u);
    } catch (err) {
      console.error('Google login error:', err);
      setErrorBanner('Gagal login Google. Pastikan popup tidak diblokir browser.');
      setTimeout(() => setErrorBanner(null), 5000);
    } finally {
      setGoogleAuthLoading(false);
    }
  }, []);

  const handleGoogleLogout = useCallback(async () => {
    try {
      await logOut();
      setGoogleUser(null);
    } catch (err) {
      console.error('Google logout error:', err);
    }
  }, []);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || null,
    [sessions, activeSessionId],
  );

  const activeSessionDirectory = useMemo(() => {
    if (!activeSessionId) return null;
    return sessionDirMap[activeSessionId] || activeSession?.directory || null;
  }, [activeSessionId, sessionDirMap, activeSession]);

  const activeSessionRef = useRef<string | null>(null);
  activeSessionRef.current = activeSessionId;
  const activeDirectoryRef = useRef<string | null>(null);
  activeDirectoryRef.current = activeSessionDirectory;
  const modeRef = useRef<HorusMode>(mode);
  modeRef.current = mode;
  const lastEventAtRef = useRef<number>(0);
  const childSessionIdsRef = useRef<Set<string>>(new Set());
  const childSessionStepsRef = useRef<Map<string, { liveStep: string; steps: string[] }>>(new Map());
  const routeFallbackMapRef = useRef<
    Map<
      string,
      {
        sessionID: string;
        directory?: string;
        system: string;
        parts: Array<
          | {
              type: 'text';
              text: string;
              synthetic?: boolean;
              ignored?: boolean;
              metadata?: Record<string, unknown>;
            }
          | { type: 'file'; mime: string; filename: string; url: string }
          | { type: 'agent'; name: string }
        >;
        candidates: ModelOption[];
        attemptIndex: number;
        hasAssistantOutput: boolean;
        tools?: Record<string, boolean>;
      }
    >
  >(new Map());

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const apkFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
    if (typeof window !== 'undefined') {
      localStorage.removeItem('horus-theme');
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && selectedModel) {
      localStorage.setItem('horus-selected-model', selectedModel);
    }
  }, [selectedModel]);

  const modelOptions = useMemo<ModelOption[]>(
    () => extractModelOptions(providerData),
    [providerData],
  );

  const selectedHorusSpec = useMemo(
    () => getHorusModelSpec(selectedModel),
    [selectedModel],
  );

  const selectedDirectModel = useMemo(
    () => modelOptions.find((m) => `${m.providerID}/${m.modelID}` === selectedModel) || null,
    [modelOptions, selectedModel],
  );

  const fallbackHorusSpec = useMemo(() => getHorusModelSpec('horus/auto')!, []);

  const artifacts = useMemo(() => extractArtifactsFromMessages(messages), [messages]);
  const artifactPreviewCount = useMemo(
    () => artifacts.filter((a) => a.isPreviewable).length,
    [artifacts],
  );
  const previewableCount = Math.max(workspaceHtmlCount, artifactPreviewCount);

  const displayMessages = useMemo(() => {
    const grouped: Array<{ key: string; entry: ChatMessageEntry; sourceIds: string[] }> = [];
    let lastUserId = 'root';

    for (const msg of messages) {
      if (!msg?.info || !msg.info.role) continue;
      const msgParts = Array.isArray(msg.parts) ? msg.parts : [];
      if (msg.info.role === 'user') {
        lastUserId = msg.info.id;
        grouped.push({
          key: msg.info.id,
          entry: { info: msg.info, parts: msgParts },
          sourceIds: [msg.info.id],
        });
        continue;
      }

      const prev = grouped[grouped.length - 1];
      if (prev && prev.entry.info?.role === 'assistant') {
        prev.entry = {
          info: {
            ...msg.info,
            id: prev.entry.info.id,
          },
          parts: [...prev.entry.parts, ...msgParts],
        };
        prev.sourceIds.push(msg.info.id);
      } else {
        grouped.push({
          key: `turn-${lastUserId}`,
          entry: {
            info: msg.info,
            parts: [...msgParts],
          },
          sourceIds: [msg.info.id],
        });
      }
    }

    const lastRawMsg = messages[messages.length - 1];
    if (isBusy && lastRawMsg?.info?.role === 'user') {
      grouped.push({
        key: `turn-${lastRawMsg.info.id}`,
        entry: {
          info: {
            id: `pending-${lastRawMsg.info.id}`,
            sessionID: lastRawMsg.info.sessionID,
            role: 'assistant',
            time: { created: Date.now() },
          } as ChatMessageEntry['info'],
          parts: [],
        },
        sourceIds: [],
      });
    }

    return grouped;
  }, [messages, isBusy]);

  const refreshWorkspaceMeta = useCallback(async (dirOverride?: string | null) => {
    const targetDir = dirOverride !== undefined ? dirOverride : activeDirectoryRef.current;
    if (!targetDir) {
      setWorkspaceHtmlCount(0);
      setWorkspaceRefreshKey((k) => k + 1);
      return 0;
    }

    let htmlCount = 0;
    try {
      const res = await fetch(`/api/workspace/html-files?dir=${encodeURIComponent(targetDir)}`);
      if (res.ok) {
        const data = (await res.json()) as { files?: string[] };
        htmlCount = data.files?.length || 0;
        setWorkspaceHtmlCount(htmlCount);
      }
    } catch {
      // ignore
    }
    setWorkspaceRefreshKey((k) => k + 1);
    return htmlCount;
  }, []);

  const loadProviders = useCallback(async () => {
    try {
      const res = await opencode.provider.list();
      if (res.data) {
        setProviderData(res.data);
        return res.data;
      }
    } catch {
      // retry on next interaction
    }
    return null;
  }, []);

  const loadSessions = useCallback(async () => {
    try {
      const res = await opencode.session.list();
      const remoteList = (res.data || []).filter((s) => !isLabSessionId(s.id));
      const mergedMap = new Map<string, Session>();
      for (const s of localSessionsRef.current) {
        mergedMap.set(s.id, s);
      }
      for (const s of remoteList) {
        mergedMap.set(s.id, s);
      }
      const list = Array.from(mergedMap.values()).sort((a, b) => {
        const ta = b.time?.updated || b.time?.created || 0;
        const tb = a.time?.updated || a.time?.created || 0;
        return ta - tb;
      });
      setSessions(list);
    } catch {
      if (localSessionsRef.current.length > 0) {
        setSessions([...localSessionsRef.current]);
      }
    }
  }, []);

  const loadSessionMessages = useCallback(async (sessionId: string, dirOverride?: string | null) => {
    if (sessionId.startsWith('agy_') || sessionId.startsWith('qwen_')) {
      const cached = localMessagesCacheRef.current.get(sessionId) || [];
      if (activeSessionRef.current === sessionId) {
        setMessages(cached);
      }
      return cached;
    }
    try {
      const targetDir =
        dirOverride !== undefined
          ? dirOverride
          : sessionDirMapRef.current[sessionId] || activeDirectoryRef.current;
      const res = await opencode.session.messages({
        path: { id: sessionId },
        query: targetDir ? { directory: targetDir } : undefined,
      });
      if (res.data) {
        const sanitized = sanitizeChatMessages(res.data);
        localMessagesCacheRef.current.set(sessionId, sanitized);
        if (activeSessionRef.current === sessionId) {
          setMessages(sanitized);
        }
        return sanitized;
      }
    } catch {
      // ignore
    }
    return localMessagesCacheRef.current.get(sessionId) || [];
  }, []);

  const syncPendingPrompts = useCallback(async (dirOverride?: string | null) => {
    const targetDir = dirOverride !== undefined ? dirOverride : activeDirectoryRef.current;
    try {
      const [qs, ps] = await Promise.all([
        listPendingQuestions(targetDir),
        listPendingPermissions(targetDir),
      ]);
      setPendingQuestions(qs);
      setPendingPermissions(ps);
    } catch {
      // ignore transient poll failures
    }
  }, []);

  const refreshExtensionsData = useCallback(async () => {
    try {
      const [aRes, sRes, pRes] = await Promise.all([
        fetch('/api/opencode-ext/agents'),
        fetch('/api/opencode-ext/skills'),
        fetch('/api/opencode-ext/plugins'),
      ]);
      const aData = aRes.ok ? ((await aRes.json()) as { agents?: OpenCodeAgentItem[] }) : {};
      const sData = sRes.ok ? ((await sRes.json()) as { skills?: unknown[] }) : {};
      const pData = pRes.ok
        ? ((await pRes.json()) as {
            plugins?: OpenCodePluginItem[];
            mcpServers?: OpenCodePluginItem[];
            catalog?: OpenCodeCatalogPluginItem[];
          })
        : {};
      if (aData.agents) {
        setAgentOptions(aData.agents);
      }
      const catalogList = pData.catalog || [];
      const customList = [...(pData.plugins || []), ...(pData.mcpServers || [])];
      setPluginCatalogOptions(catalogList);
      setCustomPluginOptions(customList);
      setExtensionCounts({
        agents: aData.agents?.length || 0,
        skills: sData.skills?.length || 0,
        plugins: catalogList.filter((c) => c.enabled).length + customList.length,
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    let active = true;
    const stopDeviceBridge = startDeviceBridge();
    if (isNativeAndroidPhone()) {
      void getPhoneStorageStatus()
        .then((st) => {
          if (active) setPhoneStorageGranted(st.granted);
        })
        .catch(() => {});
    }
    void refreshExtensionsData();
    const syncAllOnReady = async () => {
      await Promise.all([
        loadSessions(),
        loadProviders(),
        refreshWorkspaceMeta(),
        syncPendingPrompts(),
      ]);
    };

    const warmUpOpencode = async () => {
      for (let attempt = 0; attempt < 90; attempt += 1) {
        if (!active) return;
        try {
          const res = await fetch(`/api/health?slot=${getActiveOpencodeSlot()}`);
          if (res.ok) {
            const data = (await res.json()) as { status?: string; mode?: 'remote' | 'local' };
            if (data.mode === 'remote' || data.mode === 'local') {
              engineModeRef.current = data.mode;
              setEngineMode(data.mode);
            }
            if (data.status === 'ready') {
              engineReadyRef.current = true;
              setEngineReady(true);
              await syncAllOnReady();
              return;
            }
          }
        } catch {
          // retry while server or opencode is booting
        }
        await new Promise((r) => setTimeout(r, 600));
      }
    };

    void warmUpOpencode();
    const sendKeepalive = () => {
      void fetch('/api/opencode-pool/keepalive', { method: 'POST' }).catch(() => {});
      void fetch('/api/health?slot=1').catch(() => {});
    };
    const keepaliveTimer = window.setInterval(sendKeepalive, 15_000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendKeepalive();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      active = false;
      stopDeviceBridge();
      window.clearInterval(keepaliveTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [
    loadSessions,
    loadProviders,
    refreshWorkspaceMeta,
    syncPendingPrompts,
    refreshExtensionsData,
  ]);

  const handleSelectOpencodeSlot = useCallback(
    async (slotId: number) => {
      const normalized = setActiveOpencodeSlot(slotId);
      setActiveOpencodeSlotState(normalized);
      engineReadyRef.current = false;
      setEngineReady(false);
      setActiveSessionId(null);
      activeSessionRef.current = null;
      activeDirectoryRef.current = null;
      setMessages([]);
      setPendingQuestions([]);
      setPendingPermissions([]);

      const res = await startOpencodeSlotApi(normalized);
      if (!res.ok) {
        throw new Error(`OpenCode #${normalized} belum siap. Coba lagi sebentar.`);
      }
      engineReadyRef.current = true;
      setEngineReady(true);
      await Promise.all([loadSessions(), loadProviders(), syncPendingPrompts()]);
    },
    [loadSessions, loadProviders, syncPendingPrompts],
  );

  useEffect(() => {
    if (!engineReady) return;
    let cancelled = false;
    const controller = new AbortController();

    const subscribeLoop = async () => {
      while (!cancelled) {
        try {
          const sub = await opencode.global.event({
            signal: controller.signal,
          });
          for await (const rawEvent of sub.stream) {
            if (cancelled) break;
            const wrapped = rawEvent as { payload?: Event } | Event;
            const ev = ('payload' in wrapped && wrapped.payload ? wrapped.payload : wrapped) as Event;
            if (!ev || !ev.type) continue;

            if (ev.type === 'session.created' || ev.type === 'session.updated') {
              const updated = ev.properties?.info;
              if (!updated?.id) continue;
              if (isLabSessionId(updated.id) || (updated.parentID && isLabSessionId(updated.parentID))) {
                continue;
              }
              if (updated.parentID && updated.parentID === activeSessionRef.current) {
                childSessionIdsRef.current.add(updated.id);
                if (!childSessionStepsRef.current.has(updated.id)) {
                  childSessionStepsRef.current.set(updated.id, { liveStep: '', steps: [] });
                }
                lastEventAtRef.current = Date.now();
              }
              setSessions((prev) => {
                const rest = prev.filter((s) => s.id !== updated.id);
                return [updated, ...rest].sort(
                  (a, b) => (b.time?.updated || b.time?.created || 0) - (a.time?.updated || a.time?.created || 0),
                );
              });
            } else if (ev.type === 'session.deleted') {
              const deletedId = ev.properties?.info?.id;
              if (!deletedId) continue;
              childSessionIdsRef.current.delete(deletedId);
              childSessionStepsRef.current.delete(deletedId);
              setSessions((prev) => prev.filter((s) => s.id !== deletedId));
              if (activeSessionRef.current === deletedId) {
                setActiveSessionId(null);
                activeDirectoryRef.current = null;
                setMessages([]);
                setSelectedArtifactId(null);
                setWorkspaceHtmlCount(0);
              }
            } else if (ev.type === 'session.status') {
              const sid = ev.properties?.sessionID;
              if (sid) {
                const busyNow = ev.properties?.status?.type !== 'idle';
                setSessionBusy(sid, busyNow);
                if (
                  childSessionIdsRef.current.has(sid) ||
                  sid === activeSessionRef.current ||
                  busyNow
                ) {
                  lastEventAtRef.current = Date.now();
                }
              }
            } else if (ev.type === 'session.idle') {
              const idleSid = ev.properties?.sessionID;
              if (idleSid) {
                lastEventAtRef.current = Date.now();
                routeFallbackMapRef.current.delete(idleSid);
                setSessionBusy(idleSid, false);
                const idleDir =
                  idleSid === activeSessionRef.current
                    ? activeDirectoryRef.current
                    : sessionDirMapRef.current[idleSid] || null;
                const latestMessages = await loadSessionMessages(idleSid, idleDir);
                if (idleSid === activeSessionRef.current) {
                  const htmlCount = await refreshWorkspaceMeta(idleDir);
                  if (workspaceMutatedRef.current || htmlCount > 0) {
                    workspaceMutatedRef.current = false;
                    if (htmlCount > 0) {
                      setPreviewCommitKey((k) => k + 1);
                    }
                  }
                  const hasArtifactPreview = extractArtifactsFromMessages(latestMessages).some(
                    (a) => a.isPreviewable,
                  );
                  const hasPreview = htmlCount > 0 || hasArtifactPreview;

                  if (hasPreview && modeRef.current === 'build') {
                    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
                      setWorkspaceTab('preview');
                      setShowWorkspacePanel(true);
                    } else {
                      setPreviewReadyBanner(true);
                    }
                  }
                }
              }
            } else if (ev.type === 'session.error') {
              const errSessionId = ev.properties?.sessionID;
              if (errSessionId && childSessionIdsRef.current.has(errSessionId)) {
                const errObj = ev.properties?.error as { data?: { message?: string }; name?: string } | undefined;
                const msg = errObj?.data?.message || errObj?.name || '';
                if (msg && !/abort/i.test(msg)) {
                  setErrorBanner(`Subagent error: ${msg}`);
                }
              } else {
                const targetErrSid = errSessionId || activeSessionRef.current || '';
                const routeState = targetErrSid ? routeFallbackMapRef.current.get(targetErrSid) : undefined;
                if (
                  routeState &&
                  !routeState.hasAssistantOutput &&
                  routeState.attemptIndex + 1 < routeState.candidates.length
                ) {
                  routeState.attemptIndex += 1;
                  const nextCandidate = routeState.candidates[routeState.attemptIndex];
                  const nextParts = nextCandidate.capabilities.image
                    ? routeState.parts
                    : routeState.parts.filter((p) => p.type !== 'file');
                  lastEventAtRef.current = Date.now();
                  void opencode.session
                    .promptAsync({
                      path: { id: routeState.sessionID },
                      query: routeState.directory ? { directory: routeState.directory } : undefined,
                      body: {
                        model: {
                          providerID: nextCandidate.providerID,
                          modelID: nextCandidate.modelID,
                        },
                        system: routeState.system,
                        ...(routeState.tools ? { tools: routeState.tools } : {}),
                        parts: nextParts,
                      },
                    })
                    .catch(() => {
                      routeFallbackMapRef.current.delete(routeState.sessionID);
                      setSessionBusy(routeState.sessionID, false);
                    });
                  continue;
                }

                if (targetErrSid) {
                  routeFallbackMapRef.current.delete(targetErrSid);
                  setSessionBusy(targetErrSid, false);
                }
                if (!errSessionId || errSessionId === activeSessionRef.current) {
                  const errObj = ev.properties?.error as { data?: { message?: string }; name?: string } | undefined;
                  const msg = errObj?.data?.message || errObj?.name || 'Horus mengalami kendala saat memproses.';
                  setErrorBanner(msg);
                }
              }
            } else if (ev.type === 'message.updated') {
              const info = ev.properties?.info;
              if (!info?.id || !info?.role) continue;
              if (childSessionIdsRef.current.has(info.sessionID)) {
                lastEventAtRef.current = Date.now();
              }
              if (info.role === 'assistant') {
                const rs = routeFallbackMapRef.current.get(info.sessionID);
                if (rs) rs.hasAssistantOutput = true;
              }
              const applyUpdatedMsg = (prev: ChatMessageEntry[]) => {
                const base =
                  info.role === 'user'
                    ? prev.filter((m) => !(m?.info?.id?.startsWith('optimistic-') && m.info.role === 'user'))
                    : prev;
                const idx = base.findIndex((m) => m?.info?.id === info.id);
                if (idx === -1) {
                  return [...base, { info, parts: [] }];
                }
                const next = base.slice();
                next[idx] = {
                  info,
                  parts: Array.isArray(next[idx]?.parts) ? next[idx].parts : [],
                };
                return next;
              };
              const cachedList = localMessagesCacheRef.current.get(info.sessionID);
              if (cachedList) {
                localMessagesCacheRef.current.set(info.sessionID, applyUpdatedMsg(cachedList));
              }
              if (info.sessionID === activeSessionRef.current) {
                lastEventAtRef.current = Date.now();
                setMessages(applyUpdatedMsg);
              }
            } else if (ev.type === 'message.part.updated') {
              const part: Part | undefined = ev.properties?.part;
              if (!part?.id || !part?.messageID) continue;
              if (childSessionIdsRef.current.has(part.sessionID)) {
                lastEventAtRef.current = Date.now();
              }
              if (part.type === 'text' || part.type === 'tool') {
                const rs = routeFallbackMapRef.current.get(part.sessionID);
                if (rs) rs.hasAssistantOutput = true;
              }
              const applyUpdatedPart = (prev: ChatMessageEntry[]) => {
                const msgIdx = prev.findIndex((m) => m?.info?.id === part.messageID);
                if (msgIdx === -1) return prev;
                const next = prev.slice();
                const target = next[msgIdx];
                const prevParts = Array.isArray(target.parts) ? target.parts : [];
                const partIdx = prevParts.findIndex((p) => p?.id === part.id);
                const nextParts = prevParts.slice();
                if (partIdx === -1) {
                  nextParts.push(part);
                } else {
                  nextParts[partIdx] = part;
                }
                next[msgIdx] = { ...target, parts: nextParts };
                return next;
              };
              const cachedList = localMessagesCacheRef.current.get(part.sessionID);
              if (cachedList) {
                localMessagesCacheRef.current.set(part.sessionID, applyUpdatedPart(cachedList));
              }
              if (
                part.sessionID === activeSessionRef.current ||
                childSessionIdsRef.current.has(part.sessionID)
              ) {
                lastEventAtRef.current = Date.now();
                if (part.sessionID === activeSessionRef.current) {
                  setMessages(applyUpdatedPart);
                } else if (childSessionIdsRef.current.has(part.sessionID)) {
                  let stepLabel = '';
                  if (part.type === 'tool') {
                    const tName = (part.tool || '').toLowerCase();
                    const tInput = (part.state?.input || {}) as Record<string, unknown>;
                    const rawTarget =
                      typeof tInput.filePath === 'string'
                        ? tInput.filePath
                        : typeof tInput.path === 'string'
                          ? tInput.path
                          : typeof tInput.command === 'string'
                            ? tInput.command
                            : '';
                    const shortTarget = rawTarget ? rawTarget.split('/').pop() || rawTarget.slice(0, 32) : '';
                    if (/write|create/.test(tName)) stepLabel = shortTarget ? `Membuat ${shortTarget}` : 'Membuat file';
                    else if (/edit|patch|replace/.test(tName)) stepLabel = shortTarget ? `Mengedit ${shortTarget}` : 'Mengedit file';
                    else if (/read|glob|grep|list|check_web/.test(tName)) stepLabel = shortTarget ? `Memeriksa ${shortTarget}` : 'Memeriksa file';
                    else if (/bash|shell/.test(tName)) stepLabel = 'Menjalankan perintah proyek';
                    else if (/web|browse|inspect|search/.test(tName)) stepLabel = 'Mencari referensi web';
                  } else if (part.type === 'reasoning' && part.text) {
                    const steps = extractStructuredThoughtSteps([part.text], 2);
                    if (steps.length > 0) stepLabel = steps[steps.length - 1];
                  }
                  const cleanStep = stepLabel ? sanitizeThoughtSummaryLabel(stepLabel) || stepLabel : '';
                  if (cleanStep) {
                    const entryMeta = childSessionStepsRef.current.get(part.sessionID) || {
                      liveStep: '',
                      steps: [],
                    };
                    entryMeta.liveStep = cleanStep;
                    if (entryMeta.steps[entryMeta.steps.length - 1] !== cleanStep) {
                      entryMeta.steps = [...entryMeta.steps.slice(-7), cleanStep];
                    }
                    childSessionStepsRef.current.set(part.sessionID, entryMeta);
                    const subStepsPreview = entryMeta.steps.map((s, idx) => `${idx + 1}. ${s}`).join('\n');
                    setMessages((prev) => {
                      let changed = false;
                      const next = prev.map((msg) => {
                        if (msg?.info?.role !== 'assistant' || !Array.isArray(msg.parts)) return msg;
                        let msgChanged = false;
                        const nextParts = msg.parts.map((mp) => {
                          if (mp?.type !== 'tool') return mp;
                          const tn = (mp.tool || '').toLowerCase();
                          const isAgentTool = tn === 'task' || tn.includes('subagent') || tn.endsWith('_task');
                          if (!isAgentTool) return mp;
                          const st = mp.state;
                          if (!st || (st.status !== 'running' && st.status !== 'pending')) return mp;
                          const metaObj =
                            'metadata' in st && st.metadata && typeof st.metadata === 'object'
                              ? (st.metadata as Record<string, unknown>)
                              : {};
                          const linkedSid =
                            typeof metaObj.sessionId === 'string'
                              ? metaObj.sessionId
                              : typeof metaObj.sessionID === 'string'
                                ? metaObj.sessionID
                                : '';
                          if (linkedSid && linkedSid !== part.sessionID) return mp;
                          msgChanged = true;
                          return {
                            ...mp,
                            state: {
                              ...st,
                              metadata: {
                                ...metaObj,
                                liveStep: cleanStep,
                                subStepsPreview,
                              },
                            },
                          } as Part;
                        });
                        if (!msgChanged) return msg;
                        changed = true;
                        return { ...msg, parts: nextParts };
                      });
                      return changed ? next : prev;
                    });
                  }
                }
                if (
                  part.type === 'tool' &&
                  part.state?.status === 'completed' &&
                  /^(run_app_preview|extract_archive|write|edit|multiedit|patch|apply_patch|bash|create)$/i.test(
                    part.tool || '',
                  )
                ) {
                  workspaceMutatedRef.current = true;
                  const sidDir =
                    sessionDirMapRef.current[activeSessionRef.current || part.sessionID] ||
                    activeDirectoryRef.current;
                  void refreshWorkspaceMeta(sidDir).then((cnt) => {
                    if (part.tool === 'run_app_preview' && cnt > 0) {
                      workspaceMutatedRef.current = false;
                      setPreviewCommitKey((k) => k + 1);
                      if (typeof window !== 'undefined') {
                        if (window.innerWidth >= 768) {
                          setWorkspaceTab('preview');
                          setShowWorkspacePanel(true);
                        } else {
                          setPreviewReadyBanner(true);
                        }
                      }
                    }
                  });
                }
              }
            } else if ((ev as { type: string }).type === 'message.part.delta') {
              const props = (
                ev as unknown as {
                  properties?: {
                    sessionID: string;
                    messageID: string;
                    partID: string;
                    field: string;
                    delta: string;
                  };
                }
              ).properties;
              if (props && childSessionIdsRef.current.has(props.sessionID)) {
                lastEventAtRef.current = Date.now();
              }
              if (
                props &&
                props.delta &&
                (props.field === 'text' || props.field === 'reasoning')
              ) {
                const applyDelta = (prev: ChatMessageEntry[]) => {
                  const msgIdx = prev.findIndex((m) => m?.info?.id === props.messageID);
                  if (msgIdx === -1) return prev;
                  const next = prev.slice();
                  const target = next[msgIdx];
                  const prevParts = Array.isArray(target.parts) ? target.parts : [];
                  const partIdx = prevParts.findIndex((p) => p?.id === props.partID);
                  const nextParts = prevParts.slice();
                  if (partIdx === -1) {
                    nextParts.push({
                      id: props.partID,
                      sessionID: props.sessionID,
                      messageID: props.messageID,
                      type: props.field,
                      text: props.delta,
                    } as Part);
                  } else {
                    const existing = nextParts[partIdx] as Part & { text?: string };
                    nextParts[partIdx] = {
                      ...existing,
                      text: `${existing.text || ''}${props.delta}`,
                    } as Part;
                  }
                  next[msgIdx] = { ...target, parts: nextParts };
                  return next;
                };
                const cachedList = localMessagesCacheRef.current.get(props.sessionID);
                if (cachedList) {
                  localMessagesCacheRef.current.set(props.sessionID, applyDelta(cachedList));
                }
                if (props.sessionID === activeSessionRef.current) {
                  lastEventAtRef.current = Date.now();
                  setMessages(applyDelta);
                }
              }
            } else if (ev.type === 'file.edited' || ev.type === 'file.watcher.updated') {
              if (ev.type === 'file.edited') {
                workspaceMutatedRef.current = true;
              }
              if (watcherRefreshTimerRef.current !== null) {
                window.clearTimeout(watcherRefreshTimerRef.current);
              }
              watcherRefreshTimerRef.current = window.setTimeout(() => {
                watcherRefreshTimerRef.current = null;
                void refreshWorkspaceMeta().then((cnt) => {
                  const activeSid = activeSessionRef.current;
                  const stillBusy = activeSid ? Boolean(busySessionIdsRef.current[activeSid]) : false;
                  if (ev.type === 'file.edited' && !stillBusy && cnt > 0) {
                    workspaceMutatedRef.current = false;
                    setPreviewCommitKey((k) => k + 1);
                  }
                });
              }, 900);
            } else {
              const rawType = (ev as { type: string }).type;
              const rawProps = (ev as { properties?: Record<string, unknown> }).properties || {};
              if (rawType === 'question.asked' || rawType === 'question.v2.asked') {
                const req = rawProps as unknown as PendingQuestionRequest;
                if (req?.id && Array.isArray(req.questions)) {
                  if (req.sessionID === activeSessionRef.current) {
                    lastEventAtRef.current = Date.now();
                  }
                  setPendingQuestions((prev) => {
                    const filtered = prev.filter((item) => item.id !== req.id);
                    return [...filtered, req];
                  });
                }
              } else if (
                rawType === 'question.replied' ||
                rawType === 'question.v2.replied' ||
                rawType === 'question.rejected' ||
                rawType === 'question.v2.rejected'
              ) {
                const requestID = typeof rawProps.requestID === 'string' ? rawProps.requestID : '';
                if (requestID) {
                  setPendingQuestions((prev) => prev.filter((item) => item.id !== requestID));
                }
              } else if (rawType === 'permission.asked' || rawType === 'permission.v2.asked') {
                const perm = rawProps as unknown as PendingPermissionRequest;
                if (perm?.id) {
                  if (perm.sessionID === activeSessionRef.current) {
                    lastEventAtRef.current = Date.now();
                  }
                  setPendingPermissions((prev) => {
                    const filtered = prev.filter((item) => item.id !== perm.id);
                    return [...filtered, perm];
                  });
                }
              } else if (rawType === 'permission.replied' || rawType === 'permission.v2.replied') {
                const requestID = typeof rawProps.requestID === 'string' ? rawProps.requestID : '';
                if (requestID) {
                  setPendingPermissions((prev) => prev.filter((item) => item.id !== requestID));
                }
              }
            }
          }
        } catch {
          if (cancelled) break;
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    };

    void subscribeLoop();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [engineReady, activeOpencodeSlot, loadSessionMessages, refreshWorkspaceMeta, setSessionBusy]);

  useEffect(() => {
    const busyKeys = Object.keys(busySessionIds).filter(
      (id) =>
        busySessionIds[id] &&
        id !== '__new__' &&
        !id.startsWith('agy_') &&
        !id.startsWith('qwen_'),
    );
    if (busyKeys.length === 0) return;

    const interval = window.setInterval(async () => {
      const currentBusy = Object.keys(busySessionIdsRef.current).filter(
        (id) =>
          busySessionIdsRef.current[id] &&
          id !== '__new__' &&
          !id.startsWith('agy_') &&
          !id.startsWith('qwen_'),
      );
      if (currentBusy.length === 0) return;
      if (Date.now() - lastEventAtRef.current < 2500) return;

      for (const sid of currentBusy) {
        const dir =
          sid === activeSessionRef.current
            ? activeDirectoryRef.current
            : sessionDirMapRef.current[sid] || null;
        try {
          const statusRes = await opencode.session.status({
            query: dir ? { directory: dir } : undefined,
          });
          const statusMap = statusRes.data as Record<string, { type?: string }> | undefined;
          const sessionStatus = statusMap?.[sid];
          const latest = await loadSessionMessages(sid, dir);
          if (sid === activeSessionRef.current) {
            await syncPendingPrompts(dir);
          }
          const lastMsg = latest[latest.length - 1];
          const assistantCompleted =
            lastMsg?.info?.role === 'assistant' &&
            Boolean((lastMsg.info.time as { completed?: number } | undefined)?.completed);
          if ((sessionStatus && sessionStatus.type === 'idle') || (!sessionStatus && assistantCompleted)) {
            setSessionBusy(sid, false);
            routeFallbackMapRef.current.delete(sid);
            if (sid === activeSessionRef.current) {
              const htmlCount = await refreshWorkspaceMeta(dir);
              if (workspaceMutatedRef.current || htmlCount > 0) {
                workspaceMutatedRef.current = false;
                if (htmlCount > 0) {
                  setPreviewCommitKey((k) => k + 1);
                }
              }
              const hasArtifactPreview = extractArtifactsFromMessages(latest).some(
                (a) => a.isPreviewable,
              );
              if ((htmlCount > 0 || hasArtifactPreview) && modeRef.current === 'build') {
                if (typeof window !== 'undefined' && window.innerWidth >= 768) {
                  setWorkspaceTab('preview');
                  setShowWorkspacePanel(true);
                } else {
                  setPreviewReadyBanner(true);
                }
              }
            }
          }
        } catch {
          // ignore poll error
        }
      }
    }, 2500);
    return () => window.clearInterval(interval);
  }, [busySessionIds, loadSessionMessages, refreshWorkspaceMeta, syncPendingPrompts, setSessionBusy]);

  useEffect(() => {
    // Gulir daftar chat saja: scrollIntoView ikut menggeser seluruh halaman di WebView
    const list = messagesEndRef.current?.closest('main');
    list?.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
  }, [messages, isBusy]);

  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = 'auto';
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 144)}px`;
  }, [inputText]);

  // Kotak komputer hanya muncul saat tool terakhir di giliran ini menulis/mengedit kode
  const isWritingCode = (() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].info.role === 'user') break;
      const parts = messages[i].parts;
      for (let j = parts.length - 1; j >= 0; j -= 1) {
        const part = parts[j];
        if (part.type === 'tool') return /^(write|edit|multiedit|patch|apply_patch)$/.test(part.tool);
      }
    }
    return false;
  })();

  // App ditutup saat agent masih bekerja di server: buka lagi chat itu
  useEffect(() => {
    if (isBusy && activeSessionId) localStorage.setItem('horus-busy-session', activeSessionId);
  }, [isBusy, activeSessionId]);

  const resumeCheckedRef = useRef(false);
  useEffect(() => {
    if (resumeCheckedRef.current || sessions.length === 0) return;
    resumeCheckedRef.current = true;
    const id = localStorage.getItem('horus-busy-session');
    const session = sessions.find((s) => s.id === id);
    if (!id || !session || activeSessionRef.current) return;
    const dir = sessionDirMap[id] || session.directory;
    void opencode.session
      .status({ query: dir ? { directory: dir } : undefined })
      .then(async (res) => {
        const statusMap = res.data as Record<string, { type?: string }> | undefined;
        for (const [sid, st] of Object.entries(statusMap || {})) {
          if (st?.type && st.type !== 'idle') {
            setSessionBusy(sid, true);
          }
        }
        const type = statusMap?.[id]?.type;
        if (!type || type === 'idle' || activeSessionRef.current) return;
        await handleSelectSession(id);
        setSessionBusy(id, true);
      })
      .catch(() => {});
  }, [sessions, setSessionBusy]);

  const handleSelectSession = async (id: string) => {
    const targetSession = sessions.find((s) => s.id === id);
    const targetDir = sessionDirMap[id] || targetSession?.directory || null;
    workspaceMutatedRef.current = false;
    if (watcherRefreshTimerRef.current !== null) {
      window.clearTimeout(watcherRefreshTimerRef.current);
      watcherRefreshTimerRef.current = null;
    }
    setErrorBanner(null);
    setPreviewReadyBanner(false);
    setThoughtsMessageId(null);
    setSelectedArtifactId(null);
    setWorkspaceHtmlCount(0);
    setPendingAttachments([]);
    setActiveSkillTags([]);
    setActiveAgentTags([]);
    setActiveSessionId(id);
    activeSessionRef.current = id;
    childSessionIdsRef.current.clear();
    childSessionStepsRef.current.clear();
    activeDirectoryRef.current = targetDir;
    setModelPickerOpen(false);
    const cached = localMessagesCacheRef.current.get(id);
    if (cached) {
      setMessages(cached);
    }

    const tasks: Array<Promise<unknown>> = [
      loadSessionMessages(id, targetDir),
      refreshWorkspaceMeta(targetDir),
      syncPendingPrompts(targetDir),
    ];
    if (!id.startsWith('agy_') && !id.startsWith('qwen_')) {
      tasks.push(
        opencode.session
          .status({ query: targetDir ? { directory: targetDir } : undefined })
          .then((res) => {
            const st = (res.data as Record<string, { type?: string }> | undefined)?.[id];
            if (st) {
              setSessionBusy(id, st.type !== 'idle');
            }
          })
          .catch(() => {}),
      );
    }
    await Promise.all(tasks);
  };

  const handleNewChat = () => {
    workspaceMutatedRef.current = false;
    if (watcherRefreshTimerRef.current !== null) {
      window.clearTimeout(watcherRefreshTimerRef.current);
      watcherRefreshTimerRef.current = null;
    }
    setErrorBanner(null);
    setPreviewReadyBanner(false);
    setThoughtsMessageId(null);
    setSelectedArtifactId(null);
    setWorkspaceHtmlCount(0);
    setPendingAttachments([]);
    setActiveSkillTags([]);
    setActiveAgentTags([]);
    setActiveSessionId(null);
    activeSessionRef.current = null;
    activeDirectoryRef.current = null;
    setMessages([]);
    setPlusMenuOpen(false);
    setModeMenuOpen(false);
    setModelPickerOpen(false);
    setWorkspaceRefreshKey((k) => k + 1);
  };

  const handleDeleteSession = async (id: string) => {
    const targetSession = sessions.find((s) => s.id === id);
    const targetDir = sessionDirMap[id] || targetSession?.directory || null;
    try {
      if (!id.startsWith('agy_') && !id.startsWith('qwen_')) {
        await opencode.session.delete({
          path: { id },
          query: targetDir ? { directory: targetDir } : undefined,
        });
        if (targetDir) {
          void fetch(`/api/workspace/session-dir?dir=${encodeURIComponent(targetDir)}`, {
            method: 'DELETE',
          });
        }
      }
      localSessionsRef.current = localSessionsRef.current.filter((s) => s.id !== id);
      localMessagesCacheRef.current.delete(id);
      routeFallbackMapRef.current.delete(id);
      setSessionBusy(id, false);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      setSessionDirMap((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (activeSessionId === id) {
        handleNewChat();
      }
    } catch {
      // ignore
    }
  };

  const buildPendingAttachments = useCallback(async (files: FileList | File[]): Promise<PendingAttachment[]> => {
    const list = Array.from(files).slice(0, 10);
    if (list.length === 0) return [];

    const readAsDataUrl = (file: File) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

    const staged: PendingAttachment[] = [];
    for (const file of list) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setErrorBanner(`Ukuran file "${file.name}" melebihi batas 200 MB.`);
        continue;
      }
      try {
        const mime = inferAttachmentMime(file);
        const isImage = mime.startsWith('image/');
        const shouldReadDataUrl = isImage && INLINE_VISION_IMAGE_MIMES.has(mime) && file.size <= INLINE_PROMPT_FILE_LIMIT;
        const dataUrl = shouldReadDataUrl ? await readAsDataUrl(file) : '';
        staged.push({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || `lampiran-${Date.now()}`,
          mime,
          size: file.size,
          dataUrl,
          isImage,
          file,
        });
      } catch {
        setErrorBanner(`Tidak bisa membaca file "${file.name}".`);
      }
    }
    return staged;
  }, []);

  const handleStageFiles = useCallback(
    async (files: FileList | File[]) => {
      const staged = await buildPendingAttachments(files);
      if (staged.length > 0) {
        setPendingAttachments((prev) => [...prev, ...staged].slice(0, 10));
      }
    },
    [buildPendingAttachments],
  );

  const handleSendMessage = async (
    overrideText?: string,
    overrideMode?: HorusMode,
    overrideAttachments?: PendingAttachment[],
  ) => {
    const activeMode = overrideMode || mode;
    const rawPrompt = (overrideText ?? inputText).trim();
    const attachmentsToSend = overrideAttachments ?? (overrideText ? [] : pendingAttachments);
    const skillsToSend = overrideText || overrideAttachments ? [] : activeSkillTags;
    const taggedAgentsToSend = overrideText || overrideAttachments ? [] : activeAgentTags;
    const taggedPluginsToSend = overrideText || overrideAttachments ? [] : activePluginTags;
    const apksToSend = overrideText || overrideAttachments ? [] : activeApkTags;

    if ((!rawPrompt && attachmentsToSend.length === 0 && taggedPluginsToSend.length === 0 && apksToSend.length === 0) || isBusy) return;

    const promptText =
      rawPrompt ||
      (apksToSend.length > 0
        ? `Tolong analisis dan clone APK ${apksToSend.map((a) => `${a.name} (${a.packageName})`).join(', ')} menjadi aplikasi yang lengkap dan berfungsi semirip mungkin (tampilan, navigasi, ikon, aset, dan fiturnya).`
        : taggedPluginsToSend.length > 0
          ? `Gunakan plugin ${taggedPluginsToSend.map((p) => p.name).join(', ')} untuk membantu proyek ini.`
          : attachmentsToSend.every((a) => a.isImage)
            ? 'Tolong analisis gambar terlampir secara menyeluruh (teks/OCR, elemen visual, detail penting) dan bantu proses sesuai kebutuhan.'
            : 'Tolong analisis semua file terlampir di workspace ini menggunakan analyze_file / analyze_files_batch dan jelaskan isi serta ringkasan pentingnya.');

    let activeModelToUse = selectedModel;
    let effectivePrompt = promptText;
    if (/^\/?agy\s+/i.test(effectivePrompt)) {
      effectivePrompt = effectivePrompt.replace(/^\/?agy\s+/i, '').trim();
      activeModelToUse = ANTIGRAVITY_MODEL_KEY;
    }

    const hasAnyBusyBackground = Object.values(busySessionIdsRef.current).some(Boolean);
    // Auto-router slot switching only applies in local mode when starting a brand-new chat with no active background sessions
    if (
      activeModelToUse !== LOCAL_QWEN_MODEL_KEY &&
      activeModelToUse !== ANTIGRAVITY_MODEL_KEY &&
      autoRouterActive &&
      engineModeRef.current === 'local' &&
      !activeSessionId &&
      !hasAnyBusyBackground
    ) {
      const routed = determineSlotForPrompt(effectivePrompt);
      const currentSlot = getActiveOpencodeSlot();
      if (routed.slotId !== currentSlot) {
        setActiveOpencodeSlot(routed.slotId);
        setActiveOpencodeSlotState(routed.slotId);
        void startOpencodeSlotApi(routed.slotId);
        setSlotSwitchBanner(`Auto-pindah ke ${routed.name} sesuai topik tugas`);
        setTimeout(() => setSlotSwitchBanner(null), 4000);
      }
    }

    const knownAgentSet = new Set(agentOptions.map((a) => a.name));
    const inlineMentions = Array.from(promptText.matchAll(/@([a-z0-9][a-z0-9-]*)/gi))
      .map((m) => m[1].toLowerCase())
      .filter((name) => knownAgentSet.has(name));
    const agentsToSend = Array.from(new Set([...taggedAgentsToSend, ...inlineMentions]));

    const activeCatalogMap = new Map(
      pluginCatalogOptions.filter((p) => p.enabled).map((p) => [p.id.toLowerCase(), { id: p.id, name: p.name }]),
    );
    const inlineSlashPlugins = Array.from(promptText.matchAll(/(?:^|\s)\/([a-z0-9][a-z0-9-]*)/gi))
      .map((m) => activeCatalogMap.get(m[1].toLowerCase()))
      .filter((p): p is { id: string; name: string } => Boolean(p));
    const pluginsMap = new Map<string, { id: string; name: string }>();
    for (const p of [...taggedPluginsToSend, ...inlineSlashPlugins]) {
      pluginsMap.set(p.id, p);
    }
    const pluginsToSend = Array.from(pluginsMap.values());

    setErrorBanner(null);
    setPreviewReadyBanner(false);
    setPlusMenuOpen(false);
    setModeMenuOpen(false);
    if (!overrideText && !overrideAttachments) {
      setInputText('');
      setPendingAttachments([]);
      setActiveSkillTags([]);
      setActiveAgentTags([]);
      setActivePluginTags([]);
      setActiveApkTags([]);
    }
    const startedSessionAtClick = activeSessionId;
    let trackedBusyKey = startedSessionAtClick || '__new__';
    setSessionBusy(trackedBusyKey, true);

    const optimisticId = `optimistic-${Date.now()}`;
    const persistedPreviewTags = attachmentsToSend
      .filter((a) => !a.isImage)
      .map((a) => ({
        name: a.name,
        mime: a.mime,
        size: a.size,
      }));
    const persistedApkTags = apksToSend.map((a) => ({
      packageName: a.packageName,
      name: a.name,
      versionName: a.versionName,
      icon: a.icon,
    }));
    const hasPreviewTagMetadata =
      pluginsToSend.length > 0 ||
      skillsToSend.length > 0 ||
      taggedAgentsToSend.length > 0 ||
      persistedApkTags.length > 0 ||
      persistedPreviewTags.length > 0;
    const previewTagMetadata = {
      ...(pluginsToSend.length > 0 ? { horusPlugins: pluginsToSend } : {}),
      ...(skillsToSend.length > 0 ? { horusSkills: skillsToSend } : {}),
      ...(taggedAgentsToSend.length > 0 ? { horusAgents: taggedAgentsToSend } : {}),
      ...(persistedApkTags.length > 0 ? { horusApks: persistedApkTags } : {}),
      ...(persistedPreviewTags.length > 0 ? { horusFiles: persistedPreviewTags } : {}),
    };
    const instantOptimisticParts: Part[] = [
      ...attachmentsToSend
        .filter((att) => att.isImage && Boolean(att.dataUrl))
        .map((att, idx) => ({
          id: `${optimisticId}-file-${idx}`,
          sessionID: activeSessionId || optimisticId,
          messageID: optimisticId,
          type: 'file' as const,
          mime: att.mime,
          filename: att.name,
          url: att.dataUrl,
        })) as Part[],
      ...(hasPreviewTagMetadata
        ? ([
            {
              id: `${optimisticId}-tags`,
              sessionID: activeSessionId || optimisticId,
              messageID: optimisticId,
              type: 'text',
              synthetic: true,
              ignored: true,
              text: '[horus-tags]',
              metadata: previewTagMetadata,
            },
          ] as Part[])
        : []),
      ...(rawPrompt
        ? ([
            {
              id: `${optimisticId}-part`,
              sessionID: activeSessionId || optimisticId,
              messageID: optimisticId,
              type: 'text',
              text: rawPrompt,
            },
          ] as Part[])
        : []),
    ];

    const optimisticUserEntry: ChatMessageEntry = {
      info: {
        id: optimisticId,
        sessionID: startedSessionAtClick || optimisticId,
        role: 'user',
        time: { created: Date.now() },
      } as ChatMessageEntry['info'],
      parts: instantOptimisticParts,
    };

    setMessages((prev) => [...prev, optimisticUserEntry]);

    const uploadAttachmentsToWorkspace = async (
      targetDir: string,
      items: PendingAttachment[],
    ): Promise<Array<{ name: string; relativePath: string; mime: string; size: number }>> => {
      const uploadedList: Array<{ name: string; relativePath: string; mime: string; size: number }> = [];
      const streamCandidates = items.filter((a) => Boolean(a.file));
      const legacyBase64Candidates = items.filter((a) => !a.file && Boolean(a.dataUrl));

      for (const att of streamCandidates) {
        const params = new URLSearchParams({
          dir: targetDir,
          folder: 'uploads',
          name: att.name,
          mime: att.mime,
        });
        const streamRes = await fetch(`/api/workspace/upload-stream?${params.toString()}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: att.file,
        });
        if (!streamRes.ok) {
          const errJson = (await streamRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Gagal mengunggah file "${att.name}".`);
        }
        const streamData = (await streamRes.json()) as {
          uploaded?: { name: string; relativePath: string; mime: string; size: number };
        };
        if (streamData.uploaded) {
          uploadedList.push(streamData.uploaded);
        }
      }

      if (legacyBase64Candidates.length > 0) {
        const uploadRes = await fetch('/api/workspace/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            directory: targetDir,
            folder: 'uploads',
            files: legacyBase64Candidates.map((a) => ({
              name: a.name,
              mime: a.mime,
              base64: a.dataUrl,
            })),
          }),
        });
        if (!uploadRes.ok) {
          const errJson = (await uploadRes.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Gagal mengunggah lampiran ke workspace.');
        }
        const uploadData = (await uploadRes.json()) as {
          uploaded?: Array<{ name: string; relativePath: string; mime: string; size: number }>;
        };
        uploadedList.push(...(uploadData.uploaded || []));
      }

      if (uploadedList.length > 0) {
        void refreshWorkspaceMeta(targetDir);
      }
      return uploadedList;
    };

    try {
      if (selectedModel === LOCAL_QWEN_MODEL_KEY) {
        let localSessionId = startedSessionAtClick;
        let localTargetDir = localSessionId
          ? sessionDirMapRef.current[localSessionId] || activeSessionDirectory
          : null;

        if (!localSessionId) {
          localSessionId = `qwen_${Date.now()}`;
          const now = Date.now();
          const newLocalSession: Session = {
            id: localSessionId,
            title: promptText.slice(0, 48) || 'Qwen Local',
            time: { created: now, updated: now },
          } as Session;
          localSessionsRef.current = [newLocalSession, ...localSessionsRef.current];
          setSessions((prev) => [newLocalSession, ...prev]);
          setActiveSessionId(localSessionId);
          activeSessionRef.current = localSessionId;
          setSessionBusy(trackedBusyKey, false);
          trackedBusyKey = localSessionId;
          setSessionBusy(trackedBusyKey, true);
        }

        let extractedFileContext = '';
        if (attachmentsToSend.length > 0 || apksToSend.length > 0) {
          if (!localTargetDir) {
            const dirRes = await fetch('/api/workspace/session-dir', { method: 'POST' });
            if (dirRes.ok) {
              const dirData = (await dirRes.json()) as { directory?: string };
              if (dirData.directory) {
                localTargetDir = dirData.directory;
                setSessionDirMap((prev) => ({ ...prev, [localSessionId!]: localTargetDir! }));
                sessionDirMapRef.current = { ...sessionDirMapRef.current, [localSessionId]: localTargetDir };
                activeDirectoryRef.current = localTargetDir;
              }
            }
          }
          if (localTargetDir) {
            if (attachmentsToSend.length > 0) {
              const uploaded = await uploadAttachmentsToWorkspace(localTargetDir, attachmentsToSend);
              if (uploaded.length > 0) {
                const analyzeRes = await fetch('/api/agent/analyze-files-batch', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    directory: localTargetDir,
                    filePaths: uploaded.map((u) => u.relativePath),
                  }),
                }).catch(() => null);
                if (analyzeRes?.ok) {
                  const aJson = (await analyzeRes.json()) as { report?: string };
                  if (aJson.report) extractedFileContext = `\n\n[ISI FILE TERLAMPIR]\n${aJson.report}`;
                }
              }
            }
            for (const apkItem of apksToSend) {
              const exported = await exportPhoneApkToWorkspace({ apk: apkItem, sessionDir: localTargetDir });
              if (exported.report) {
                extractedFileContext += `\n\n[APK HP: ${apkItem.name} (${apkItem.packageName})]\n${exported.report.slice(0, 10000)}`;
              }
            }
          }
        }

        const baseLocalList = [
          ...(localMessagesCacheRef.current.get(localSessionId) || messages.filter((m) => m.info.id !== optimisticId)),
          {
            ...optimisticUserEntry,
            info: { ...optimisticUserEntry.info, sessionID: localSessionId },
            parts: optimisticUserEntry.parts.map((p) => ({ ...p, sessionID: localSessionId })),
          },
        ];
        localMessagesCacheRef.current.set(localSessionId, baseLocalList);
        if (activeSessionRef.current === localSessionId) {
          setMessages(baseLocalList);
        }

        const previousLocalMessages = baseLocalList
          .slice(0, -1)
          .filter((entry) => entry.info.role === 'user' || entry.info.role === 'assistant')
          .slice(-12)
          .map((entry) => ({
            role: entry.info.role as 'user' | 'assistant',
            content: entry.parts
              .filter((part) => part.type === 'text')
              .map((part) => part.text || '')
              .join('\n')
              .trim(),
          }))
          .filter((entry) => entry.content);

        const startedAt = Date.now();
        const qwenResult = await chatWithLocalQwenDetailed([
          { role: 'system', content: MODE_SYSTEM_PROMPTS[activeMode] },
          ...previousLocalMessages,
          { role: 'user', content: `${promptText}${extractedFileContext}` },
        ]);
        const completedAt = Date.now();
        const assistantId = `local-qwen-${completedAt}`;
        const assistantParts: Part[] = [];
        if (qwenResult.thinking) {
          assistantParts.push({
            id: `${assistantId}-reasoning`,
            sessionID: localSessionId,
            messageID: assistantId,
            type: 'reasoning',
            text: qwenResult.thinking,
            time: { start: startedAt, end: completedAt },
          } as Part);
        }
        assistantParts.push({
          id: `${assistantId}-part`,
          sessionID: localSessionId,
          messageID: assistantId,
          type: 'text',
          text: qwenResult.content,
        } as Part);
        const assistantEntry: ChatMessageEntry = {
          info: {
            id: assistantId,
            sessionID: localSessionId,
            role: 'assistant',
            time: { created: startedAt, completed: completedAt },
          } as ChatMessageEntry['info'],
          parts: assistantParts,
        };
        const updatedList = [...(localMessagesCacheRef.current.get(localSessionId) || baseLocalList), assistantEntry];
        localMessagesCacheRef.current.set(localSessionId, updatedList);
        if (activeSessionRef.current === localSessionId) {
          setMessages(updatedList);
          const hasPreview = extractArtifactsFromMessages(updatedList).some((a) => a.isPreviewable);
          if (hasPreview && activeMode === 'build') {
            if (typeof window !== 'undefined' && window.innerWidth >= 768) {
              setWorkspaceTab('preview');
              setShowWorkspacePanel(true);
            } else {
              setPreviewReadyBanner(true);
            }
          }
        }
        setSessionBusy(localSessionId, false);
        return;
      }

      if (activeModelToUse === ANTIGRAVITY_MODEL_KEY) {
        let currentUser = googleUser;
        if (!currentUser) {
          try {
            setGoogleAuthLoading(true);
            currentUser = await signInWithGoogle();
            setGoogleUser(currentUser);
          } catch {
            setGoogleAuthLoading(false);
            throw new Error('Login Akun Google diperlukan untuk menjalankan Antigravity Agent.');
          } finally {
            setGoogleAuthLoading(false);
          }
        }

        const idToken = currentUser ? await currentUser.getIdToken() : null;
        let antSessionId = startedSessionAtClick;
        let antTargetDir = antSessionId
          ? sessionDirMapRef.current[antSessionId] || activeSessionDirectory
          : null;

        if (!antSessionId) {
          antSessionId = `agy_${Date.now()}`;
          const now = Date.now();
          const newAntSession: Session = {
            id: antSessionId,
            title: promptText.slice(0, 48) || 'Antigravity CLI',
            time: { created: now, updated: now },
          } as Session;
          localSessionsRef.current = [newAntSession, ...localSessionsRef.current];
          setSessions((prev) => [newAntSession, ...prev]);
          setActiveSessionId(antSessionId);
          activeSessionRef.current = antSessionId;
          setSessionBusy(trackedBusyKey, false);
          trackedBusyKey = antSessionId;
          setSessionBusy(trackedBusyKey, true);
        }

        let antFileContext = '';
        let antRunReport = '';
        if (attachmentsToSend.length > 0 || apksToSend.length > 0) {
          if (!antTargetDir) {
            const dirRes = await fetch('/api/workspace/session-dir', { method: 'POST' });
            if (dirRes.ok) {
              const dirData = (await dirRes.json()) as { directory?: string };
              if (dirData.directory) {
                antTargetDir = dirData.directory;
                setSessionDirMap((prev) => ({ ...prev, [antSessionId!]: antTargetDir! }));
                sessionDirMapRef.current = { ...sessionDirMapRef.current, [antSessionId]: antTargetDir };
                activeDirectoryRef.current = antTargetDir;
              }
            }
          }
          if (antTargetDir) {
            let firstNonImageRel = '';
            if (attachmentsToSend.length > 0) {
              const uploaded = await uploadAttachmentsToWorkspace(antTargetDir, attachmentsToSend);
              const nonImages = uploaded.filter((u) => !INLINE_VISION_IMAGE_MIMES.has(u.mime));
              if (nonImages.length > 0) {
                firstNonImageRel = nonImages[0].relativePath;
                const analyzeRes = await fetch('/api/agent/analyze-files-batch', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    directory: antTargetDir,
                    filePaths: nonImages.map((u) => u.relativePath),
                  }),
                }).catch(() => null);
                if (analyzeRes?.ok) {
                  const aJson = (await analyzeRes.json()) as { report?: string };
                  if (aJson.report) antFileContext = `\n\n[ISI FILE TERLAMPIR DI WORKSPACE]\n${aJson.report}`;
                }
              }
            }
            for (const apkItem of apksToSend) {
              const exported = await exportPhoneApkToWorkspace({ apk: apkItem, sessionDir: antTargetDir });
              if (exported.report) {
                antFileContext += `\n\n[APK HP: ${apkItem.name} (${apkItem.packageName})]\n${exported.report.slice(0, 12000)}`;
              }
            }
            if (firstNonImageRel && /\b(jalanin|jalankan|run|serve|preview|buka)\b/i.test(effectivePrompt)) {
              const runRes = await fetch('/api/agent/run-app-preview', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  directory: antTargetDir,
                  targetPath: firstNonImageRel,
                }),
              }).catch(() => null);
              if (runRes?.ok) {
                const rJson = (await runRes.json()) as { report?: string };
                if (rJson.report) {
                  antRunReport = `\n\n[STATUS PREVIEW WORKSPACE]\n${rJson.report}`;
                  const cnt = await refreshWorkspaceMeta(antTargetDir);
                  if (cnt > 0 && typeof window !== 'undefined') {
                    if (window.innerWidth >= 768) {
                      setWorkspaceTab('preview');
                      setShowWorkspacePanel(true);
                    } else {
                      setPreviewReadyBanner(true);
                    }
                  }
                }
              }
            }
          }
        }

        const baseAntList = [
          ...(localMessagesCacheRef.current.get(antSessionId) || messages.filter((m) => m.info.id !== optimisticId)),
          {
            ...optimisticUserEntry,
            info: { ...optimisticUserEntry.info, sessionID: antSessionId },
            parts: optimisticUserEntry.parts.map((p) => ({ ...p, sessionID: antSessionId })),
          },
        ];
        localMessagesCacheRef.current.set(antSessionId, baseAntList);
        if (activeSessionRef.current === antSessionId) {
          setMessages(baseAntList);
        }

        const res = await chatWithAntigravity(`${effectivePrompt}${antFileContext}${antRunReport}`, {
          attachments: attachmentsToSend.filter((a) => a.isImage && Boolean(a.dataUrl)),
          idToken,
        });

        const assistantId = `antigravity-${Date.now()}`;
        const assistantParts: Part[] = [];

        // CLI invocation tool part
        const cliCallId = `agy-cli-${Date.now()}`;
        assistantParts.push({
          id: `${assistantId}-init-tool`,
          sessionID: antSessionId,
          messageID: assistantId,
          type: 'tool',
          tool: 'bash',
          callID: cliCallId,
          state: {
            status: 'completed',
            input: { command: `agy run "${effectivePrompt.slice(0, 100).replace(/\n/g, ' ')}"` },
            output: `[agy] Initializing Antigravity Agent in Google Remote Linux Sandbox...\n[agy] Environment: remote\n[agy] Provider: Google Account (${currentUser?.email || 'authenticated'})\n[agy] Status: Connected`,
          },
        } as unknown as Part);

        // Individual steps as tool parts
        if (Array.isArray(res.steps)) {
          res.steps.forEach((step, sIdx) => {
            const stepCallId = `agy-step-${sIdx}-${Date.now()}`;
            if (step.type === 'code_execution') {
              assistantParts.push({
                id: `${assistantId}-step-${sIdx}`,
                sessionID: antSessionId,
                messageID: assistantId,
                type: 'tool',
                tool: 'bash',
                callID: stepCallId,
                state: {
                  status: 'completed',
                  input: { command: 'agy exec --sandbox python3/sh' },
                  output: step.text || 'Process exited with code 0 in remote sandbox.',
                },
              } as unknown as Part);
            } else if (step.type === 'google_search') {
              assistantParts.push({
                id: `${assistantId}-step-${sIdx}`,
                sessionID: antSessionId,
                messageID: assistantId,
                type: 'tool',
                tool: 'search',
                callID: stepCallId,
                state: {
                  status: 'completed',
                  input: { query: effectivePrompt.slice(0, 80) },
                  output: step.text || 'Google Search results retrieved.',
                },
              } as unknown as Part);
            } else if (step.type === 'thought') {
              assistantParts.push({
                id: `${assistantId}-step-${sIdx}`,
                sessionID: antSessionId,
                messageID: assistantId,
                type: 'reasoning',
                text: step.text || 'Penalaran model agy...',
              } as unknown as Part);
            }
          });
        }

        // Final text response
        assistantParts.push({
          id: `${assistantId}-text`,
          sessionID: antSessionId,
          messageID: assistantId,
          type: 'text',
          text: res.text,
        } as Part);

        const assistantEntry: ChatMessageEntry = {
          info: {
            id: assistantId,
            sessionID: antSessionId,
            role: 'assistant',
            time: { created: Date.now(), completed: Date.now() },
          } as ChatMessageEntry['info'],
          parts: assistantParts,
        };
        const updatedList = [...(localMessagesCacheRef.current.get(antSessionId) || baseAntList), assistantEntry];
        localMessagesCacheRef.current.set(antSessionId, updatedList);
        if (activeSessionRef.current === antSessionId) {
          setMessages(updatedList);
          const hasPreview = extractArtifactsFromMessages(updatedList).some((a) => a.isPreviewable);
          if (hasPreview && activeMode === 'build') {
            if (typeof window !== 'undefined' && window.innerWidth >= 768) {
              setWorkspaceTab('preview');
              setShowWorkspacePanel(true);
            } else {
              setPreviewReadyBanner(true);
            }
          }
        }
        setSessionBusy(antSessionId, false);
        return;
      }

      let activeModelOptions = modelOptions;
      if (!engineReadyRef.current || activeModelOptions.length === 0) {
        const deadline = Date.now() + 75000;
        while (Date.now() < deadline) {
          try {
            const hRes = await fetch(`/api/health?slot=${getActiveOpencodeSlot()}`);
            if (hRes.ok) {
              const hData = (await hRes.json()) as { status?: string; mode?: 'remote' | 'local' };
              if (hData.mode === 'remote' || hData.mode === 'local') {
                engineModeRef.current = hData.mode;
                setEngineMode(hData.mode);
              }
              if (hData.status === 'ready') {
                engineReadyRef.current = true;
                setEngineReady(true);
                break;
              }
            }
          } catch {
            // keep polling while engine warms up
          }
          await new Promise((r) => setTimeout(r, 600));
        }
        if (activeModelOptions.length === 0) {
          const loaded = await loadProviders();
          if (loaded) {
            activeModelOptions = extractModelOptions(loaded);
          }
        }
      }

      let targetSessionId = startedSessionAtClick;
      let targetDirectory = startedSessionAtClick
        ? sessionDirMapRef.current[startedSessionAtClick] || activeSessionDirectory
        : null;

      if (!targetSessionId) {
        const dirRes = await fetch('/api/workspace/session-dir', { method: 'POST' });
        if (!dirRes.ok) {
          throw new Error('Tidak dapat menyiapkan folder khusus untuk chat baru.');
        }
        const dirData = (await dirRes.json()) as { directory?: string };
        if (!dirData.directory) {
          throw new Error('Folder workspace chat gagal dibuat.');
        }
        targetDirectory = dirData.directory;

        const created = await opencode.session.create({
          query: { directory: targetDirectory },
          body: { title: promptText.slice(0, 48) },
        });
        if (created.error || !created.data?.id) {
          throw new Error('Tidak dapat memulai sesi Horus baru.');
        }
        targetSessionId = created.data.id;
        setSessionDirMap((prev) => ({ ...prev, [targetSessionId!]: targetDirectory! }));
        sessionDirMapRef.current = { ...sessionDirMapRef.current, [targetSessionId]: targetDirectory };
        setSessionBusy(trackedBusyKey, false);
        trackedBusyKey = targetSessionId;
        setSessionBusy(trackedBusyKey, true);
        if (activeSessionRef.current === null || activeSessionRef.current === startedSessionAtClick) {
          setActiveSessionId(targetSessionId);
          activeSessionRef.current = targetSessionId;
          activeDirectoryRef.current = targetDirectory;
          setMessages((prev) =>
            prev.map((m) =>
              m?.info?.id === optimisticId
                ? {
                    ...m,
                    info: { ...m.info, sessionID: targetSessionId! },
                    parts: m.parts.map((p) => ({ ...p, sessionID: targetSessionId! })),
                  }
                : m,
            ),
          );
        }
        void loadSessions();
      }

      let uploadedFiles: Array<{
        name: string;
        relativePath: string;
        mime: string;
        size: number;
      }> = [];

      if (attachmentsToSend.length > 0) {
        if (!targetDirectory) {
          const dirRes = await fetch('/api/workspace/session-dir', { method: 'POST' });
          if (!dirRes.ok) {
            throw new Error('Tidak dapat menyiapkan folder workspace untuk file terlampir.');
          }
          const dirData = (await dirRes.json()) as { directory?: string };
          if (!dirData.directory) {
            throw new Error('Folder workspace untuk file gagal dibuat.');
          }
          targetDirectory = dirData.directory;
          if (targetSessionId) {
            setSessionDirMap((prev) => ({ ...prev, [targetSessionId!]: targetDirectory! }));
            sessionDirMapRef.current = { ...sessionDirMapRef.current, [targetSessionId]: targetDirectory };
            if (activeSessionRef.current === targetSessionId) {
              activeDirectoryRef.current = targetDirectory;
            }
          }
        }

        uploadedFiles = await uploadAttachmentsToWorkspace(targetDirectory, attachmentsToSend);
      }

      let exportedApks: Array<{
        apk: PhoneApkItem;
        apkPath: string;
        iconPath?: string;
        extractDirRel?: string;
        blueprintRel?: string;
        uiGuideRel?: string;
        tokensRel?: string;
        hybridEntryRel?: string;
        decompiledLayoutsCount?: number;
        convertedSvgsCount?: number;
        report?: string;
      }> = [];

      if (apksToSend.length > 0) {
        if (!targetDirectory) {
          const dirRes = await fetch('/api/workspace/session-dir', { method: 'POST' });
          if (!dirRes.ok) {
            throw new Error('Tidak dapat menyiapkan folder workspace untuk APK terlampir.');
          }
          const dirData = (await dirRes.json()) as { directory?: string };
          if (!dirData.directory) {
            throw new Error('Folder workspace untuk APK gagal dibuat.');
          }
          targetDirectory = dirData.directory;
          if (targetSessionId) {
            setSessionDirMap((prev) => ({ ...prev, [targetSessionId!]: targetDirectory! }));
            sessionDirMapRef.current = { ...sessionDirMapRef.current, [targetSessionId]: targetDirectory };
            if (activeSessionRef.current === targetSessionId) {
              activeDirectoryRef.current = targetDirectory;
            }
          }
        }
        for (const apkItem of apksToSend) {
          const exported = await exportPhoneApkToWorkspace({
            apk: apkItem,
            sessionDir: targetDirectory,
          });
          exportedApks.push({ apk: apkItem, ...exported });
        }
        void refreshWorkspaceMeta(targetDirectory);
      }

      const persistedFileTags = attachmentsToSend
        .filter((a) => !a.isImage)
        .map((a) => ({
          name: a.name,
          mime: a.mime,
          size: a.size,
        }));

      const internalInstructions = [
        pluginsToSend.length > 0
          ? `[Gunakan plugin aktif: ${pluginsToSend.map((p) => `${p.name} (id: ${p.id})`).join(', ')}. Baca panduan & konfigurasi plugin via tool backend_plugins_list bila tersedia dan terapkan integrasi/fiturnya secara langsung.]`
          : '',
        agentsToSend.length > 0
          ? `[Panggil & delegasikan ke subagent spesialis via task tool: ${agentsToSend.map((a) => `@${a}`).join(', ')}]`
          : '',
        skillsToSend.length > 0
          ? `[Gunakan skill OpenCode: ${skillsToSend.join(', ')}]`
          : '',
        uploadedFiles.length > 0
          ? `[Lampiran tersimpan di workspace: ${uploadedFiles.map((f) => `${f.relativePath} (${formatFileSize(f.size)}, ${f.mime})`).join(', ')}. Kamu menerima file jenis APA PUN lewat path tersebut: gunakan \`analyze_file\` / \`analyze_files_batch\` untuk membaca isinya, \`extract_archive\` bila berbentuk .zip/.tar/.tgz/.gz, dan \`run_app_preview\` bila pengguna meminta menjalankan, mengetes, atau membuka aplikasi/kode yang dikirim di Preview.]`
          : '',
        exportedApks.length > 0
          ? `[MISI CLONE APK 100% IDENTIK — APK dari HP pengguna sudah ditarik & di-decompile ke workspace:\n${exportedApks
              .map(
                (item) =>
                  `- ${item.apk.name} (${item.apk.packageName} v${item.apk.versionName || '?'}): APK="${item.apkPath}"${item.iconPath ? `, Icon="${item.iconPath}"` : ''}${item.blueprintRel ? `, Blueprint="${item.blueprintRel}"` : ''}${item.uiGuideRel ? `, DesignGuide="${item.uiGuideRel}"` : ''}${item.tokensRel ? `, Tokens="${item.tokensRel}"` : ''}${item.hybridEntryRel ? `, HybridWeb="${item.hybridEntryRel}"` : ''} (Layouts: ${item.decompiledLayoutsCount ?? 0}, SVGs: ${item.convertedSvgsCount ?? 0})`,
              )
              .join('\n')}\nWAJIB IKUTI PROSEDUR CLONE 100% PRESISI:\n1. Bangun ulang aplikasi agar TAMPILAN, WARNA HEX, IKON/LOGO, TIPOGRAFI, NAVIGASI TAB/MENU, KARTU, & TATA LETAKNYA 100% SAMA persis dengan APK aslinya (JANGAN buat desain generik yang beda!).\n2. Baca \`CLONE_BLUEPRINT.md\`, \`decompiled/UI_COPY_AND_COLORS.md\`, \`decompiled/design-tokens.json\`, file XML di \`decompiled/res/layout/\` & \`menu/\`, serta ikon SVG hasil konversi di \`decompiled/svg/\` dan gambar di \`res/\` atau \`assets/\`.\n3. Jika APK memakai Compose/Flutter/Native tanpa layout XML atau butuh melihat tampilan layar aslinya secara visual, panggil tool \`device_inspect_app_ui\` untuk mengambil screenshot & struktur UI langsung dari HP!\n4. Salin & gunakan ikon asli, logo, SVG, dan font hasil ekstraksi ke dalam project clone.\n5. Jalankan \`run_app_preview\` + \`web_screenshot\` (device: "mobile") dan periksa screenshot untuk memastikan tampilannya benar-benar identik 100%, lalu panggil \`build_apk\` dengan \`iconPath\` diisi ke ikon asli APK bila user ingin langsung meng-install APK clone-nya.]`
          : '',
      ].filter(Boolean);

      const hasTagMetadata =
        pluginsToSend.length > 0 ||
        skillsToSend.length > 0 ||
        taggedAgentsToSend.length > 0 ||
        persistedApkTags.length > 0 ||
        persistedFileTags.length > 0;
      const tagMetadata = {
        ...(pluginsToSend.length > 0 ? { horusPlugins: pluginsToSend } : {}),
        ...(skillsToSend.length > 0 ? { horusSkills: skillsToSend } : {}),
        ...(taggedAgentsToSend.length > 0 ? { horusAgents: taggedAgentsToSend } : {}),
        ...(persistedApkTags.length > 0 ? { horusApks: persistedApkTags } : {}),
        ...(persistedFileTags.length > 0 ? { horusFiles: persistedFileTags } : {}),
      };

      const promptParts: Array<
        | {
            type: 'text';
            text: string;
            synthetic?: boolean;
            ignored?: boolean;
            metadata?: Record<string, unknown>;
          }
        | { type: 'file'; mime: string; filename: string; url: string }
        | { type: 'agent'; name: string }
      > = [];

      if (rawPrompt) {
        promptParts.push({ type: 'text', text: rawPrompt });
      } else {
        promptParts.push({
          type: 'text',
          synthetic: true,
          text: promptText,
          ...(hasTagMetadata ? { metadata: tagMetadata } : {}),
        });
      }

      if (rawPrompt && hasTagMetadata) {
        promptParts.push({
          type: 'text',
          synthetic: true,
          ignored: true,
          text: '[horus-tags]',
          metadata: tagMetadata,
        });
      }

      for (const name of agentsToSend) {
        promptParts.push({ type: 'agent', name });
      }

      // Only pass inline dataUrl file parts for standard web images; all other file types
      // (ZIP, HTML, TSX, PY, PDF, APK, DOCX, audio/video, binary, etc.) are read/run safely
      // from their workspace path under uploads/ to avoid provider MIME rejections.
      for (const att of attachmentsToSend) {
        if (
          att.isImage &&
          INLINE_VISION_IMAGE_MIMES.has(att.mime) &&
          att.size <= INLINE_PROMPT_FILE_LIMIT &&
          att.dataUrl
        ) {
          promptParts.push({
            type: 'file',
            mime: att.mime,
            filename: att.name,
            url: att.dataUrl,
          });
        }
      }

      const routeResult = resolveHorusRoute(selectedModel, activeModelOptions, {
        prompt: promptText,
        mode: activeMode,
        attachments: attachmentsToSend.map((a) => ({
          name: a.name,
          mime: a.mime,
          isImage: a.isImage,
        })),
        hasAgentOrPluginTags: agentsToSend.length > 0 || pluginsToSend.length > 0,
      });

      const candidates = [routeResult.primary, ...routeResult.fallbacks].filter(
        (m): m is ModelOption => Boolean(m),
      );

      const combinedSystemPrompt =
        internalInstructions.length > 0
          ? `${MODE_SYSTEM_PROMPTS[activeMode]}\n\nKONTEKS PESAN PENGGUNA SAAT INI:\n${internalInstructions.join('\n')}`
          : MODE_SYSTEM_PROMPTS[activeMode];

      let sent = false;
      let lastErrorMsg = 'Gagal mengirim pesan ke OpenCode.';

      if (candidates.length === 0) {
        const [providerID, ...modelRest] = (selectedModel || '').split('/');
        const modelID = modelRest.join('/');
        const modelParam =
          providerID && modelID && !isHorusModelId(selectedModel)
            ? { providerID, modelID }
            : undefined;
        const promptRes = await opencode.session.promptAsync({
          path: { id: targetSessionId },
          query: targetDirectory ? { directory: targetDirectory } : undefined,
          body: {
            model: modelParam,
            system: combinedSystemPrompt,
            parts: promptParts,
          },
        });
        if (promptRes.error) {
          const errObj = promptRes.error as { data?: { message?: string }; message?: string };
          throw new Error(errObj?.data?.message || errObj?.message || lastErrorMsg);
        }
        sent = true;
      } else {
        for (let idx = 0; idx < candidates.length; idx += 1) {
          const candidate = candidates[idx];
          const candidateParts = candidate.capabilities.image
            ? promptParts
            : promptParts.filter((p) => p.type !== 'file');
          routeFallbackMapRef.current.set(targetSessionId, {
            sessionID: targetSessionId,
            directory: targetDirectory || undefined,
            system: combinedSystemPrompt,
            parts: promptParts,
            candidates,
            attemptIndex: idx,
            hasAssistantOutput: false,
          });

          const promptRes = await opencode.session.promptAsync({
            path: { id: targetSessionId },
            query: targetDirectory ? { directory: targetDirectory } : undefined,
            body: {
              model: {
                providerID: candidate.providerID,
                modelID: candidate.modelID,
              },
              system: combinedSystemPrompt,
              parts: candidateParts,
            },
          });

          if (!promptRes.error) {
            sent = true;
            break;
          }
          const errObj = promptRes.error as { data?: { message?: string }; message?: string };
          lastErrorMsg = errObj?.data?.message || errObj?.message || lastErrorMsg;
        }
      }

      if (!sent) {
        throw new Error(lastErrorMsg);
      }
    } catch (err) {
      routeFallbackMapRef.current.delete(trackedBusyKey);
      setSessionBusy(trackedBusyKey, false);
      const errMsg = err instanceof Error ? err.message : String(err);
      if (/reconnecting|socket hang up|ECONNRESET|ETIMEDOUT|proxy error/i.test(errMsg)) {
        await new Promise((r) => setTimeout(r, 1800));
        return handleSendMessage(rawPrompt, overrideMode, attachmentsToSend);
      }
      if (activeSessionRef.current === trackedBusyKey || trackedBusyKey === '__new__') {
        setMessages((prev) => prev.filter((m) => m?.info?.id !== optimisticId));
        if (!overrideText && !overrideAttachments) {
          setInputText(rawPrompt);
          setPendingAttachments(attachmentsToSend);
          setActiveSkillTags(skillsToSend);
          setActiveAgentTags(taggedAgentsToSend);
          setActivePluginTags(taggedPluginsToSend);
          setActiveApkTags(apksToSend);
        }
        setErrorBanner(errMsg || 'Gagal mengirim pesan ke Horus.');
      }
    }
  };

  const activeQuestionRequest = useMemo(() => {
    if (!activeSessionId) return null;
    return pendingQuestions.find((q) => q.sessionID === activeSessionId) || null;
  }, [pendingQuestions, activeSessionId]);

  const activePermissionRequest = useMemo(() => {
    if (!activeSessionId) return null;
    return pendingPermissions.find((p) => p.sessionID === activeSessionId) || null;
  }, [pendingPermissions, activeSessionId]);

  const handleReplyQuestion = useCallback(
    async (requestID: string, answers: string[][]) => {
      const target = pendingQuestions.find((q) => q.id === requestID);
      const targetSid = target?.sessionID || activeSessionRef.current;
      const dir =
        (target?.sessionID ? sessionDirMap[target.sessionID] : null) ||
        activeDirectoryRef.current;
      setErrorBanner(null);
      setPendingQuestions((prev) => prev.filter((q) => q.id !== requestID));
      try {
        await replyToQuestion(requestID, answers, dir);
        lastEventAtRef.current = Date.now();
        setSessionBusy(targetSid, true);
      } catch (err) {
        if (target) {
          setPendingQuestions((prev) => [...prev, target]);
        }
        setErrorBanner(
          err instanceof Error ? err.message : 'Gagal mengirim jawaban ke Horus.',
        );
      }
    },
    [pendingQuestions, sessionDirMap, setSessionBusy],
  );

  const handleRejectQuestion = useCallback(
    async (requestID: string) => {
      const target = pendingQuestions.find((q) => q.id === requestID);
      const targetSid = target?.sessionID || activeSessionRef.current;
      const dir =
        (target?.sessionID ? sessionDirMap[target.sessionID] : null) ||
        activeDirectoryRef.current;
      setErrorBanner(null);
      setPendingQuestions((prev) => prev.filter((q) => q.id !== requestID));
      try {
        await rejectQuestion(requestID, dir);
        lastEventAtRef.current = Date.now();
        setSessionBusy(targetSid, true);
      } catch (err) {
        if (target) {
          setPendingQuestions((prev) => [...prev, target]);
        }
        setErrorBanner(
          err instanceof Error ? err.message : 'Gagal melewati pertanyaan.',
        );
      }
    },
    [pendingQuestions, sessionDirMap, setSessionBusy],
  );

  const handleReplyPermission = useCallback(
    async (requestID: string, reply: 'once' | 'always' | 'reject') => {
      const target = pendingPermissions.find((p) => p.id === requestID);
      const targetSid = target?.sessionID || activeSessionRef.current;
      const dir =
        (target?.sessionID ? sessionDirMap[target.sessionID] : null) ||
        activeDirectoryRef.current;
      setErrorBanner(null);
      setPendingPermissions((prev) => prev.filter((p) => p.id !== requestID));
      try {
        await replyToPermission(requestID, reply, undefined, dir);
        lastEventAtRef.current = Date.now();
        setSessionBusy(targetSid, true);
      } catch (err) {
        if (target) {
          setPendingPermissions((prev) => [...prev, target]);
        }
        setErrorBanner(
          err instanceof Error ? err.message : 'Gagal mengirim konfirmasi izin.',
        );
      }
    },
    [pendingPermissions, sessionDirMap, setSessionBusy],
  );

  const handleStop = async () => {
    if (!activeSessionId) return;
    const targetSid = activeSessionId;
    setPendingQuestions((prev) => prev.filter((q) => q.sessionID !== targetSid));
    setPendingPermissions((prev) => prev.filter((p) => p.sessionID !== targetSid));
    try {
      await opencode.session.abort({
        path: { id: targetSid },
        query: activeSessionDirectory ? { directory: activeSessionDirectory } : undefined,
      });
    } catch {
      // ignore
    } finally {
      setSessionBusy(targetSid, false);
    }
  };

  const handleOpenArtifact = (artifact: CodeArtifact, targetMode: 'preview' | 'code') => {
    setSelectedArtifactId(artifact.id);
    setPreviewReadyBanner(false);
    setWorkspaceTab(
      targetMode === 'preview' && (workspaceHtmlCount > 0 || artifact.isPreviewable)
        ? 'preview'
        : 'artifacts',
    );
    setShowWorkspacePanel(true);
  };

  const handleDownloadZipQuick = async () => {
    setPlusMenuOpen(false);
    const baseName = (activeSession?.title || 'horus-project')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36) || 'horus-project';

    if (activeSessionDirectory && workspaceHtmlCount > 0) {
      await downloadUrlToDownloads(
        `/api/workspace/download-zip?dir=${encodeURIComponent(activeSessionDirectory)}&name=${encodeURIComponent(baseName)}`,
        `${baseName}.zip`,
      );
      return;
    }

    if (artifacts.length > 0) {
      await downloadArtifactsAsZip(artifacts, `${baseName}-artifacts.zip`);
      return;
    }

    if (activeSessionDirectory) {
      await downloadUrlToDownloads(
        `/api/workspace/download-zip?dir=${encodeURIComponent(activeSessionDirectory)}&name=${encodeURIComponent(baseName)}`,
        `${baseName}.zip`,
      );
      return;
    }

    setWorkspaceTab('files');
    setShowWorkspacePanel(true);
  };

  const mentionMatch = useMemo(() => /(?:^|\s)@([a-z0-9-]*)$/i.exec(inputText), [inputText]);

  const filteredMentionAgents = useMemo(() => {
    if (!mentionMatch) return [];
    const q = (mentionMatch[1] || '').toLowerCase();
    return agentOptions.filter(
      (a) =>
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.roleTitle.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q),
    );
  }, [mentionMatch, agentOptions]);

  const handleSelectMentionAgent = useCallback(
    (agentName: string) => {
      setInputText((prev) => prev.replace(/(?:^|\s)@[a-z0-9-]*$/i, (full) => (full.startsWith(' ') ? ' ' : '')));
      setActiveAgentTags((prev) => (prev.includes(agentName) ? prev : [...prev, agentName]));
      setTimeout(() => textareaRef.current?.focus(), 20);
    },
    [],
  );

  const slashMatch = useMemo(() => /(?:^|\s)\/([a-z0-9-]*)$/i.exec(inputText), [inputText]);

  const activeSlashPluginList = useMemo(() => {
    const catalogItems = pluginCatalogOptions
      .filter((p) => p.enabled)
      .map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category as string,
        description: p.description,
        configured: p.configured,
        packages: p.packages,
      }));
    const customItems = customPluginOptions.map((p) => ({
      id: p.id,
      name: p.label,
      category: p.kind.toUpperCase(),
      description: p.detail || `Plugin ${p.kind} aktif di OpenCode`,
      configured: true,
      packages: [] as string[],
    }));
    return [...catalogItems, ...customItems];
  }, [pluginCatalogOptions, customPluginOptions]);

  const filteredSlashPlugins = useMemo(() => {
    if (!slashMatch) return [];
    const q = (slashMatch[1] || '').toLowerCase();
    return activeSlashPluginList.filter(
      (p) =>
        !q ||
        p.id.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.packages.some((pkg) => pkg.toLowerCase().includes(q)),
    );
  }, [slashMatch, activeSlashPluginList]);

  useEffect(() => {
    setSlashSelectedIndex(0);
  }, [slashMatch?.[1], filteredSlashPlugins.length]);

  const handleSelectSlashPlugin = useCallback(
    (plugin: { id: string; name: string }) => {
      setInputText((prev) => prev.replace(/(?:^|\s)\/[a-z0-9-]*$/i, (full) => (full.startsWith(' ') ? ' ' : '')));
      setActivePluginTags((prev) => (prev.some((p) => p.id === plugin.id) ? prev : [...prev, plugin]));
      setTimeout(() => textareaRef.current?.focus(), 20);
    },
    [],
  );

  const hashMatch = useMemo(() => /(?:^|\s)#([^\s]*)$/i.exec(inputText), [inputText]);

  const loadPhoneApkList = useCallback(
    async (includeSystemFlag: boolean, forceRefresh = false) => {
      setPhoneApksLoading(true);
      try {
        const res = await listPhoneInstalledApks({
          includeSystem: includeSystemFlag,
          forceRefresh,
        });
        setPhoneApks(res.apks);
        setPhoneApksSource(res.source);
      } catch {
        setPhoneApks([]);
      } finally {
        setPhoneApksLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!hashMatch) return;
    void loadPhoneApkList(showSystemApks, false);
    if (isNativeAndroidPhone()) {
      void getPhoneStorageStatus()
        .then((st) => setPhoneStorageGranted(st.granted))
        .catch(() => {});
    }
  }, [Boolean(hashMatch), showSystemApks, loadPhoneApkList]);

  const filteredHashApks = useMemo(() => {
    if (!hashMatch) return [];
    const q = (hashMatch[1] || '').toLowerCase();
    return phoneApks.filter(
      (a) =>
        !q ||
        a.name.toLowerCase().includes(q) ||
        a.packageName.toLowerCase().includes(q),
    );
  }, [hashMatch, phoneApks]);

  useEffect(() => {
    setHashSelectedIndex(0);
  }, [hashMatch?.[1], filteredHashApks.length]);

  const handleSelectHashApk = useCallback((apk: PhoneApkItem) => {
    setInputText((prev) => prev.replace(/(?:^|\s)#[^\s]*$/i, (full) => (full.startsWith(' ') ? ' ' : '')));
    setActiveApkTags((prev) =>
      prev.some((a) => a.packageName === apk.packageName) ? prev : [...prev, apk],
    );
    setTimeout(() => textareaRef.current?.focus(), 20);
  }, []);

  const handleStageManualApkFile = useCallback((files: FileList | File[]) => {
    const file = Array.from(files)[0];
    if (!file) return;
    const stem = file.name.replace(/\.apk$/i, '').replace(/[^a-zA-Z0-9._-]/g, '_') || `app_${Date.now()}`;
    const manualApk: PhoneApkItem = {
      packageName: stem,
      name: file.name.replace(/\.apk$/i, ''),
      sizeBytes: file.size,
      source: 'local-file',
      localFile: file,
    };
    setInputText((prev) => prev.replace(/(?:^|\s)#[^\s]*$/i, (full) => (full.startsWith(' ') ? ' ' : '')));
    setActiveApkTags((prev) =>
      prev.some((a) => a.packageName === manualApk.packageName) ? prev : [...prev, manualApk],
    );
    setTimeout(() => textareaRef.current?.focus(), 20);
  }, []);

  const rotatedIdeas = useMemo(() => {
    const out: IdeaPreset[] = [];
    for (let i = 0; i < ALL_IDEA_PRESETS.length; i += 1) {
      out.push(ALL_IDEA_PRESETS[(i + ideaOffset) % ALL_IDEA_PRESETS.length]);
    }
    return out;
  }, [ideaOffset]);

  const modeConfig: Record<HorusMode, { label: string; desc: string; icon: typeof Hammer }> = {
    build: { label: 'Build', desc: 'Build apps & websites cleanly', icon: Hammer },
    fast: { label: 'Fast', desc: 'Quick coding & answers', icon: Zap },
    plan: { label: 'Plan', desc: 'Step-by-step architecture', icon: Lightbulb },
    automation: { label: 'Automation', desc: 'Autopilot build & workflow', icon: Workflow },
  };
  const ActiveModeIcon = modeConfig[mode].icon;

  return (
    <MotionConfig reducedMotion="user">
    <div className="flex h-[100dvh] w-full max-w-full overflow-clip bg-white dark:bg-[#0B0F17] text-zinc-900 dark:text-zinc-100">
      <WorkspaceSidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onCreateSession={handleNewChat}
        onDeleteSession={handleDeleteSession}
        onOpenWorkspaceTab={(tab) => {
          setWorkspaceTab(tab);
          setShowWorkspacePanel(true);
        }}
        onOpenPlugins={() => {
          setExtensionsTab('plugins');
          setExtensionsOpen(true);
        }}
        onOpenAcode={() => setAcodeModalOpen(true)}
        onOpenOpencodePool={() => setOpencodePoolOpen(true)}
        activeOpencodeSlot={activeOpencodeSlot}
        artifactCount={artifacts.length}
        previewCount={previewableCount}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        busySessionIds={busySessionIds}
      />

      <AcodeConnectModal
        open={acodeModalOpen}
        onClose={() => setAcodeModalOpen(false)}
      />

      <OpencodePoolModal
        open={opencodePoolOpen}
        onClose={() => setOpencodePoolOpen(false)}
        activeSlot={activeOpencodeSlot}
        onSelectSlot={handleSelectOpencodeSlot}
      />

      {/* Main Column (Chat or Mobile Fullscreen Workspace + Bottom Dock) */}
      <div className="relative flex min-w-0 max-w-full flex-1 flex-col overflow-x-clip">
        <div
          className={
            showWorkspacePanel
              ? 'hidden md:flex md:flex-1 md:min-h-0 md:min-w-0 md:w-full md:max-w-full md:flex-col md:overflow-x-clip'
              : 'flex flex-1 min-h-0 min-w-0 w-full max-w-full flex-col overflow-x-clip'
          }
        >
        {/* Top Minimalist Mobile Header */}
        <header className="z-20 flex items-center justify-between px-4 pt-3 pb-2 bg-white/90 dark:bg-[#0B0F17]/90 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100"
            >
              <span className="flex flex-col gap-1.5" aria-hidden="true">
                <span className="h-[2px] w-4 rounded-full bg-current" />
                <span className="h-[2px] w-4 rounded-full bg-current" />
              </span>
            </motion.button>

            <div className="flex items-center gap-1.5">
              <HorusLogo className="h-8 w-8 shrink-0" />
              <HorusTitleImage size="md" className="-mt-1" />
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(artifacts.length > 0 || workspaceHtmlCount > 0) && (
              <motion.button
                type="button"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                whileTap={{ scale: 0.93 }}
                onClick={() => {
                  setPreviewReadyBanner(false);
                  setWorkspaceTab(previewableCount > 0 ? 'preview' : 'artifacts');
                  setShowWorkspacePanel(true);
                }}
                className="hidden md:inline-flex h-11 items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-800 dark:text-zinc-100"
              >
                <span className="relative flex h-2 w-2 items-center justify-center">
                  <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 animate-horus-pulse-ring" />
                  <span className="relative h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                <span>Preview</span>
              </motion.button>
            )}

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={handleNewChat}
              aria-label="New conversation"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100"
            >
              <SquarePen className="h-4.5 w-4.5" />
            </motion.button>
          </div>
        </header>

        {/* Compact Error Banner + 1-Tap Auto-Fix */}
        <AnimatePresence>
          {errorBanner && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="mx-4 mt-1 flex min-w-0 max-w-full items-center justify-between gap-2 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2 text-xs text-red-700 dark:text-red-300"
            >
              <span className="min-w-0 flex-1 truncate">{errorBanner}</span>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const lastErr = errorBanner;
                    setErrorBanner(null);
                    void handleSendMessage(`Tolong perbaiki kendala ini dan lanjutkan proses build dengan rapi: ${lastErr}`);
                  }}
                  className="rounded-full bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white"
                >
                  Perbaiki
                </button>
                <button
                  type="button"
                  onClick={() => setErrorBanner(null)}
                  className="rounded-full px-2 py-1 text-red-600 dark:text-red-300"
                >
                  Tutup
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scrollable Chat Stream or Empty State */}
        <main className="flex-1 min-w-0 max-w-full overflow-y-auto overflow-x-hidden overscroll-x-none px-4">
          {messages.length === 0 ? (
            <div className="mx-auto flex h-full w-full min-w-0 max-w-2xl flex-col justify-between pb-3">
              {/* Centered Brand / Build App Hero (Clean Typography, zero custom SVG clutter) */}
              <div className="flex flex-1 flex-col items-center justify-center py-6">
                <AnimatePresence mode="wait" initial={false}>
                  {mode === 'build' ? (
                    <motion.div
                      key="hero-build"
                      initial={{ opacity: 0, scale: 0.92, y: 6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.94, y: -6 }}
                      transition={{ duration: 0.2 }}
                      className="flex flex-col items-center gap-2"
                    >
                      <HorusLogo className="h-14 w-14 animate-horus-float" />
                      <HorusTitleImage size="hero" />
                      <h1 className="font-display text-sm font-medium tracking-wide text-zinc-500 dark:text-zinc-400">
                        Build App
                      </h1>
                    </motion.div>
                  ) : (
                    <motion.div
                      key={`hero-${mode}`}
                      initial={{ opacity: 0, scale: 0.92, y: 6 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.94, y: -6 }}
                      transition={{ duration: 0.2 }}
                      className="flex flex-col items-center gap-2"
                    >
                      <HorusLogo className="h-14 w-14" />
                      <HorusTitleImage size="hero" />
                      {mode === 'automation' && (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                          <Workflow className="h-3.5 w-3.5" />
                          <span>Autopilot Mode</span>
                        </span>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Quick Actions / Carousel directly above composer */}
              <AnimatePresence mode="wait" initial={false}>
                {mode === 'build' ? null : mode === 'automation' ? (
                  <motion.div
                    key="qa-automation"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18 }}
                    className="flex flex-col items-start gap-2.5 py-2"
                  >
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.16, delay: 0.02 }}
                      whileHover={{ x: 2 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() =>
                        void handleSendMessage(
                          'Bangun full-stack dashboard & workflow automation app secara autopilot lengkap dengan frontend terpisah, backend API, dan verifikasi otomatis.',
                        )
                      }
                      className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-700 dark:text-zinc-200"
                    >
                      <Workflow className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
                      Autopilot App &amp; Workflow
                    </motion.button>
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.16, delay: 0.05 }}
                      whileHover={{ x: 2 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() =>
                        void handleSendMessage(
                          'Buatkan script & endpoint otomasi webhook + scheduler cron yang aman, modular, lengkap dengan unit test dan verifikasi otomatis.',
                        )
                      }
                      className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-700 dark:text-zinc-200"
                    >
                      <Bot className="h-4.5 w-4.5 text-zinc-500" />
                      Webhook &amp; Cron Bot
                    </motion.button>
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.16, delay: 0.08 }}
                      whileHover={{ x: 2 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => {
                        setWorkspaceTab('preview');
                        setShowWorkspacePanel(true);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-700 dark:text-zinc-200"
                    >
                      <Sparkles className="h-4.5 w-4.5 text-zinc-500" />
                      Preview & Artifacts
                    </motion.button>
                  </motion.div>
                ) : (
                  <motion.div
                    key={`qa-${mode}`}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.18 }}
                    className="flex flex-col items-start gap-2.5 py-2"
                  >
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.16, delay: 0.02 }}
                      whileHover={{ x: 2 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => setMode('build')}
                      className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-700 dark:text-zinc-200"
                    >
                      <Hammer className="h-4.5 w-4.5 text-zinc-500" />
                      Build App
                    </motion.button>
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.16, delay: 0.05 }}
                      whileHover={{ x: 2 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => {
                        setWorkspaceTab('preview');
                        setShowWorkspacePanel(true);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-700 dark:text-zinc-200"
                    >
                      <Sparkles className="h-4.5 w-4.5 text-zinc-500" />
                      Preview & Artifacts
                    </motion.button>
                    <motion.button
                      type="button"
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.16, delay: 0.08 }}
                      whileHover={{ x: 2 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => {
                        setWorkspaceTab('files');
                        setShowWorkspacePanel(true);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-900 px-4 text-[15px] font-medium text-zinc-700 dark:text-zinc-200"
                    >
                      <FolderOpen className="h-4.5 w-4.5 text-zinc-500" />
                      Files & ZIP
                    </motion.button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="mx-auto w-full min-w-0 max-w-2xl space-y-5 pt-3 pb-6">
              {displayMessages.map((item, idx) => {
                const isLast = idx === displayMessages.length - 1;
                const isLastAssistant = isLast && item.entry?.info?.role === 'assistant';
                return (
                  <MessageItem
                    key={item.key}
                    entry={item.entry}
                    sourceMessageIds={item.sourceIds}
                    artifacts={artifacts}
                    sessionDirectory={activeSessionDirectory}
                    hasWorkspacePreview={workspaceHtmlCount > 0}
                    onOpenArtifact={handleOpenArtifact}
                    onOpenThoughts={(id, block) => {
                      setThoughtsMessageId(id);
                      setThoughtsBlock(block);
                    }}
                    isStreaming={isBusy && isLastAssistant}
                    onSelectDesignChoice={(choiceText) => {
                      if (!isBusy) {
                        void handleSendMessage(choiceText);
                      }
                    }}
                    showBuildFromPlanButton={
                      mode === 'plan' &&
                      isLastAssistant &&
                      !isBusy &&
                      !activeQuestionRequest &&
                      !activePermissionRequest
                    }
                    onStartBuildFromPlan={() => {
                      setMode('build');
                      void handleSendMessage(
                        'PRD disetujui. Bangun persis sesuai PRD terakhir di atas: fitur, layar, palet warna, dan urutan milestone. Jangan menambah fitur di luar PRD. Kerjakan milestone satu per satu dan uji tiap milestone sebelum lanjut.',
                        'build',
                      );
                    }}
                    onRejectPlan={(reason) => {
                      void handleSendMessage(
                        `PRD ditolak. Yang harus diubah: ${reason}\n\nRevisi PRD-nya, naikkan nomor versinya, dan kirim ulang PRD lengkap di satu blok horus-plan. Sebutkan satu baris bagian mana saja yang berubah.`,
                        'plan',
                      );
                    }}
                    disableInteractiveActions={isBusy}
                  />
                );
              })}

              <div ref={messagesEndRef} />
            </div>
          )}
        </main>

        {/* Backdrop for Composer Popovers */}
        {(plusMenuOpen || modeMenuOpen) && (
          <div
            onClick={() => {
              setPlusMenuOpen(false);
              setModeMenuOpen(false);
            }}
            className="fixed inset-0 z-20"
          />
        )}

        {/* Bottom Floating Composer Area */}
        <div className="relative z-30 mx-auto w-full max-w-2xl px-3.5 pt-1 pb-2 md:pb-safe">
          <AnimatePresence>
            {(activePermissionRequest || activeQuestionRequest) && (
              <InteractivePromptCard
                questionRequest={activeQuestionRequest}
                permissionRequest={activePermissionRequest}
                onReplyQuestion={handleReplyQuestion}
                onRejectQuestion={handleRejectQuestion}
                onReplyPermission={handleReplyPermission}
              />
            )}
          </AnimatePresence>

          {/* Mobile Floating Auto-Preview Ready Pill */}
          <AnimatePresence>
            {previewReadyBanner && !showWorkspacePanel && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                className="mb-2 flex justify-center"
              >
                <div className="inline-flex items-center gap-1 rounded-full bg-zinc-900 dark:bg-white p-1 pl-3.5 shadow-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setPreviewReadyBanner(false);
                      setWorkspaceTab('preview');
                      setShowWorkspacePanel(true);
                    }}
                    className="flex items-center gap-2 py-1.5 text-xs font-semibold text-white dark:text-zinc-900"
                  >
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    <span>Hasil siap · Buka Preview</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Tutup notifikasi preview"
                    onClick={() => setPreviewReadyBanner(false)}
                    className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:text-white dark:hover:text-zinc-900"
                  >
                    ×
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Hidden File & Photo Pickers */}
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void handleStageFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void handleStageFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={apkFileInputRef}
            type="file"
            accept=".apk,application/vnd.android.package-archive"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) handleStageManualApkFile(e.target.files);
              e.target.value = '';
            }}
          />

          {/* + Add Photos & Files Popover */}
          {/* + Add Photos & Files Popover with Lively Spring Animation */}
          <AnimatePresence>
            {plusMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 16, scale: 0.88 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 420, damping: 25, mass: 0.7 }}
                style={{ transformOrigin: 'bottom left' }}
                className="absolute bottom-full left-3.5 mb-2.5 w-64 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2 shadow-[0_12px_36px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.5)] space-y-1"
              >
                <motion.div
                  initial="hidden"
                  animate="show"
                  variants={{
                    hidden: { opacity: 0 },
                    show: { opacity: 1, transition: { staggerChildren: 0.05, delayChildren: 0.03 } },
                  }}
                  className="space-y-1"
                >
                  <motion.button
                    variants={{
                      hidden: { opacity: 0, y: 8, scale: 0.94 },
                      show: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 420, damping: 22 } },
                    }}
                    whileHover={{ scale: 1.02, x: 2 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      photoInputRef.current?.click();
                    }}
                    className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <ImagePlus className="h-4.5 w-4.5 text-zinc-600 dark:text-zinc-400" />
                    Foto &amp; Gambar
                  </motion.button>
                  <motion.button
                    variants={{
                      hidden: { opacity: 0, y: 8, scale: 0.94 },
                      show: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 420, damping: 22 } },
                    }}
                    whileHover={{ scale: 1.02, x: 2 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      fileInputRef.current?.click();
                    }}
                    className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <FilePlus2 className="h-4.5 w-4.5 text-zinc-600 dark:text-zinc-400" />
                    Tambah File
                  </motion.button>
                  <motion.button
                    variants={{
                      hidden: { opacity: 0, y: 8, scale: 0.94 },
                      show: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 420, damping: 22 } },
                    }}
                    whileHover={{ scale: 1.02, x: 2 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setPhoneFilesModalOpen(true);
                    }}
                    className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <span className="flex items-center gap-3">
                      <HardDrive className="h-4.5 w-4.5 text-zinc-600 dark:text-zinc-400" />
                      <span>Akses File HP</span>
                    </span>
                    {phoneStorageGranted !== null && (
                      <span
                        className={`h-2 w-2 rounded-full ${
                          phoneStorageGranted ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                      />
                    )}
                  </motion.button>
                  <motion.button
                    variants={{
                      hidden: { opacity: 0, y: 8, scale: 0.94 },
                      show: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 420, damping: 22 } },
                    }}
                    whileHover={{ scale: 1.02, x: 2 }}
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      setInputText((prev) => {
                        if (!prev) return '#';
                        if (/(?:^|\s)#[^\s]*$/i.test(prev)) return prev;
                        return prev.endsWith(' ') ? `${prev}#` : `${prev} #`;
                      });
                      setTimeout(() => textareaRef.current?.focus(), 20);
                    }}
                    className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <span className="flex items-center gap-3">
                      <Smartphone className="h-4.5 w-4.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Clone APK HP</span>
                    </span>
                    <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-500">
                      #
                    </span>
                  </motion.button>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Mode & Model Selector Popover with Lively Spring Animation */}
          <AnimatePresence>
            {modeMenuOpen && (
              <motion.div
                initial={{ opacity: 0, y: 18, scale: 0.88 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 14, scale: 0.92 }}
                transition={{ type: 'spring', stiffness: 380, damping: 26, mass: 0.75 }}
                style={{ transformOrigin: 'bottom left' }}
                className="absolute bottom-full left-3.5 right-3.5 sm:right-auto sm:w-80 mb-2.5 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2.5 shadow-[0_16px_40px_rgba(0,0,0,0.14)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.55)] space-y-1.5"
              >
                <motion.div
                  initial="hidden"
                  animate="show"
                  variants={{
                    hidden: { opacity: 0 },
                    show: { opacity: 1, transition: { staggerChildren: 0.04, delayChildren: 0.02 } },
                  }}
                  className="max-h-[180px] overflow-y-auto space-y-1 pr-0.5"
                >
                  {(['build', 'fast', 'plan', 'automation'] as HorusMode[]).map((m) => {
                    const cfg = modeConfig[m];
                    const Icon = cfg.icon;
                    const active = mode === m;
                    return (
                      <motion.button
                        key={m}
                        variants={{
                          hidden: { opacity: 0, y: 10, scale: 0.95 },
                          show: { opacity: 1, y: 0, scale: 1, transition: { type: 'spring', stiffness: 400, damping: 22 } },
                        }}
                        whileHover={{ scale: 1.015, x: 2 }}
                        whileTap={{ scale: 0.97 }}
                        type="button"
                        onClick={() => {
                          setMode(m);
                          setModeMenuOpen(false);
                        }}
                        className={`flex min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2 text-left transition-colors ${
                          active
                            ? 'bg-[#F4F4F5] dark:bg-zinc-800 font-semibold'
                            : 'hover:bg-zinc-50 dark:hover:bg-zinc-800/60'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <Icon className={`h-5 w-5 ${active ? 'text-zinc-950 dark:text-white scale-110' : 'text-zinc-600 dark:text-zinc-400'} transition-transform`} />
                          <div>
                            <p className="text-[15px] font-semibold text-zinc-900 dark:text-zinc-100">
                              {cfg.label}
                            </p>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">{cfg.desc}</p>
                          </div>
                        </div>
                        {active && (
                          <motion.div
                            initial={{ scale: 0, rotate: -45 }}
                            animate={{ scale: 1, rotate: 0 }}
                            transition={{ type: 'spring', stiffness: 500, damping: 20 }}
                          >
                            <Check className="h-4.5 w-4.5 text-zinc-900 dark:text-white" />
                          </motion.div>
                        )}
                      </motion.button>
                    );
                  })}
                </motion.div>

                <div className="my-1.5 border-t border-zinc-100 dark:border-zinc-800 pt-2 px-1">
                  <motion.button
                    whileHover={{ scale: 1.015 }}
                    whileTap={{ scale: 0.97 }}
                    type="button"
                    onClick={() => {
                      setModeMenuOpen(false);
                      void loadProviders();
                      setModelPickerOpen(true);
                    }}
                    className="flex min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl bg-[#F7F7F8] dark:bg-zinc-800/80 hover:dark:bg-zinc-800 px-3 py-2 text-left transition-colors shadow-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {selectedHorusSpec ? (
                        <>
                          <div className="min-w-0 pl-1">
                            <p className="truncate text-[13.5px] text-zinc-900 dark:text-zinc-100">
                              <HorusModelWordmark name={selectedHorusSpec.name} modelId={selectedHorusSpec.id} />
                            </p>
                            <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                              {selectedHorusSpec.subtitle}
                            </p>
                          </div>
                        </>
                      ) : selectedDirectModel ? (
                        <>
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
                            <BrandLogo brand={selectedDirectModel.brand} className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                              {selectedDirectModel.modelName}
                            </p>
                            <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                              {selectedDirectModel.providerName}
                            </p>
                          </div>
                        </>
                      ) : selectedModel.includes('/') ? (
                        <>
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100">
                            <BrandLogo brand={detectProviderBrand(selectedModel.split('/')[0])} className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-semibold text-zinc-900 dark:text-zinc-100">
                              {selectedModel.split('/').slice(1).join('/')}
                            </p>
                            <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                              {selectedModel.split('/')[0]}
                            </p>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="min-w-0 pl-1">
                            <p className="truncate text-[13.5px] text-zinc-900 dark:text-zinc-100">
                              <HorusModelWordmark name={fallbackHorusSpec.name} modelId={fallbackHorusSpec.id} />
                            </p>
                            <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                              {fallbackHorusSpec.subtitle}
                            </p>
                          </div>
                        </>
                      )}
                    </div>
                    <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400 -rotate-90" />
                  </motion.button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* /plugin Quick Autocomplete Popover */}
          <AnimatePresence>
            {!plusMenuOpen && !modeMenuOpen && !modelPickerOpen && Boolean(slashMatch) && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="mb-2 max-h-64 overflow-y-auto rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-1.5 shadow-xl"
              >
                <div className="flex items-center justify-between px-3 py-1.5 text-[11px] font-medium text-zinc-400">
                  <span>Gunakan Plugin Aktif ({filteredSlashPlugins.length})</span>
                  <button
                    type="button"
                    onClick={() => {
                      setExtensionsTab('plugins');
                      setExtensionsOpen(true);
                    }}
                    className="text-zinc-600 dark:text-zinc-300 hover:underline"
                  >
                    Kelola plugin
                  </button>
                </div>

                {filteredSlashPlugins.length === 0 ? (
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs text-zinc-500 dark:text-zinc-400">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={activeSlashPluginList.length === 0 ? '/assets/mascots/cat-sleepy.png' : '/assets/mascots/cat-search.png'}
                        alt="Maskot Horus"
                        referrerPolicy="no-referrer"
                        className="h-8 w-8 shrink-0 object-contain"
                      />
                      <span className="truncate">
                        {activeSlashPluginList.length === 0
                          ? 'Belum ada plugin aktif nih..'
                          : 'Plugin-nya nggak ketemu nih..'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setExtensionsTab('plugins');
                        setExtensionsOpen(true);
                      }}
                      className="shrink-0 rounded-full bg-zinc-900 dark:bg-white px-3 py-1 text-[11px] font-semibold text-white dark:text-zinc-900"
                    >
                      Buka Plugin
                    </button>
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {filteredSlashPlugins.map((pl, idx) => {
                      const highlighted = idx === Math.min(slashSelectedIndex, filteredSlashPlugins.length - 1);
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => handleSelectSlashPlugin({ id: pl.id, name: pl.name })}
                          className={`flex min-h-[48px] w-full items-center justify-between gap-2.5 rounded-2xl px-3 py-1.5 text-left transition-colors ${
                            highlighted
                              ? 'bg-zinc-100 dark:bg-zinc-800'
                              : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                              <PluginLogo id={pl.id} className="h-4.5 w-4.5" />
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                  /{pl.id}
                                </span>
                                <span className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                                  · {pl.name}
                                </span>
                                {pl.configured && (
                                  <span className="inline-flex h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                                )}
                              </div>
                              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                {pl.description}
                              </p>
                            </div>
                          </div>
                          <span className="shrink-0 rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:text-zinc-300">
                            {pl.category}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* @agent Quick Autocomplete Popover */}
          <AnimatePresence>
            {!plusMenuOpen && !modeMenuOpen && !modelPickerOpen && !slashMatch && filteredMentionAgents.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="mb-2 max-h-60 overflow-y-auto rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-1.5 shadow-xl"
              >
                <div className="flex items-center justify-between px-3 py-1 text-[11px] font-medium text-zinc-400">
                  <span>Panggil Agent ({filteredMentionAgents.length})</span>
                  <button
                    type="button"
                    onClick={() => {
                      setExtensionsTab('agents');
                      setExtensionsOpen(true);
                    }}
                    className="text-zinc-600 dark:text-zinc-300 hover:underline"
                  >
                    Kelola semua
                  </button>
                </div>
                <div className="space-y-0.5">
                  {filteredMentionAgents.slice(0, 10).map((ag) => (
                    <button
                      key={ag.name}
                      type="button"
                      onClick={() => handleSelectMentionAgent(ag.name)}
                      className="flex min-h-[42px] w-full items-center justify-between gap-2 rounded-2xl px-3 py-1.5 text-left hover:bg-zinc-100 dark:hover:bg-zinc-800"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          @{ag.name}{' '}
                          <span className="font-normal text-zinc-500 dark:text-zinc-400">
                            · {ag.roleTitle}
                          </span>
                        </p>
                        <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                          {ag.description}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:text-zinc-300">
                        {ag.category}
                      </span>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* # APK HP Quick Autocomplete Popover */}
          <AnimatePresence>
            {!plusMenuOpen && !modeMenuOpen && !modelPickerOpen && !slashMatch && !mentionMatch && Boolean(hashMatch) && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="mb-2 max-h-72 overflow-y-auto rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-1.5 shadow-xl"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px] font-medium text-zinc-400">
                  <span className="text-zinc-600 dark:text-zinc-300 font-semibold">
                    APK di HP ({filteredHashApks.length}){phoneApksSource === 'synced' && !isNativeAndroidPhone() && phoneApks.length > 0 ? ' · tersinkron' : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    {isNativeAndroidPhone() && phoneStorageGranted === false && (
                      <button
                        type="button"
                        onClick={() => {
                          void requestPhoneStoragePermission().then((r) => {
                            if (r.granted) setPhoneStorageGranted(true);
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-semibold text-amber-800 hover:bg-amber-200"
                      >
                        <ShieldAlert className="h-3 w-3" />
                        Izin File HP
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowSystemApks((prev) => !prev)}
                      className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                        showSystemApks
                          ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200'
                          : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      {showSystemApks ? 'Semua App' : '+ App Sistem'}
                    </button>
                    <button
                      type="button"
                      aria-label="Muat ulang daftar APK"
                      onClick={() => void loadPhoneApkList(showSystemApks, true)}
                      className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                    >
                      <RefreshCw className={`h-3 w-3 ${phoneApksLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                </div>

                {phoneApksLoading && filteredHashApks.length === 0 ? (
                  <div className="px-3 py-4 text-center text-xs text-zinc-500">
                    Memindai semua APK terpasang di HP...
                  </div>
                ) : filteredHashApks.length === 0 ? (
                  <div className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs text-zinc-500 dark:text-zinc-400">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Smartphone className="h-6 w-6 shrink-0 text-indigo-500" />
                      <span className="truncate">
                        {phoneApks.length === 0
                          ? isNativeAndroidPhone()
                            ? 'Belum ada APK terbaca atau izin aplikasi dibutuhkan.'
                            : 'Buka di APK Horus Android untuk melihat semua app di HP, atau pilih file .apk manual.'
                          : 'APK yang dicari tidak ketemu.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => apkFileInputRef.current?.click()}
                      className="shrink-0 rounded-full bg-zinc-900 dark:bg-white px-3 py-1 text-[11px] font-semibold text-white dark:text-zinc-900"
                    >
                      Pilih File .apk
                    </button>
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {filteredHashApks.slice(0, 60).map((apk, idx) => {
                      const highlighted = idx === Math.min(hashSelectedIndex, Math.min(filteredHashApks.length, 60) - 1);
                      const sizeLabel = apk.sizeBytes
                        ? `${(apk.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                        : '';
                      return (
                        <button
                          key={apk.packageName}
                          type="button"
                          onClick={() => handleSelectHashApk(apk)}
                          className={`flex min-h-[48px] w-full items-center justify-between gap-2.5 rounded-2xl px-3 py-1.5 text-left transition-colors ${
                            highlighted
                              ? 'bg-zinc-100 dark:bg-zinc-800'
                              : 'hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-zinc-200/80 dark:border-zinc-700 bg-white dark:bg-zinc-950">
                              {apk.icon ? (
                                <img src={apk.icon} alt={apk.name} className="h-full w-full object-cover" />
                              ) : (
                                <Smartphone className="h-4 w-4 text-indigo-500" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                  #{apk.name}
                                </span>
                                {apk.versionName && (
                                  <span className="shrink-0 text-[10.5px] text-zinc-400">
                                    v{apk.versionName}
                                  </span>
                                )}
                                {apk.isSystem && (
                                  <span className="shrink-0 rounded bg-zinc-200/80 dark:bg-zinc-700 px-1.5 py-0.2 text-[9.5px] font-medium text-zinc-600 dark:text-zinc-300">
                                    Sistem
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                                {apk.packageName}
                              </p>
                            </div>
                          </div>
                          {sizeLabel && (
                            <span className="shrink-0 rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium text-zinc-600 dark:text-zinc-300">
                              {sizeLabel}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    <div className="border-t border-zinc-100 dark:border-zinc-800 pt-1 mt-1 px-2 flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Tap APK untuk ditarik &amp; di-clone oleh AI</span>
                      <button
                        type="button"
                        onClick={() => apkFileInputRef.current?.click()}
                        className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Upload .apk manual
                      </button>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Baki "Sedang bekerja" yang menyatu dengan kolom teks */}
          <AnimatePresence>
            {isBusy && (
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 24 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="relative mt-2 -mb-6 h-[74px] rounded-t-[28px] border border-b-0 border-zinc-200/80 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/60"
              >
                {isWritingCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setWorkspaceTab('files');
                      setShowWorkspacePanel(true);
                    }}
                    aria-label="Buka Files Workspace"
                    className="absolute left-[18px] -top-2 flex h-11 w-[66px] flex-col overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-950 shadow-md active:scale-95 transition-transform"
                  >
                    <MiniTerminalPreview
                      messages={messages}
                      isBusy={isBusy}
                      mode={mode}
                      selectedModel={
                        selectedHorusSpec?.shortLabel || selectedDirectModel?.modelName || selectedModel
                      }
                      sessionId={activeSessionId}
                    />
                  </button>
                )}
                <div
                  className={`flex h-[50px] items-center gap-2 pr-4 transition-all ${isWritingCode ? 'pl-[96px]' : 'pl-5'}`}
                  role="status"
                >
                  <span className="relative flex h-[18px] w-[18px] shrink-0 items-center justify-center overflow-hidden rounded-md bg-blue-500/10">
                    <span className="horus-orb h-3 w-3 rounded-full" />
                  </span>
                  <span className="horus-shimmer truncate text-[14px] font-medium">Sedang bekerja</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Floating Composer Card */}
          <div className="relative z-10 rounded-[28px] border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 pt-3 pb-2.5 shadow-[0_8px_30px_rgba(0,0,0,0.06)]">
            <AnimatePresence>
              {(pendingAttachments.length > 0 ||
                activeSkillTags.length > 0 ||
                activeAgentTags.length > 0 ||
                activePluginTags.length > 0 ||
                activeApkTags.length > 0) && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.16 }}
                  className="overflow-hidden"
                >
                  <div className="mb-2 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                    <AnimatePresence initial={false}>
                      {activeApkTags.map((apk) => (
                        <motion.span
                          key={`apk-${apk.packageName}`}
                          layout
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          transition={{ duration: 0.14 }}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-indigo-200 dark:border-indigo-800/80 bg-indigo-50 dark:bg-indigo-950/60 px-2.5 py-1 text-xs font-semibold text-indigo-900 dark:text-indigo-100"
                        >
                          {apk.icon ? (
                            <img src={apk.icon} alt={apk.name} className="h-3.5 w-3.5 rounded object-cover" />
                          ) : (
                            <Smartphone className="h-3.5 w-3.5 text-indigo-600" />
                          )}
                          <span>#{apk.name}</span>
                          <button
                            type="button"
                            aria-label={`Hapus APK ${apk.name}`}
                            onClick={() =>
                              setActiveApkTags((prev) =>
                                prev.filter((item) => item.packageName !== apk.packageName),
                              )
                            }
                            className="ml-0.5 rounded-full opacity-75 hover:opacity-100"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </motion.span>
                      ))}
                      {activePluginTags.map((plugin) => (
                        <motion.span
                          key={`pl-${plugin.id}`}
                          layout
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          transition={{ duration: 0.14 }}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-[#F4F4F5] dark:bg-zinc-800 px-2.5 py-1 text-xs font-semibold text-zinc-900 dark:text-zinc-100"
                        >
                          <PluginLogo id={plugin.id} className="h-3.5 w-3.5" />
                          <span>/{plugin.name}</span>
                          <button
                            type="button"
                            aria-label={`Hapus plugin ${plugin.name}`}
                            onClick={() => setActivePluginTags((prev) => prev.filter((p) => p.id !== plugin.id))}
                            className="ml-0.5 rounded-full opacity-75 hover:opacity-100"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </motion.span>
                      ))}

                      {activeAgentTags.map((agentName) => (
                        <motion.span
                          key={`ag-${agentName}`}
                          layout
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          transition={{ duration: 0.14 }}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-200"
                        >
                          <Bot className="h-3 w-3" />
                          <span>@{agentName}</span>
                          <button
                            type="button"
                            aria-label={`Hapus agent ${agentName}`}
                            onClick={() => setActiveAgentTags((prev) => prev.filter((a) => a !== agentName))}
                            className="ml-0.5 rounded-full opacity-75 hover:opacity-100"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </motion.span>
                      ))}

                      {activeSkillTags.map((tag) => (
                        <motion.span
                          key={tag}
                          layout
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          transition={{ duration: 0.14 }}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-2.5 py-1 text-xs font-semibold text-white dark:text-zinc-900"
                        >
                          <Sparkles className="h-3 w-3" />
                          <span>{tag}</span>
                          <button
                            type="button"
                            aria-label={`Hapus skill ${tag}`}
                            onClick={() => setActiveSkillTags((prev) => prev.filter((t) => t !== tag))}
                            className="ml-0.5 rounded-full opacity-75 hover:opacity-100"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </motion.span>
                      ))}

                      {pendingAttachments.map((att) =>
                        att.isImage ? (
                          <motion.div
                            key={att.id}
                            layout
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.8 }}
                            transition={{ duration: 0.14 }}
                            className="relative h-14 w-14 shrink-0"
                          >
                            <img
                              src={att.dataUrl}
                              alt={att.name}
                              className="h-14 w-14 rounded-2xl border border-zinc-200/80 dark:border-zinc-700 object-cover"
                            />
                            <button
                              type="button"
                              aria-label={`Hapus ${att.name}`}
                              onClick={() =>
                                setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                              }
                              className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-xs"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </motion.div>
                        ) : (
                          <motion.div
                            key={att.id}
                            layout
                            initial={{ opacity: 0, scale: 0.8 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.8 }}
                            transition={{ duration: 0.14 }}
                            className="inline-flex h-10 shrink-0 items-center gap-2 rounded-2xl border border-zinc-200/80 dark:border-zinc-700 bg-[#F4F4F5] dark:bg-zinc-800 px-3 text-xs font-medium text-zinc-800 dark:text-zinc-100"
                          >
                            <Paperclip className="h-3.5 w-3.5 text-zinc-500" />
                            <span className="max-w-[140px] truncate">{att.name}</span>
                            <span className="text-[11px] font-normal text-zinc-400 dark:text-zinc-500">
                              {formatFileSize(att.size)}
                            </span>
                            <button
                              type="button"
                              aria-label={`Hapus ${att.name}`}
                              onClick={() =>
                                setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                              }
                              className="rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </motion.div>
                        ),
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <textarea
              ref={textareaRef}
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData?.files || []);
                if (files.length > 0) {
                  void handleStageFiles(files);
                }
              }}
              onKeyDown={(e) => {
                if (hashMatch && filteredHashApks.length > 0) {
                  const maxItems = Math.min(filteredHashApks.length, 60);
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHashSelectedIndex((prev) => (prev + 1) % maxItems);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHashSelectedIndex((prev) => (prev <= 0 ? maxItems - 1 : prev - 1));
                    return;
                  }
                  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                    e.preventDefault();
                    const pickedApk = filteredHashApks[Math.min(hashSelectedIndex, maxItems - 1)];
                    if (pickedApk) {
                      handleSelectHashApk(pickedApk);
                    }
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setInputText((prev) =>
                      prev.replace(/(?:^|\s)#[^\s]*$/i, (full) => (full.startsWith(' ') ? ' ' : '')),
                    );
                    return;
                  }
                }
                if (slashMatch && filteredSlashPlugins.length > 0) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSlashSelectedIndex((prev) => (prev + 1) % filteredSlashPlugins.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSlashSelectedIndex((prev) =>
                      prev <= 0 ? filteredSlashPlugins.length - 1 : prev - 1,
                    );
                    return;
                  }
                  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                    e.preventDefault();
                    const picked =
                      filteredSlashPlugins[Math.min(slashSelectedIndex, filteredSlashPlugins.length - 1)];
                    if (picked) {
                      handleSelectSlashPlugin({ id: picked.id, name: picked.name });
                    }
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setInputText((prev) =>
                      prev.replace(/(?:^|\s)\/[a-z0-9-]*$/i, (full) => (full.startsWith(' ') ? ' ' : '')),
                    );
                    return;
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendMessage();
                }
              }}
              placeholder={
                mode === 'build'
                  ? 'Type to Build...'
                  : mode === 'plan'
                    ? 'What should we plan?'
                    : mode === 'automation'
                      ? 'Describe task or workflow to automate...'
                      : 'Tanya apa saja'
              }
              className="max-h-36 w-full resize-none bg-transparent px-1.5 pb-2 text-[16px] leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none"
            />

            <div className="flex items-center justify-between gap-1.5 pt-1">
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  aria-label="Open tools menu"
                  onClick={() => {
                    setModeMenuOpen(false);
                    setModelPickerOpen(false);
                    setMobileMoreOpen(false);
                    setPlusMenuOpen((prev) => !prev);
                  }}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-zinc-800 text-zinc-800 dark:text-zinc-100"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={plusMenuOpen ? 'close' : 'open'}
                      initial={{ opacity: 0, rotate: -45, scale: 0.7 }}
                      animate={{ opacity: 1, rotate: 0, scale: 1 }}
                      exit={{ opacity: 0, rotate: 45, scale: 0.7 }}
                      transition={{ duration: 0.14 }}
                      className="flex items-center justify-center"
                    >
                      {plusMenuOpen ? <X className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
                    </motion.span>
                  </AnimatePresence>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.95 }}
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setModelPickerOpen(false);
                    setMobileMoreOpen(false);
                    setModeMenuOpen((prev) => !prev);
                  }}
                  className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#F4F4F5] dark:bg-zinc-800 px-3 text-sm font-medium text-zinc-900 dark:text-zinc-100"
                >
                  <ActiveModeIcon className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
                  <span>{modeConfig[mode].label}</span>
                  <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition-transform duration-200 ${modeMenuOpen ? 'rotate-180' : ''}`} />
                </motion.button>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <AnimatePresence mode="wait" initial={false}>
                  {isBusy ? (
                    <motion.button
                      key="stop-btn"
                      type="button"
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8 }}
                      transition={{ duration: 0.14 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={() => void handleStop()}
                      aria-label="Stop generation"
                      className="flex h-11 w-11 items-center justify-center rounded-full bg-zinc-900 dark:bg-white text-white dark:text-zinc-900"
                    >
                      <Square className="h-4 w-4 fill-current" />
                    </motion.button>
                  ) : (
                    <motion.button
                      key="send-btn"
                      type="button"
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8 }}
                      transition={{ duration: 0.14 }}
                      whileTap={{ scale: 0.9 }}
                      disabled={!inputText.trim() && pendingAttachments.length === 0 && activePluginTags.length === 0 && activeApkTags.length === 0}
                      onClick={() => void handleSendMessage()}
                      aria-label="Send prompt"
                      className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                        inputText.trim() || pendingAttachments.length > 0 || activePluginTags.length > 0 || activeApkTags.length > 0
                          ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-900 shadow-sm'
                          : 'bg-[#F4F4F5] dark:bg-zinc-800 text-zinc-400 dark:text-zinc-600'
                      }`}
                    >
                      <ArrowUp className="h-5 w-5" />
                    </motion.button>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
        </div>

        {/* Mobile Full-Screen Workspace View (Preview / Files / Artifacts / Providers) */}
        <AnimatePresence>
          {showWorkspacePanel && (
            <motion.div
              key="mobile-ws-panel"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 18 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="flex flex-1 min-h-0 flex-col md:hidden"
            >
              <WorkspacePanel
                activeTab={workspaceTab}
                onTabChange={setWorkspaceTab}
                onClose={() => setShowWorkspacePanel(false)}
                sessionDirectory={activeSessionDirectory}
                sessionTitle={activeSession?.title}
                artifacts={artifacts}
                selectedArtifactId={selectedArtifactId}
                onSelectArtifact={setSelectedArtifactId}
                providerData={providerData}
                onProvidersUpdated={loadProviders}
                googleUser={googleUser}
                onGoogleLogin={handleGoogleLogin}
                onGoogleLogout={handleGoogleLogout}
                workspaceRefreshKey={workspaceRefreshKey}
                previewCommitKey={previewCommitKey}
                isMobileFullscreen
                onQuickRevision={(prompt) => {
                  setShowWorkspacePanel(false);
                  void handleSendMessage(prompt);
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Backdrop for Mobile More Menu */}
        {mobileMoreOpen && (
          <div
            onClick={() => setMobileMoreOpen(false)}
            className="fixed inset-0 z-20 md:hidden"
          />
        )}

        {/* Mobile Bottom Navigation Dock (Chat | Preview | Files) */}
        <nav
          aria-label="Mobile workspace navigation"
          className="relative z-30 flex md:hidden items-center justify-between gap-2 border-t border-zinc-100 dark:border-zinc-800/80 bg-white dark:bg-[#0B0F17] px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          {/* More Menu Popover */}
          <AnimatePresence>
            {mobileMoreOpen && (
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.96 }}
                transition={{ duration: 0.15 }}
                className="absolute bottom-full right-3 mb-2 w-60 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2 shadow-xl"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    setWorkspaceTab('artifacts');
                    setShowWorkspacePanel(true);
                  }}
                  className="flex min-h-[44px] w-full items-center justify-between rounded-2xl px-3.5 text-sm font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <span className="flex items-center gap-3">
                    <Layers className="h-4 w-4 text-zinc-500" />
                    Artifacts
                  </span>
                  {artifacts.length > 0 && (
                    <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-xs tabular-nums">
                      {artifacts.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    setWorkspaceTab('providers');
                    setShowWorkspacePanel(true);
                  }}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-3.5 text-sm font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Cpu className="h-4 w-4 text-zinc-500" />
                  Providers & Models
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMoreOpen(false);
                    void handleDownloadZipQuick();
                  }}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-2xl px-3.5 text-sm font-medium text-zinc-800 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <Archive className="h-4 w-4 text-zinc-500" />
                  Download ZIP
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            aria-label={showWorkspacePanel ? 'Kembali ke Chat' : 'Buka menu sidebar'}
            onClick={() => {
              setMobileMoreOpen(false);
              if (showWorkspacePanel) {
                setShowWorkspacePanel(false);
              } else {
                setSidebarOpen(true);
              }
            }}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-700 dark:text-zinc-200 active:bg-zinc-100 dark:active:bg-zinc-800 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </motion.button>

          <div className="flex items-center rounded-full bg-[#F4F4F5] dark:bg-zinc-900 p-1">
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                setMobileMoreOpen(false);
                setShowWorkspacePanel(false);
              }}
              className={`relative min-h-[36px] rounded-full px-4 text-[13.5px] font-medium transition-colors ${
                !showWorkspacePanel
                  ? 'text-zinc-900 dark:text-white'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {!showWorkspacePanel && (
                <motion.span
                  layoutId="mobile-dock-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-white dark:bg-zinc-800 shadow-xs"
                />
              )}
              <span className="relative z-10">Chat</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                setMobileMoreOpen(false);
                setPreviewReadyBanner(false);
                setWorkspaceTab('preview');
                setShowWorkspacePanel(true);
              }}
              className={`relative inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-4 text-[13.5px] font-medium transition-colors ${
                showWorkspacePanel && workspaceTab === 'preview'
                  ? 'text-zinc-900 dark:text-white'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {showWorkspacePanel && workspaceTab === 'preview' && (
                <motion.span
                  layoutId="mobile-dock-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-white dark:bg-zinc-800 shadow-xs"
                />
              )}
              {(previewableCount > 0 || workspaceHtmlCount > 0) && !(showWorkspacePanel && workspaceTab === 'preview') && (
                <span className="relative z-10 h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              )}
              <span className="relative z-10">Preview</span>
            </motion.button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              aria-label="Files & Artifacts"
              onClick={() => {
                setMobileMoreOpen(false);
                setWorkspaceTab('files');
                setShowWorkspacePanel(true);
              }}
              className={`relative flex min-h-[36px] items-center justify-center rounded-full px-3.5 transition-colors ${
                showWorkspacePanel && workspaceTab !== 'preview'
                  ? 'text-zinc-900 dark:text-white'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {showWorkspacePanel && workspaceTab !== 'preview' && (
                <motion.span
                  layoutId="mobile-dock-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  className="absolute inset-0 rounded-full bg-white dark:bg-zinc-800 shadow-xs"
                />
              )}
              <Folder className="relative z-10 h-4.5 w-4.5" />
            </motion.button>
          </div>

          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            aria-label="Menu lainnya"
            onClick={() => {
              setPlusMenuOpen(false);
              setModeMenuOpen(false);
              setMobileMoreOpen((prev) => !prev);
            }}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-700 dark:text-zinc-200 active:bg-zinc-100 dark:active:bg-zinc-800 transition-colors"
          >
            <MoreHorizontal className="h-5 w-5" />
          </motion.button>
        </nav>
      </div>

      {/* Desktop Split Workspace Panel */}
      <AnimatePresence>
        {showWorkspacePanel && (
          <motion.section
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.2 }}
            className="hidden md:flex md:w-[46%] md:max-w-[640px] border-l border-zinc-200/80 dark:border-zinc-800 flex-col"
          >
            <WorkspacePanel
              activeTab={workspaceTab}
              onTabChange={setWorkspaceTab}
              onClose={() => setShowWorkspacePanel(false)}
              sessionDirectory={activeSessionDirectory}
              sessionTitle={activeSession?.title}
              artifacts={artifacts}
              selectedArtifactId={selectedArtifactId}
              onSelectArtifact={setSelectedArtifactId}
              providerData={providerData}
              onProvidersUpdated={loadProviders}
              googleUser={googleUser}
              onGoogleLogin={handleGoogleLogin}
              onGoogleLogout={handleGoogleLogout}
              workspaceRefreshKey={workspaceRefreshKey}
              previewCommitKey={previewCommitKey}
              onQuickRevision={(prompt) => {
                void handleSendMessage(prompt);
              }}
            />
          </motion.section>
        )}
      </AnimatePresence>

      <ModelPickerSheet
        open={modelPickerOpen}
        onClose={() => setModelPickerOpen(false)}
        selectedModel={selectedModel}
        onSelectModel={(val) => setSelectedModel(val)}
        modelOptions={modelOptions}
        onOpenProviders={() => {
          setWorkspaceTab('providers');
          setShowWorkspacePanel(true);
        }}
        googleUser={googleUser}
        onGoogleLogin={handleGoogleLogin}
        onGoogleLogout={handleGoogleLogout}
        googleAuthLoading={googleAuthLoading}
      />

      <ThoughtsSheet
        entry={displayMessages.find((m) => m.entry?.info?.id === thoughtsMessageId)?.entry || null}
        isStreaming={
          Boolean(thoughtsMessageId) &&
          isBusy &&
          displayMessages[displayMessages.length - 1]?.entry?.info?.id === thoughtsMessageId
        }
        sessionDirectory={activeSessionDirectory}
        blockIndex={thoughtsBlock}
        onClose={() => setThoughtsMessageId(null)}
      />

      <PluginsFullScreenView
        open={extensionsOpen && extensionsTab === 'plugins'}
        onClose={() => {
          setExtensionsOpen(false);
          void refreshExtensionsData();
        }}
        onUsePlugin={(pluginId, pluginName) => {
          setActivePluginTags((prev) =>
            prev.some((p) => p.id === pluginId) ? prev : [...prev, { id: pluginId, name: pluginName }],
          );
          void refreshExtensionsData();
        }}
      />

      <ExtensionsSheet
        open={extensionsOpen && extensionsTab !== 'plugins'}
        initialTab={extensionsTab}
        onClose={() => {
          setExtensionsOpen(false);
          void refreshExtensionsData();
        }}
        onCountsUpdated={setExtensionCounts}
        onUseAgent={(agentName) => {
          setActiveAgentTags((prev) => (prev.includes(agentName) ? prev : [...prev, agentName]));
          setTimeout(() => textareaRef.current?.focus(), 60);
        }}
        onUseSkill={(skillName) => {
          setActiveSkillTags((prev) => (prev.includes(skillName) ? prev : [...prev, skillName]));
        }}
        onUsePlugin={(pluginId, pluginName) => {
          setActivePluginTags((prev) =>
            prev.some((p) => p.id === pluginId) ? prev : [...prev, { id: pluginId, name: pluginName }],
          );
          setTimeout(() => textareaRef.current?.focus(), 60);
        }}
      />

      <PhoneFilesModal
        open={phoneFilesModalOpen}
        onClose={() => setPhoneFilesModalOpen(false)}
        sessionDirectory={activeSessionDirectory}
        ensureSessionDirectory={async () => {
          if (activeDirectoryRef.current) return activeDirectoryRef.current;
          const dirRes = await fetch('/api/workspace/session-dir', { method: 'POST' });
          if (!dirRes.ok) throw new Error('Gagal menyiapkan folder workspace');
          const dirData = (await dirRes.json()) as { directory?: string };
          if (!dirData.directory) throw new Error('Folder workspace kosong');
          activeDirectoryRef.current = dirData.directory;
          if (activeSessionRef.current) {
            setSessionDirMap((prev) => ({ ...prev, [activeSessionRef.current!]: dirData.directory! }));
            sessionDirMapRef.current = {
              ...sessionDirMapRef.current,
              [activeSessionRef.current]: dirData.directory!,
            };
          }
          return dirData.directory;
        }}
        onFileImported={(info) => {
          void refreshWorkspaceMeta();
          setInputText((prev) =>
            prev.trim()
              ? prev
              : `Tolong baca dan bantu proses file dari HP: ${info.relativePath} (asal HP: ${info.phonePath})`,
          );
          setTimeout(() => textareaRef.current?.focus(), 60);
        }}
      />
      <HorusFloatWidget />
    </div>
    </MotionConfig>
  );
}

