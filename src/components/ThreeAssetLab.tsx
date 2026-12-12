import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  Cpu,
  Download,
  FilePlus2,
  ImagePlus,
  MessageSquare,
  Paperclip,
  Plus,
  RotateCw,
  Square,
  X,
} from 'lucide-react';
import {
  getSavedLabEngine,
  getSavedLabModel,
  registerLabSession,
  saveLabEngine,
  saveLabModel,
  type Lab3DEngineId,
} from '../lib/labSessions';
import {
  listPendingPermissions,
  listPendingQuestions,
  opencode,
  rejectQuestion,
  replyToPermission,
  replyToQuestion,
  type ChatMessageEntry,
  type Event,
  type ModelOption,
  type Part,
  type PendingPermissionRequest,
  type PendingQuestionRequest,
} from '../lib/opencode';
import { buildConnectedTimeline } from '../lib/thinkingTimeline';
import {
  buildWorkspaceFileUrl,
  extractGeneratedFilesFromToolParts,
  type ChatFileItem,
} from './ChatFileDownloads';
import { DiffPreviewCard } from './DiffPreviewCard';
import { EngineBrandLogo } from './EngineBrandLogo';
import { InteractivePromptCard } from './InteractivePromptCard';
import { TimelineNodeGlyph } from './TimelineIcons';
import { BrandLogo, detectProviderBrand } from './BrandLogo';
import { ModelPickerSheet } from './ModelPickerSheet';
import { StudioFloorGrid } from './StudioFloorGrid';

interface PendingLabAttachment {
  id: string;
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
  isImage: boolean;
  file: File;
}

interface Lab3DEngineMeta {
  id: Lab3DEngineId;
  name: string;
  shortName: string;
  subtitle: string;
  badge: string;
}

const LAB_3D_ENGINES: Lab3DEngineMeta[] = [
  {
    id: 'threejs',
    name: 'Three.js Super Detailed',
    shortName: 'Three.js',
    subtitle: 'WebGL interaktif real-time tingkat detail super tinggi (pbr, shader, partikel, & geometri kompleks)',
    badge: 'Detail Super Tinggi',
  },
  {
    id: 'hunyuan3d',
    name: 'Hunyuan3D 2.0',
    shortName: 'Hunyuan3D',
    subtitle: 'Mesh organik, karakter, & tekstur PBR detail (teks atau gambar)',
    badge: 'Organik & Karakter',
  },
  {
    id: 'trellis',
    name: 'Microsoft TRELLIS.2',
    shortName: 'TRELLIS.2',
    subtitle: 'Geometri tajam & tekstur 2K PBR detail dari teks atau gambar',
    badge: 'Detail 2K PBR',
  },
  {
    id: 'blender',
    name: 'Blender Cycles',
    shortName: 'Blender',
    subtitle: 'Modeling prosedural, hard-surface, & sculpt server (.blend / .glb)',
    badge: 'Prosedural & Sculpt',
  },
];

function buildLabSystemPrompt(engine: Lab3DEngineId, uploadedImagePaths: string[]): string {
  const conversationRule = `Aturan percakapan & pertanyaan:
- Jika user hanya bertanya, berdiskusi, meminta saran, atau menyapa (BELUM meminta membuat/mengedit model 3D), JAWAB langsung dengan teks Bahasa Indonesia yang jelas dan singkat — JANGAN memanggil tool \`generate_ai_3d\`, \`blender_3d\`, \`create\`, ataupun tool \`question\`.
- Hindari memblokir proses dengan tool \`question\`; jika ada detail opsional yang tidak disebutkan user saat meminta model 3D, langsung ambil pilihan artistik terbaik lalu bangun modelnya.`;

  if (engine === 'threejs') {
    const imageHint =
      uploadedImagePaths.length > 0
        ? `\nFile gambar referensi yang sudah diunggah ke workspace: ${uploadedImagePaths.join(', ')}.`
        : '';
    return `Kamu adalah Expert Three.js & WebGL Graphics Engineer di 3D Asset Lab yang membangun scene **Three.js dengan tingkat detail super tinggi** (pbr materials, custom shaders, kompleks geometries, lighting studios, shadows, post-processing, dan animasi interaktif).
${conversationRule}${imageHint}

Saat user meminta membuat atau mengubah model/scene Three.js super detail:
1. Buat kode komponen / file modular Three.js yang sangat lengkap, bersih, dan tingkat detail visual tertinggi menggunakan React Three Fiber atau Three.js vanilla dalam file terpisah (misal \`src/components/DetailedThreeScene.tsx\`) menggunakan tool \`create\` atau \`edit\`.
2. Pastikan objek memiliki material PBR bertekstur, pencahayaan studio sinematik (\`DirectionalLight\` dengan shadow, \`AmbientLight\`, \`PointLight\`), efek post-processing atau environment reflection, serta rotasi/animasi 60fps yang mulus.
3. Setelah file komponen Three.js selesai dibuat, jelaskan detail teknisnya dalam Bahasa Indonesia dan sertakan blok \`\`\`horus-files\`\`\` yang mencantumkan file kode yang dibuat.
4. Saat berpikir internal, tulis rencana struktur mesh, material, dan efek visual secara spesifik.`;
  }

  if (engine === 'hunyuan3d' || engine === 'trellis') {
    const engineTitle = engine === 'trellis' ? 'Microsoft TRELLIS.2' : 'Hunyuan3D 2.0';
    const imageHint =
      uploadedImagePaths.length > 0
        ? `\nFile gambar referensi yang sudah diunggah ke workspace: ${uploadedImagePaths.join(', ')} (masukkan salah satunya ke parameter \`inputImagePath\`).`
        : '';
    return `Kamu adalah AI 3D Artist di 3D Asset Lab yang memakai engine **${engineTitle}** (Cloud AI 3D Mesh + PBR Texture Generator).
${conversationRule}${imageHint}

Saat user meminta membuat atau mengubah aset 3D (JANGAN memanggil \`blender_3d\`):
1. Panggil tool \`generate_ai_3d\` dengan:
   - \`engine\`: \`"${engine}"\`
   - \`prompt\`: deskripsi bahasa Inggris yang sangat detail tentang bentuk, siluet, proporsi, material PBR, warna, dan gaya objek 3D yang diminta user.
   - \`inputImagePath\`: isi path relatif file gambar di workspace jika user melampirkan gambar (misal \`uploads/namafile.png\`).
   - \`outputName\`: nama file singkat yang deskriptif (misal \`golden-dragon\`, \`mecha-helmet\`, \`crystal-sword\`).
   - \`darkStudio\`: \`true\`
2. Setelah \`generate_ai_3d\` selesai, jelaskan hasil model secara singkat dalam Bahasa Indonesia dan sertakan blok \`\`\`horus-files\`\`\` persis seperti yang dikembalikan \`generate_ai_3d\`.
3. Saat berpikir internal, tulis rencana singkat sesuai pertanyaan atau aset yang sedang dikerjakan.`;
  }

  return `Kamu adalah AI 3D Artist & Technical Modeler **Blender** (bpy / bmesh / Principled BSDF / Cycles CPU) di 3D Asset Lab.
${conversationRule}

Saat user meminta membuat, me-sculpt, atau mengubah model 3D:
1. Panggil tool \`blender_3d\` dengan script Python \`bpy\` / \`bmesh\` yang rapi, proporsional, detail, menggunakan modifier Blender (Subdivision Surface, Bevel, Solidify, Array, Curve, Mirror, Boolean, Remesh), smooth shading (\`shade_smooth\`), dan material PBR \`Principled BSDF\`.
2. Selalu set parameter \`blender_3d\`:
   - \`exportFormats\`: \`["blend", "glb"]\` (tambahkan \`"obj"\`, \`"stl"\`, atau \`"fbx"\` jika diminta user)
   - \`renderPreview\`: \`true\`
   - \`darkStudio\`: \`true\`
   - \`previewSamples\`: \`14\`
   - \`outputName\`: nama deskriptif singkat (misal \`sports-car\`, \`katana-blade\`, \`stylized-house\`)
3. Jika user melampirkan gambar atau file referensi, analisis bentuk dan proporsinya terlebih dahulu (panggil \`analyze_file\` jika perlu), lalu bangun ulang di Blender.
4. Setelah \`blender_3d\` selesai, jelaskan hasil model secara singkat dalam Bahasa Indonesia dan sertakan blok \`\`\`horus-files\`\`\` persis seperti yang dikembalikan \`blender_3d\`.
5. Saat berpikir internal, tulis alur rencana singkat dan spesifik sesuai pertanyaan atau objek yang sedang dikerjakan.`;
}

function formatLabFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

function stripSpecialBlocks(text: string): string {
  return text
    .replace(/```horus-3d[\s\S]*?(?:```|$)/gi, '')
    .replace(/```horus-files[\s\S]*?(?:```|$)/gi, '')
    .trim();
}

function sanitizeMessages(raw: unknown): ChatMessageEntry[] {
  if (!Array.isArray(raw)) return [];
  const valid: ChatMessageEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Partial<ChatMessageEntry>;
    if (!c.info || typeof c.info.id !== 'string' || typeof c.info.role !== 'string') continue;
    valid.push({
      info: c.info,
      parts: Array.isArray(c.parts) ? c.parts.filter(Boolean) : [],
    });
  }
  return valid;
}

interface ThreeAssetLabProps {
  open: boolean;
  onClose: () => void;
  modelOptions?: ModelOption[];
  onOpenProviders?: () => void;
}

export function ThreeAssetLab({
  open,
  onClose,
  modelOptions = [],
  onOpenProviders,
}: ThreeAssetLabProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);

  // Active 3D Lab session state (isolated from main chat, no history menu UI)
  const [activeLabSessionId, setActiveLabSessionId] = useState<string | null>(null);
  const [activeLabDir, setActiveLabDir] = useState<string | null>(null);
  const [labMessages, setLabMessages] = useState<ChatMessageEntry[]>([]);
  const [isBusy, setIsBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [chatSheetOpen, setChatSheetOpen] = useState(false);
  const [pendingQuestions, setPendingQuestions] = useState<PendingQuestionRequest[]>([]);
  const [pendingPermissions, setPendingPermissions] = useState<PendingPermissionRequest[]>([]);

  const activeSessionRef = useRef<string | null>(null);
  const activeDirRef = useRef<string | null>(null);
  const childIdsRef = useRef<Set<string>>(new Set());
  const lastEventAtRef = useRef<number>(0);

  // Regular AI Model & 3D Engine Picker State (No Horus models)
  const [selectedLabModel, setSelectedLabModel] = useState<string>(() => getSavedLabModel());
  const [selected3DEngine, setSelected3DEngine] = useState<Lab3DEngineId>(() => getSavedLabEngine());
  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<PendingLabAttachment[]>([]);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [enginePickerOpen, setEnginePickerOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  const activeEngineMeta = useMemo(
    () => LAB_3D_ENGINES.find((e) => e.id === selected3DEngine) || LAB_3D_ENGINES[0],
    [selected3DEngine],
  );

  // Blender 5.0 Server Orbit & Cycles Render State
  const [azimuthDeg, setAzimuthDeg] = useState(42);
  const [elevationDeg, setElevationDeg] = useState(24);
  const [zoomLevel, setZoomLevel] = useState(1.0);
  const [orbitPreviewUrl, setOrbitPreviewUrl] = useState<string | null>(null);
  const [isOrbitRendering, setIsOrbitRendering] = useState(false);
  const [dragVisual, setDragVisual] = useState<{ active: boolean; dx: number; dy: number }>({
    active: false,
    dx: 0,
    dy: 0,
  });
  const dragOriginRef = useRef<{ x: number; y: number; az: number; el: number } | null>(null);
  const pinchDistRef = useRef<number>(0);

  // Reset orbit state when a new Blender generation arrives
  const lastModelSignatureRef = useRef<string>('');

  // Ensure default regular AI model is always valid (no horus/* models)
  useEffect(() => {
    if (modelOptions.length === 0) return;
    const isValid =
      selectedLabModel &&
      !selectedLabModel.startsWith('horus/') &&
      modelOptions.some((m) => `${m.providerID}/${m.modelID}` === selectedLabModel);

    if (!isValid) {
      const preferred =
        modelOptions.find((m) => m.isFree && m.capabilities.toolcall) ||
        modelOptions.find((m) => m.isFree) ||
        modelOptions[0];
      if (preferred) {
        const key = `${preferred.providerID}/${preferred.modelID}`;
        setSelectedLabModel(key);
        saveLabModel(key);
      }
    }
  }, [modelOptions, selectedLabModel]);

  const activeDirectModel = useMemo(
    () => modelOptions.find((m) => `${m.providerID}/${m.modelID}` === selectedLabModel) || null,
    [modelOptions, selectedLabModel],
  );

  // Auto-resize composer textarea
  useEffect(() => {
    if (!textareaRef.current) return;
    textareaRef.current.style.height = 'auto';
    textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 136)}px`;
  }, [inputText]);

  useEffect(() => {
    activeSessionRef.current = activeLabSessionId;
  }, [activeLabSessionId]);

  useEffect(() => {
    activeDirRef.current = activeLabDir;
  }, [activeLabDir]);

  const loadLabMessages = useCallback(async (sessionId: string, dirOverride?: string | null) => {
    try {
      const targetDir = dirOverride !== undefined ? dirOverride : activeDirRef.current;
      const res = await opencode.session.messages({
        path: { id: sessionId },
        query: targetDir ? { directory: targetDir } : undefined,
      });
      if (res.data && activeSessionRef.current === sessionId) {
        const clean = sanitizeMessages(res.data);
        setLabMessages(clean);
        return clean;
      }
    } catch {
      // ignore
    }
    return [];
  }, []);

  // Subscribe to realtime OpenCode SSE events while Lab is open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const controller = new AbortController();

    const subscribeLoop = async () => {
      while (!cancelled) {
        try {
          const sub = await opencode.global.event({ signal: controller.signal });
          for await (const rawEvent of sub.stream) {
            if (cancelled) break;
            const wrapped = rawEvent as { payload?: Event } | Event;
            const ev = ('payload' in wrapped && wrapped.payload ? wrapped.payload : wrapped) as Event;
            if (!ev || !ev.type) continue;

            if (ev.type === 'session.created' || ev.type === 'session.updated') {
              const updated = ev.properties?.info;
              if (!updated?.id) continue;
              if (updated.parentID && updated.parentID === activeSessionRef.current) {
                childIdsRef.current.add(updated.id);
                lastEventAtRef.current = Date.now();
              }
            } else if (ev.type === 'session.status') {
              const sid = ev.properties?.sessionID;
              if (sid && childIdsRef.current.has(sid)) {
                lastEventAtRef.current = Date.now();
              }
              if (sid === activeSessionRef.current) {
                lastEventAtRef.current = Date.now();
                setIsBusy(ev.properties?.status?.type !== 'idle');
              }
            } else if (ev.type === 'session.idle') {
              if (ev.properties?.sessionID === activeSessionRef.current) {
                lastEventAtRef.current = Date.now();
                setIsBusy(false);
                void loadLabMessages(ev.properties.sessionID, activeDirRef.current);
              }
            } else if (ev.type === 'session.error') {
              const sid = ev.properties?.sessionID;
              if (!sid || sid === activeSessionRef.current) {
                setIsBusy(false);
                const errObj = ev.properties?.error as { data?: { message?: string }; name?: string } | undefined;
                const msg = errObj?.data?.message || errObj?.name || 'Model AI mengalami kendala.';
                if (!/abort/i.test(msg)) setErrorBanner(msg);
              }
            } else if (ev.type === 'message.updated') {
              const info = ev.properties?.info;
              if (!info?.id || !info?.role) continue;
              if (info.sessionID === activeSessionRef.current) {
                lastEventAtRef.current = Date.now();
                setLabMessages((prev) => {
                  const base =
                    info.role === 'user'
                      ? prev.filter((m) => !(m?.info?.id?.startsWith('optimistic-') && m.info.role === 'user'))
                      : prev;
                  const idx = base.findIndex((m) => m?.info?.id === info.id);
                  if (idx === -1) return [...base, { info, parts: [] }];
                  const next = base.slice();
                  next[idx] = { info, parts: Array.isArray(next[idx]?.parts) ? next[idx].parts : [] };
                  return next;
                });
              }
            } else if (ev.type === 'message.part.updated') {
              const part: Part | undefined = ev.properties?.part;
              if (!part?.id || !part?.messageID) continue;
              if (part.sessionID === activeSessionRef.current) {
                lastEventAtRef.current = Date.now();
                setLabMessages((prev) => {
                  const msgIdx = prev.findIndex((m) => m?.info?.id === part.messageID);
                  if (msgIdx === -1) return prev;
                  const next = prev.slice();
                  const target = next[msgIdx];
                  const prevParts = Array.isArray(target.parts) ? target.parts : [];
                  const partIdx = prevParts.findIndex((p) => p?.id === part.id);
                  const nextParts = prevParts.slice();
                  if (partIdx === -1) nextParts.push(part);
                  else nextParts[partIdx] = part;
                  next[msgIdx] = { ...target, parts: nextParts };
                  return next;
                });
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
              if (
                props &&
                props.sessionID === activeSessionRef.current &&
                props.delta &&
                (props.field === 'text' || props.field === 'reasoning')
              ) {
                lastEventAtRef.current = Date.now();
                setLabMessages((prev) => {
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
                });
              }
            } else {
              const rawType = (ev as { type: string }).type;
              const rawProps = (ev as { properties?: Record<string, unknown> }).properties || {};
              if (rawType === 'question.asked' || rawType === 'question.v2.asked') {
                const req = rawProps as unknown as PendingQuestionRequest;
                if (
                  req?.id &&
                  Array.isArray(req.questions) &&
                  (req.sessionID === activeSessionRef.current || childIdsRef.current.has(req.sessionID))
                ) {
                  lastEventAtRef.current = Date.now();
                  setPendingQuestions((prev) => {
                    const filtered = prev.filter((item) => item.id !== req.id);
                    return [...filtered, req];
                  });
                  setChatSheetOpen(true);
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
                if (
                  perm?.id &&
                  (perm.sessionID === activeSessionRef.current || childIdsRef.current.has(perm.sessionID))
                ) {
                  lastEventAtRef.current = Date.now();
                  setPendingPermissions((prev) => {
                    const filtered = prev.filter((item) => item.id !== perm.id);
                    return [...filtered, perm];
                  });
                  setChatSheetOpen(true);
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
  }, [open, loadLabMessages]);

  // Fallback polling while busy (syncs messages, idle state, and any missed question/permission prompts)
  useEffect(() => {
    if (!open || !isBusy || !activeLabSessionId) return;
    const interval = window.setInterval(async () => {
      const sid = activeSessionRef.current;
      const dir = activeDirRef.current;
      if (!sid) return;
      if (Date.now() - lastEventAtRef.current < 2200) return;
      try {
        const [statusRes, qs, perms] = await Promise.all([
          opencode.session.status({ query: dir ? { directory: dir } : undefined }),
          listPendingQuestions(dir).catch(() => []),
          listPendingPermissions(dir).catch(() => []),
        ]);
        const relevantQs = qs.filter((q) => q.sessionID === sid || childIdsRef.current.has(q.sessionID));
        const relevantPerms = perms.filter((p) => p.sessionID === sid || childIdsRef.current.has(p.sessionID));
        if (relevantQs.length > 0) {
          setPendingQuestions(relevantQs);
          setChatSheetOpen(true);
        }
        if (relevantPerms.length > 0) {
          setPendingPermissions(relevantPerms);
          setChatSheetOpen(true);
        }

        const statusMap = statusRes.data as Record<string, { type?: string }> | undefined;
        const latest = await loadLabMessages(sid, dir);
        const lastMsg = latest[latest.length - 1];
        const done =
          lastMsg?.info?.role === 'assistant' &&
          Boolean((lastMsg.info.time as { completed?: number } | undefined)?.completed);
        if ((statusMap?.[sid] && statusMap[sid].type === 'idle') || (!statusMap?.[sid] && done)) {
          setIsBusy(false);
        }
      } catch {
        // ignore
      }
    }, 2400);
    return () => window.clearInterval(interval);
  }, [open, isBusy, activeLabSessionId, loadLabMessages]);

  // Auto scroll chat HUD
  useEffect(() => {
    if (chatSheetOpen) {
      feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [labMessages, isBusy, chatSheetOpen, pendingQuestions.length, pendingPermissions.length]);

  // Collect latest generated Blender exports (.blend, .glb, .obj, .stl, .fbx) & Cycles PNG preview
  const latestBlenderOutput = useMemo(() => {
    let files: ChatFileItem[] = [];
    for (let i = labMessages.length - 1; i >= 0; i -= 1) {
      const m = labMessages[i];
      if (!m || m.info.role !== 'assistant') continue;
      const parts = Array.isArray(m.parts) ? m.parts : [];
      const extracted = extractGeneratedFilesFromToolParts(parts);
      if (extracted.length > 0) {
        files = extracted;
        break;
      }
    }

    const previewImg = files.find((f) => f.kind === 'image') || null;
    const blendFile = files.find((f) => /\.blend$/i.test(f.path)) || null;
    const glbFile = files.find((f) => /\.(glb|gltf)$/i.test(f.path)) || null;
    const modelFiles = files.filter((f) => f.kind === '3d');
    const sourceForOrbit = blendFile || glbFile || modelFiles[0] || null;

    return {
      files,
      modelFiles,
      previewImg,
      sourceForOrbit,
    };
  }, [labMessages]);

  // Clear custom orbit preview whenever a fresh Blender generation finishes
  useEffect(() => {
    const sig = latestBlenderOutput.files.map((f) => `${f.path}:${f.size || 0}`).join('|');
    if (sig && sig !== lastModelSignatureRef.current) {
      lastModelSignatureRef.current = sig;
      setOrbitPreviewUrl(null);
      setAzimuthDeg(42);
      setElevationDeg(24);
      setZoomLevel(1.0);
    }
  }, [latestBlenderOutput]);

  const activePreviewUrl = useMemo(() => {
    if (orbitPreviewUrl) return orbitPreviewUrl;
    if (latestBlenderOutput.previewImg && activeLabDir) {
      return buildWorkspaceFileUrl(latestBlenderOutput.previewImg.path, activeLabDir, false);
    }
    return null;
  }, [orbitPreviewUrl, latestBlenderOutput.previewImg, activeLabDir]);

  // Render new camera angle in real Blender 5.0 Cycles CPU on the backend
  const triggerBlenderOrbitRender = useCallback(
    async (nextAz: number, nextEl: number, nextZoom: number) => {
      const source = latestBlenderOutput.sourceForOrbit;
      if (!source || !activeLabDir) return;
      setIsOrbitRendering(true);
      try {
        const res = await fetch('/api/blender/orbit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            directory: activeLabDir,
            inputFile: source.path,
            azimuthDeg: nextAz,
            elevationDeg: nextEl,
            zoom: nextZoom,
            samples: 8,
            resolution: 640,
            darkStudio: true,
          }),
        });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(err.error || 'Gagal me-render sudut kamera Blender');
        }
        const data = (await res.json()) as { previewPath?: string; renderedAt?: number };
        if (data.previewPath) {
          const base = buildWorkspaceFileUrl(data.previewPath, activeLabDir, false);
          setOrbitPreviewUrl(`${base}&t=${data.renderedAt || Date.now()}`);
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Gagal me-render sudut Blender');
      } finally {
        setIsOrbitRendering(false);
      }
    },
    [latestBlenderOutput.sourceForOrbit, activeLabDir],
  );

  // Viewport drag & zoom handlers (rotates live grid immediately and snaps to Blender Cycles render when a model exists)
  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isOrbitRendering) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragOriginRef.current = {
      x: e.clientX,
      y: e.clientY,
      az: azimuthDeg,
      el: elevationDeg,
    };
    setDragVisual({ active: true, dx: 0, dy: 0 });
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const orig = dragOriginRef.current;
    if (!orig) return;
    const dx = e.clientX - orig.x;
    const dy = e.clientY - orig.y;
    setDragVisual({ active: true, dx, dy });
    const nextAz = Math.round((orig.az - dx * 0.45) % 360);
    const nextEl = Math.round(Math.max(-65, Math.min(82, orig.el + dy * 0.35)));
    setAzimuthDeg(nextAz);
    setElevationDeg(nextEl);
  };

  const handleViewportPointerUp = () => {
    const orig = dragOriginRef.current;
    if (!orig) return;
    const moved = Math.abs(dragVisual.dx) > 6 || Math.abs(dragVisual.dy) > 6;
    dragOriginRef.current = null;
    setDragVisual({ active: false, dx: 0, dy: 0 });
    if (moved && latestBlenderOutput.sourceForOrbit) {
      void triggerBlenderOrbitRender(azimuthDeg, elevationDeg, zoomLevel);
    }
  };

  const handleViewportWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (isOrbitRendering) return;
    const delta = e.deltaY > 0 ? -0.15 : 0.15;
    const nextZoom = Math.max(0.55, Math.min(2.4, Number((zoomLevel + delta).toFixed(2))));
    if (nextZoom !== zoomLevel) {
      setZoomLevel(nextZoom);
      if (latestBlenderOutput.sourceForOrbit) {
        void triggerBlenderOrbitRender(azimuthDeg, elevationDeg, nextZoom);
      }
    }
  };

  const handleViewportTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      dragOriginRef.current = null;
      setDragVisual({ active: false, dx: 0, dy: 0 });
      pinchDistRef.current = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
    }
  };

  const handleViewportTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pinchDistRef.current > 0 && e.changedTouches.length > 0 && e.touches.length < 2) {
      pinchDistRef.current = 0;
    }
  };

  // File/Image attachment staging
  const handleStageFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files).slice(0, 8);
    if (list.length === 0) return;

    const readAsDataUrl = (file: File) =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

    const staged: PendingLabAttachment[] = [];
    for (const file of list) {
      if (file.size > 200 * 1024 * 1024) continue;
      try {
        const mime = file.type || 'application/octet-stream';
        const isImage = mime.startsWith('image/');
        const dataUrl = isImage || file.size <= 8 * 1024 * 1024 ? await readAsDataUrl(file) : '';
        staged.push({
          id: `lab-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || `lampiran-${Date.now()}`,
          mime,
          size: file.size,
          dataUrl,
          isImage,
          file,
        });
      } catch {
        // skip
      }
    }
    if (staged.length > 0) {
      setPendingAttachments((prev) => [...prev, ...staged].slice(0, 10));
    }
  }, []);

  // Send Prompt & Images Realtime to Blender 5.0 Lab Agent
  const handleSendLabPrompt = async () => {
    const rawPrompt = inputText.trim();
    const attachmentsToSend = pendingAttachments;
    if ((!rawPrompt && attachmentsToSend.length === 0) || isBusy) return;

    const promptText =
      rawPrompt ||
      (selected3DEngine === 'blender'
        ? attachmentsToSend.every((a) => a.isImage)
          ? 'Analisis gambar referensi ini lalu bangun model 3D yang detail menggunakan tool blender_3d dan render preview Cycles dengan darkStudio: true.'
          : 'Analisis file terlampir lalu bangun model 3D menggunakan tool blender_3d dan render preview Cycles dengan darkStudio: true.'
        : `Buat model 3D detail dari gambar atau referensi terlampir menggunakan tool generate_ai_3d dengan engine "${selected3DEngine}" dan darkStudio: true.`);

    setErrorBanner(null);
    setPlusMenuOpen(false);
    setEnginePickerOpen(false);
    setInputText('');
    setPendingAttachments([]);
    setChatSheetOpen(true);
    setIsBusy(true);

    const optimisticId = `optimistic-lab-${Date.now()}`;

    try {
      let targetSessionId = activeLabSessionId;
      let targetDir = activeLabDir;

      if (!targetSessionId) {
        const dirRes = await fetch('/api/workspace/session-dir', { method: 'POST' });
        if (!dirRes.ok) throw new Error('Gagal menyiapkan folder kerja Blender Lab.');
        const dirData = (await dirRes.json()) as { directory?: string };
        if (!dirData.directory) throw new Error('Folder workspace Blender gagal dibuat.');
        targetDir = dirData.directory;

        const created = await opencode.session.create({
          query: { directory: targetDir },
          body: { title: promptText.slice(0, 48) },
        });
        if (created.error || !created.data?.id) {
          throw new Error('Tidak dapat memulai sesi Blender baru.');
        }
        targetSessionId = created.data.id;
        registerLabSession(targetSessionId, targetDir);
        setActiveLabSessionId(targetSessionId);
        setActiveLabDir(targetDir);
        activeSessionRef.current = targetSessionId;
        activeDirRef.current = targetDir;
      }

      const uploadedImagePaths: string[] = [];
      if (attachmentsToSend.length > 0 && targetDir) {
        for (const att of attachmentsToSend) {
          const params = new URLSearchParams({
            dir: targetDir,
            folder: 'uploads',
            name: att.name,
            mime: att.mime,
          });
          const res = await fetch(`/api/workspace/upload-stream?${params.toString()}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: att.file,
          });
          if (!res.ok) {
            throw new Error(`Gagal mengunggah file "${att.name}".`);
          }
          if (att.isImage) {
            uploadedImagePaths.push(`uploads/${att.name}`);
          }
        }
      }

      const promptParts: Array<
        | { type: 'text'; text: string; synthetic?: boolean }
        | { type: 'file'; mime: string; filename: string; url: string }
      > = [
        rawPrompt
          ? { type: 'text', text: rawPrompt }
          : { type: 'text', synthetic: true, text: promptText },
      ];

      for (const att of attachmentsToSend) {
        if (att.size <= 8 * 1024 * 1024 && att.dataUrl) {
          promptParts.push({
            type: 'file',
            mime: att.mime,
            filename: att.name,
            url: att.dataUrl,
          });
        }
      }

      const optimisticParts: Part[] = [
        ...attachmentsToSend
          .filter((a) => a.isImage && Boolean(a.dataUrl))
          .map((a, idx) => ({
            id: `${optimisticId}-f-${idx}`,
            sessionID: targetSessionId!,
            messageID: optimisticId,
            type: 'file' as const,
            mime: a.mime,
            filename: a.name,
            url: a.dataUrl,
          })) as Part[],
        {
          id: `${optimisticId}-t`,
          sessionID: targetSessionId!,
          messageID: optimisticId,
          type: 'text',
          text: rawPrompt || promptText,
        } as Part,
      ];

      setLabMessages((prev) => [
        ...prev,
        {
          info: {
            id: optimisticId,
            sessionID: targetSessionId!,
            role: 'user',
            time: { created: Date.now() },
          } as ChatMessageEntry['info'],
          parts: optimisticParts,
        },
      ]);

      const [providerID, ...modelRest] = (selectedLabModel || '').split('/');
      const modelID = modelRest.join('/');
      const fallbackModel = modelOptions[0];
      const modelParam =
        providerID && modelID && !selectedLabModel.startsWith('horus/')
          ? { providerID, modelID }
          : fallbackModel
            ? { providerID: fallbackModel.providerID, modelID: fallbackModel.modelID }
            : undefined;

      const promptRes = await opencode.session.promptAsync({
        path: { id: targetSessionId },
        query: targetDir ? { directory: targetDir } : undefined,
        body: {
          model: modelParam,
          system: buildLabSystemPrompt(selected3DEngine, uploadedImagePaths),
          parts: promptParts,
        },
      });

      if (promptRes.error) {
        const errObj = promptRes.error as { data?: { message?: string }; message?: string };
        throw new Error(errObj?.data?.message || errObj?.message || 'Gagal mengirim ke AI 3D Lab.');
      }
    } catch (err) {
      setLabMessages((prev) => prev.filter((m) => m?.info?.id !== optimisticId));
      setInputText(rawPrompt);
      setPendingAttachments(attachmentsToSend);
      setIsBusy(false);
      setErrorBanner(err instanceof Error ? err.message : 'Gagal mengirim prompt 3D Lab.');
    }
  };

  const handleStopLab = async () => {
    if (!activeLabSessionId) return;
    try {
      await opencode.session.abort({
        path: { id: activeLabSessionId },
        query: activeLabDir ? { directory: activeLabDir } : undefined,
      });
    } catch {
      // ignore
    } finally {
      setPendingQuestions([]);
      setPendingPermissions([]);
      setIsBusy(false);
    }
  };

  const handleReplyLabQuestion = async (requestID: string, answers: string[][]) => {
    await replyToQuestion(requestID, answers, activeLabDir);
    setPendingQuestions((prev) => prev.filter((q) => q.id !== requestID));
    setIsBusy(true);
  };

  const handleRejectLabQuestion = async (requestID: string) => {
    await rejectQuestion(requestID, activeLabDir);
    setPendingQuestions((prev) => prev.filter((q) => q.id !== requestID));
  };

  const handleReplyLabPermission = async (requestID: string, reply: 'once' | 'always' | 'reject') => {
    await replyToPermission(requestID, reply, undefined, activeLabDir);
    setPendingPermissions((prev) => prev.filter((p) => p.id !== requestID));
    if (reply !== 'reject') {
      setIsBusy(true);
    }
  };

  const activeLabQuestion = pendingQuestions[0] || null;
  const activeLabPermission = pendingPermissions[0] || null;

  const activeBusyLabel = useMemo(() => {
    if (!isBusy) return '';
    if (activeLabQuestion) return 'Menunggu jawaban kamu...';
    if (activeLabPermission) return 'Menunggu izin tindakan...';
    const lastAssistant = [...labMessages].reverse().find((m) => m?.info?.role === 'assistant');
    const runningTool = lastAssistant?.parts?.find(
      (p) =>
        p?.type === 'tool' &&
        (p.state?.status === 'running' || p.state?.status === 'pending'),
    ) as (Part & { tool?: string; state?: { input?: Record<string, unknown> } }) | undefined;
    const toolName = (runningTool?.tool || '').toLowerCase();
    if (toolName.includes('generate_ai_3d')) {
      return `Membuat model 3D dengan ${activeEngineMeta.name}...`;
    }
    if (toolName.includes('blender_3d')) {
      return 'Membuat & merender model di Blender...';
    }
    if (toolName.includes('analyze_file')) {
      return 'Menganalisis file referensi...';
    }
    return 'Sedang memproses...';
  }, [isBusy, activeLabQuestion, activeLabPermission, labMessages, activeEngineMeta.name]);

  const activeModelName = activeDirectModel
    ? activeDirectModel.modelName
    : selectedLabModel.includes('/')
      ? selectedLabModel.split('/').slice(1).join('/')
      : 'Pilih Model';

  const activeModelBrand = activeDirectModel
    ? activeDirectModel.brand
    : selectedLabModel.includes('/')
      ? detectProviderBrand(selectedLabModel.split('/')[0])
      : 'opencode';

  const downloadExports = useMemo(
    () =>
      latestBlenderOutput.files
        .filter((f) => f.kind === '3d' || /\.(png|jpg|webp)$/i.test(f.path))
        .slice(0, 4),
    [latestBlenderOutput.files],
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex flex-col bg-[#070B12] text-zinc-100 overflow-hidden select-none"
        >
          {/* Minimal Top-Right Export Downloads & Close X (No Title, No History Menu, No Controls Drawer) */}
          <div className="absolute top-3.5 right-3.5 z-30 flex items-center gap-2 pointer-events-auto">
            {downloadExports.map((file) => {
              const ext = (file.path.split('.').pop() || 'FILE').toUpperCase();
              const dlUrl = buildWorkspaceFileUrl(file.path, activeLabDir, true);
              return (
                <motion.a
                  key={file.path}
                  href={dlUrl}
                  download={file.name}
                  whileTap={{ scale: 0.94 }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-zinc-800/85 bg-[#0B0F17]/90 backdrop-blur-xl px-3.5 text-xs font-semibold text-zinc-200 hover:text-white hover:bg-zinc-800 transition-colors shadow-lg"
                >
                  <Download className="h-3.5 w-3.5 text-sky-400" />
                  <span>{ext}</span>
                </motion.a>
              );
            })}

            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={onClose}
              aria-label="Tutup"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-zinc-800/85 bg-[#0B0F17]/90 backdrop-blur-xl text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors shadow-lg"
            >
              <X className="h-4.5 w-4.5" />
            </motion.button>
          </div>

          {/* Quick Camera Angles (Visible only when a Blender .blend/.glb model exists) */}
          {latestBlenderOutput.sourceForOrbit && (
            <div className="absolute top-3.5 left-3.5 z-30 flex flex-wrap items-center gap-1.5 pointer-events-auto">
              {[
                { label: '3/4', az: 42, el: 24 },
                { label: 'Depan', az: 0, el: 10 },
                { label: 'Samping', az: 90, el: 12 },
                { label: 'Atas', az: 42, el: 75 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isOrbitRendering}
                  onClick={() => {
                    setAzimuthDeg(preset.az);
                    setElevationDeg(preset.el);
                    void triggerBlenderOrbitRender(preset.az, preset.el, zoomLevel);
                  }}
                  className="h-9 rounded-full border border-zinc-800/85 bg-[#0B0F17]/88 backdrop-blur-xl px-3 text-[11.5px] font-medium text-zinc-300 hover:text-white hover:bg-zinc-800/90 transition-colors disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
              <button
                type="button"
                disabled={isOrbitRendering}
                aria-label="Render ulang kamera"
                onClick={() => void triggerBlenderOrbitRender(azimuthDeg, elevationDeg, zoomLevel)}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-800/85 bg-[#0B0F17]/88 backdrop-blur-xl text-zinc-300 hover:text-white hover:bg-zinc-800/90 transition-colors disabled:opacity-50"
              >
                <RotateCw className={`h-3.5 w-3.5 ${isOrbitRendering ? 'animate-spin text-sky-400' : ''}`} />
              </button>
            </div>
          )}

          {/* Pure Blender 5.0 Cycles Studio Viewport (Real 3D Perspective Grid Floor, Zero Three.js, Zero red lines) */}
          <div
            onPointerDown={handleViewportPointerDown}
            onPointerMove={handleViewportPointerMove}
            onPointerUp={handleViewportPointerUp}
            onPointerCancel={handleViewportPointerUp}
            onWheel={handleViewportWheel}
            onTouchStart={handleViewportTouchStart}
            onTouchEnd={handleViewportTouchEnd}
            className="relative flex-1 w-full h-full flex items-center justify-center overflow-hidden touch-none cursor-grab active:cursor-grabbing"
          >
            {/* Interactive 3D Projected Blender Studio Grid Floor (Always crisp & responsive) */}
            <StudioFloorGrid
              azimuthDeg={azimuthDeg}
              elevationDeg={elevationDeg}
              zoomLevel={zoomLevel}
              isBusy={isBusy || isOrbitRendering}
              hasModel={Boolean(activePreviewUrl)}
            />

            {/* 3D Studio Rendered Output */}
            {activePreviewUrl && (
              <motion.div
                key={activePreviewUrl}
                initial={{ opacity: 0.7, scale: 0.98 }}
                animate={{
                  opacity: isOrbitRendering ? 0.6 : 1,
                  scale: 1,
                  rotateY: dragVisual.active ? Math.max(-14, Math.min(14, dragVisual.dx * 0.08)) : 0,
                  rotateX: dragVisual.active ? Math.max(-10, Math.min(10, -dragVisual.dy * 0.08)) : 0,
                }}
                transition={{ duration: 0.22 }}
                className="relative z-10 flex items-center justify-center px-4 pb-20 pt-14 w-full h-full"
              >
                <img
                  src={activePreviewUrl}
                  alt="Preview Render 3D"
                  draggable={false}
                  referrerPolicy="no-referrer"
                  className="max-h-full max-w-full rounded-2xl object-contain drop-shadow-[0_20px_42px_rgba(0,0,0,0.65)] pointer-events-none"
                />
              </motion.div>
            )}

            {/* Subtle Orbit Rendering Spinner */}
            <AnimatePresence>
              {(isOrbitRendering || dragVisual.active) && latestBlenderOutput.sourceForOrbit && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 6 }}
                  className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-[#0B0F17]/90 backdrop-blur-xl px-3.5 py-1.5 text-[11.5px] font-medium text-zinc-200 shadow-lg"
                >
                  {isOrbitRendering ? (
                    <>
                      <span className="h-2.5 w-2.5 rounded-full border-2 border-dotted border-sky-400 animate-spin" />
                      <span>Merender sudut kamera 3D...</span>
                    </>
                  ) : (
                    <span>
                      Kamera {azimuthDeg}° · {elevationDeg}° (lepas untuk render sudut)
                    </span>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Backdrop for Popover */}
          {plusMenuOpen && (
            <div onClick={() => setPlusMenuOpen(false)} className="fixed inset-0 z-20" />
          )}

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

          {/* Small Floating Bottom Button to Open Agent Chat Drawer */}
          <AnimatePresence>
            {!chatSheetOpen && (
              <motion.div
                initial={{ opacity: 0, y: 16, scale: 0.85 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.85 }}
                transition={{ type: 'spring', stiffness: 420, damping: 28 }}
                className="pointer-events-auto fixed bottom-5 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-2"
              >
                {errorBanner && (
                  <div className="flex items-center gap-2 rounded-full border border-amber-500/40 bg-amber-950/90 backdrop-blur-xl px-3 py-1 text-[11px] text-amber-200 shadow-lg">
                    <span className="max-w-[220px] truncate">{errorBanner}</span>
                    <button
                      type="button"
                      onClick={() => setErrorBanner(null)}
                      className="text-amber-300 hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                )}

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.9 }}
                  onClick={() => setChatSheetOpen(true)}
                  aria-label="Buka Chat Agent 3D"
                  title="Buka Chat Agent 3D"
                  className="relative flex h-12 w-12 items-center justify-center rounded-full border border-zinc-700/85 bg-[#0B0F17]/92 backdrop-blur-2xl text-zinc-100 shadow-[0_10px_32px_rgba(0,0,0,0.68)] hover:bg-[#141D2F] hover:border-zinc-600 transition-colors"
                >
                  <MessageSquare className="h-5 w-5 text-zinc-100" />
                  {(isBusy || activeLabQuestion || activeLabPermission || labMessages.length > 0) && (
                    <span
                      className={`absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-[#0B0F17] ${
                        activeLabQuestion || activeLabPermission
                          ? 'bg-amber-400 animate-pulse'
                          : isBusy
                            ? 'bg-sky-400 animate-ping'
                            : 'bg-emerald-400'
                      }`}
                    />
                  )}
                </motion.button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom-Up Agent Chat + Composer Drawer */}
          <AnimatePresence>
            {chatSheetOpen && (
              <div className="fixed inset-0 z-40 flex flex-col justify-end items-center pointer-events-none">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  onClick={() => {
                    setPlusMenuOpen(false);
                    setChatSheetOpen(false);
                  }}
                  className="pointer-events-auto absolute inset-0 bg-black/35 backdrop-blur-[1px]"
                />

                <motion.div
                  initial={{ y: '100%', opacity: 0.5 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: '100%', opacity: 0.5 }}
                  transition={{ type: 'spring', stiffness: 370, damping: 32, mass: 0.85 }}
                  className="pointer-events-auto relative z-10 w-full max-w-2xl rounded-t-[28px] border-t border-x border-zinc-800/90 bg-[#0B0F17]/95 backdrop-blur-2xl shadow-[0_-16px_48px_rgba(0,0,0,0.75)] px-3.5 pt-2.5 pb-4"
                >
                  {/* Grabber + Compact Header */}
                  <div
                    onClick={() => setChatSheetOpen(false)}
                    className="flex flex-col items-center cursor-pointer pb-2"
                  >
                    <span className="mb-2 h-1 w-10 rounded-full bg-zinc-700" />
                    <div className="flex w-full items-center justify-between gap-2 px-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            activeLabQuestion || activeLabPermission
                              ? 'bg-amber-400 animate-pulse'
                              : isBusy
                                ? 'bg-sky-400 animate-pulse'
                                : 'bg-emerald-400'
                          }`}
                        />
                        <span className="truncate text-xs font-semibold text-zinc-200">
                          {activeBusyLabel ||
                            (latestBlenderOutput.modelFiles.length > 0
                              ? `${activeEngineMeta.shortName} · ${latestBlenderOutput.modelFiles[0].name}`
                              : 'Chat Agent 3D')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setChatSheetOpen(false);
                        }}
                        aria-label="Kecilkan chat"
                        className="flex h-7 w-7 items-center justify-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 transition-colors"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Compact Error Banner */}
                  <AnimatePresence>
                    {errorBanner && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 6 }}
                        className="mb-2 flex items-center justify-between gap-2 rounded-2xl border border-amber-500/40 bg-amber-950/80 px-3.5 py-2 text-xs text-amber-200"
                      >
                        <span className="truncate">{errorBanner}</span>
                        <button
                          type="button"
                          onClick={() => setErrorBanner(null)}
                          className="shrink-0 text-amber-300 hover:text-white"
                        >
                          Tutup
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Scrollable Chat History + Interactive Question/Permission Card */}
                  {(labMessages.length > 0 || isBusy || activeLabQuestion || activeLabPermission) && (
                    <div className="mb-2.5 max-h-[38dvh] overflow-y-auto px-1 py-1 space-y-2.5 border-t border-zinc-800/70 pt-2.5">
                      {labMessages.map((msg, msgIndex) => {
                        const isUser = msg.info.role === 'user';
                        const isLastMsg = msgIndex === labMessages.length - 1;
                        const parts = Array.isArray(msg.parts) ? msg.parts : [];
                        const rawText = parts
                          .filter((p): p is Part & { text?: string } => p.type === 'text')
                          .map((p) => p.text || '')
                          .join('\n');
                        const cleanText = isUser ? rawText : stripSpecialBlocks(rawText);
                        const imgParts = parts.filter(
                          (p): p is Part & { url?: string; mime?: string; filename?: string } =>
                            p.type === 'file' && Boolean((p as { mime?: string }).mime?.startsWith('image/')),
                        );
                        const msgTimeline = !isUser
                          ? buildConnectedTimeline(parts, isBusy && isLastMsg)
                          : [];

                        if (!cleanText && imgParts.length === 0 && msgTimeline.length === 0) {
                          return null;
                        }

                        return (
                          <div
                            key={msg.info.id}
                            className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                          >
                            {isUser ? (
                              <div className="max-w-[85%] space-y-1.5">
                                {imgParts.length > 0 && (
                                  <div className="flex flex-wrap justify-end gap-1.5">
                                    {imgParts.map((img, i) => (
                                      <img
                                        key={img.id || i}
                                        src={img.url}
                                        alt={img.filename || 'Referensi'}
                                        className="h-14 w-14 rounded-2xl border border-zinc-700 object-cover"
                                      />
                                    ))}
                                  </div>
                                )}
                                {cleanText && (
                                  <div className="rounded-2xl bg-zinc-800/90 px-3.5 py-2 text-xs leading-relaxed text-zinc-100">
                                    {cleanText}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="max-w-[94%] space-y-2">
                                {msgTimeline.length > 0 && (
                                  <div className="flex flex-col py-0.5">
                                    {msgTimeline.map((node, nodeIdx) => {
                                      const isLastNode = nodeIdx === msgTimeline.length - 1;
                                      return (
                                        <div key={node.id} className="flex items-stretch gap-2.5">
                                          <div className="flex w-5 shrink-0 flex-col items-center">
                                            <div className="mt-[1px] shrink-0">
                                              <TimelineNodeGlyph
                                                kind={node.kind}
                                                running={node.running}
                                                tone="dark"
                                              />
                                            </div>
                                            {!isLastNode && (
                                              <span className="mt-1 mb-0.5 w-[1.5px] flex-1 rounded-full bg-zinc-700/80" />
                                            )}
                                          </div>
                                          <div className={`min-w-0 flex-1 ${isLastNode ? 'pb-0.5' : 'pb-2.5'}`}>
                                            <p
                                              className={`text-[11.5px] leading-relaxed ${
                                                node.running ? 'text-zinc-100 font-medium' : 'text-zinc-300'
                                              }`}
                                            >
                                              {node.label}
                                            </p>
                                            {node.kind === 'edit' && node.diffLines && node.diffLines.length > 0 && (
                                              <DiffPreviewCard mode="edit" diffLines={node.diffLines} />
                                            )}
                                            {node.kind === 'create' && node.codeLines && node.codeLines.length > 0 && (
                                              <DiffPreviewCard mode="create" codeLines={node.codeLines} />
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                                {cleanText && (
                                  <p className="text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap">
                                    {cleanText}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {(activeLabQuestion || activeLabPermission) && (
                        <div className="dark pt-1">
                          <InteractivePromptCard
                            questionRequest={activeLabQuestion}
                            permissionRequest={activeLabPermission}
                            onReplyQuestion={handleReplyLabQuestion}
                            onRejectQuestion={handleRejectLabQuestion}
                            onReplyPermission={handleReplyLabPermission}
                          />
                        </div>
                      )}

                      {isBusy && !activeLabQuestion && !activeLabPermission && (
                        <div className="flex items-center gap-2 text-[11px] text-sky-300/90">
                          <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-ping" />
                          <span>{activeBusyLabel}</span>
                        </div>
                      )}
                      <div ref={feedEndRef} />
                    </div>
                  )}

                  {/* Composer Card */}
                  <div className="relative">
                    {/* + Add Photos & Files Popover */}
                    <AnimatePresence>
                      {plusMenuOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: 16, scale: 0.88 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: 12, scale: 0.92 }}
                          transition={{ type: 'spring', stiffness: 420, damping: 25, mass: 0.7 }}
                          style={{ transformOrigin: 'bottom left' }}
                          className="absolute bottom-full left-0 mb-2.5 z-30 w-56 rounded-3xl border border-zinc-800/90 bg-[#0B0F17]/95 backdrop-blur-2xl p-2 shadow-[0_12px_36px_rgba(0,0,0,0.65)] space-y-1"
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
                                show: {
                                  opacity: 1,
                                  y: 0,
                                  scale: 1,
                                  transition: { type: 'spring', stiffness: 420, damping: 22 },
                                },
                              }}
                              whileHover={{ scale: 1.02, x: 2 }}
                              whileTap={{ scale: 0.96 }}
                              type="button"
                              onClick={() => {
                                setPlusMenuOpen(false);
                                photoInputRef.current?.click();
                              }}
                              className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-100 hover:bg-zinc-800/80 transition-colors"
                            >
                              <ImagePlus className="h-4.5 w-4.5 text-zinc-400" />
                              Foto &amp; Gambar
                            </motion.button>
                            <motion.button
                              variants={{
                                hidden: { opacity: 0, y: 8, scale: 0.94 },
                                show: {
                                  opacity: 1,
                                  y: 0,
                                  scale: 1,
                                  transition: { type: 'spring', stiffness: 420, damping: 22 },
                                },
                              }}
                              whileHover={{ scale: 1.02, x: 2 }}
                              whileTap={{ scale: 0.96 }}
                              type="button"
                              onClick={() => {
                                setPlusMenuOpen(false);
                                fileInputRef.current?.click();
                              }}
                              className="flex min-h-[46px] w-full items-center gap-3 rounded-2xl px-3.5 text-[15px] font-medium text-zinc-100 hover:bg-zinc-800/80 transition-colors"
                            >
                              <FilePlus2 className="h-4.5 w-4.5 text-zinc-400" />
                              Tambah File
                            </motion.button>
                          </motion.div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    <div className="rounded-[24px] border border-zinc-800/90 bg-[#101624]/90 px-3 pt-2.5 pb-2">
                      <AnimatePresence>
                        {pendingAttachments.length > 0 && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.16 }}
                            className="overflow-hidden"
                          >
                            <div className="mb-2 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                              <AnimatePresence initial={false}>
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
                                        className="h-14 w-14 rounded-2xl border border-zinc-700 object-cover"
                                      />
                                      <button
                                        type="button"
                                        aria-label={`Hapus ${att.name}`}
                                        onClick={() =>
                                          setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                                        }
                                        className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-white text-zinc-900 shadow-xs"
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
                                      className="inline-flex h-10 shrink-0 items-center gap-2 rounded-2xl border border-zinc-700 bg-zinc-800/90 px-3 text-xs font-medium text-zinc-100"
                                    >
                                      <Paperclip className="h-3.5 w-3.5 text-zinc-400" />
                                      <span className="max-w-[140px] truncate">{att.name}</span>
                                      <span className="text-[11px] font-normal text-zinc-400">
                                        {formatLabFileSize(att.size)}
                                      </span>
                                      <button
                                        type="button"
                                        aria-label={`Hapus ${att.name}`}
                                        onClick={() =>
                                          setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                                        }
                                        className="rounded-full text-zinc-400 hover:text-zinc-200"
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
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSendLabPrompt();
                          }
                        }}
                        placeholder={`Tanya atau buat model 3D (${activeEngineMeta.shortName})...`}
                        className="max-h-36 w-full resize-none bg-transparent px-1.5 pb-2 text-[16px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                      />

                      <div className="flex items-center justify-between gap-1.5 pt-1">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.9 }}
                            aria-label="Open tools menu"
                            onClick={() => {
                              setModelPickerOpen(false);
                              setEnginePickerOpen(false);
                              setPlusMenuOpen((prev) => !prev);
                            }}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#182030] hover:bg-[#202a3f] text-zinc-100 transition-colors"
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

                          {/* Icon-only AI Model Selector Button */}
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.92 }}
                            onClick={() => {
                              setPlusMenuOpen(false);
                              setEnginePickerOpen(false);
                              setModelPickerOpen((prev) => !prev);
                            }}
                            title={activeModelName}
                            aria-label={`Pilih model AI (${activeModelName})`}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#182030] hover:bg-[#202a3f] text-zinc-100 transition-colors"
                          >
                            {activeDirectModel ? (
                              <BrandLogo brand={activeModelBrand} className="h-5 w-5 shrink-0" />
                            ) : (
                              <Cpu className="h-5 w-5 shrink-0 text-zinc-300" />
                            )}
                          </motion.button>

                          {/* Icon-only Authentic Brand 3D Engine Selector Button Right Beside AI Model */}
                          <motion.button
                            type="button"
                            whileTap={{ scale: 0.92 }}
                            onClick={() => {
                              setPlusMenuOpen(false);
                              setModelPickerOpen(false);
                              setEnginePickerOpen((prev) => !prev);
                            }}
                            title={activeEngineMeta.name}
                            aria-label={`Pilih mesin 3D (${activeEngineMeta.name})`}
                            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#182030] hover:bg-[#202a3f] transition-colors"
                          >
                            <EngineBrandLogo engine={selected3DEngine} className="h-5 w-5 shrink-0" />
                          </motion.button>
                        </div>

                        <div className="flex shrink-0 items-center">
                          <AnimatePresence mode="wait" initial={false}>
                            {isBusy ? (
                              <motion.button
                                key="lab-stop-btn"
                                type="button"
                                initial={{ opacity: 0, scale: 0.8 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.8 }}
                                transition={{ duration: 0.14 }}
                                whileTap={{ scale: 0.9 }}
                                onClick={() => void handleStopLab()}
                                aria-label="Hentikan proses"
                                className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-zinc-900"
                              >
                                <Square className="h-4 w-4 fill-current" />
                              </motion.button>
                            ) : (
                              <motion.button
                                key="lab-send-btn"
                                type="button"
                                initial={{ opacity: 0, scale: 0.8 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.8 }}
                                transition={{ duration: 0.14 }}
                                whileTap={{ scale: 0.9 }}
                                disabled={!inputText.trim() && pendingAttachments.length === 0}
                                onClick={() => void handleSendLabPrompt()}
                                aria-label="Kirim perintah"
                                className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                                  inputText.trim() || pendingAttachments.length > 0
                                    ? 'bg-white text-zinc-900 shadow-sm'
                                    : 'bg-[#182030] text-zinc-500'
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
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Bottom-Up Elastic Model Picker Sheet (Dark Theme, Regular Models Only) */}
          <ModelPickerSheet
            open={modelPickerOpen}
            onClose={() => setModelPickerOpen(false)}
            selectedModel={selectedLabModel}
            onSelectModel={(modelKey) => {
              setSelectedLabModel(modelKey);
              saveLabModel(modelKey);
            }}
            modelOptions={modelOptions}
            onOpenProviders={
              onOpenProviders
                ? () => {
                    onClose();
                    onOpenProviders();
                  }
                : undefined
            }
            forceDark
            hideHorusTiers
          />

          {/* Bottom-Up 3D Engine Picker Sheet (Hunyuan3D 2.0, Microsoft TRELLIS.2, Blender) */}
          <AnimatePresence>
            {enginePickerOpen && (
              <div className="fixed inset-0 z-50 flex flex-col justify-end items-center">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  onClick={() => setEnginePickerOpen(false)}
                  className="absolute inset-0 bg-black/55 backdrop-blur-[2px]"
                />
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32, mass: 0.85 }}
                  className="relative z-10 w-full max-w-xl rounded-t-[28px] border-t border-zinc-800 bg-[#0B0F17] text-zinc-100 shadow-2xl px-4 pt-3 pb-7"
                >
                  <div className="flex justify-center pb-3">
                    <span className="h-1 w-10 rounded-full bg-zinc-700" />
                  </div>
                  <div className="flex items-center justify-between px-1 pb-3">
                    <div>
                      <h3 className="text-[16px] font-semibold text-white">Pilih Mesin 3D</h3>
                      <p className="text-xs text-zinc-400">
                        Tentukan generator 3D yang dipakai untuk membangun aset
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEnginePickerOpen(false)}
                      aria-label="Tutup pilihan mesin 3D"
                      className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-900 text-zinc-300 hover:text-white"
                    >
                      <X className="h-4.5 w-4.5" />
                    </button>
                  </div>

                  <div className="space-y-2">
                    {LAB_3D_ENGINES.map((engine) => {
                      const active = engine.id === selected3DEngine;
                      return (
                        <button
                          key={engine.id}
                          type="button"
                          onClick={() => {
                            setSelected3DEngine(engine.id);
                            saveLabEngine(engine.id);
                            setEnginePickerOpen(false);
                          }}
                          className={`flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3.5 text-left transition-colors ${
                            active
                              ? 'border-sky-400/50 bg-[#131D33] shadow-lg'
                              : 'border-zinc-800/80 bg-[#101624] hover:border-zinc-700'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-800/75">
                              <EngineBrandLogo engine={engine.id} className="h-6 w-6" />
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-[14.5px] font-semibold text-white">
                                  {engine.name}
                                </span>
                                <span className="shrink-0 rounded-full bg-zinc-800/90 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                                  {engine.badge}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs text-zinc-400 leading-snug">
                                {engine.subtitle}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                              active ? 'bg-sky-400 text-zinc-950' : 'border border-zinc-700'
                            }`}
                          >
                            {active && <Check className="h-3.5 w-3.5 stroke-[2.75]" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
