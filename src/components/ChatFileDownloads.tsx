import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Box,
  Download,
  RotateCw,
  X,
} from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Part } from '../lib/opencode';
import { downloadUrlToDownloads } from '../lib/nativeDownloads';

export interface ChatFileItem {
  name: string;
  path: string;
  size?: number;
  kind?: '3d' | 'image' | 'file';
}

const DOWNLOADABLE_EXT_RE = /\.(glb|gltf|obj|stl|fbx|ply|blend|usdz|dae|mtl|png|jpg|jpeg|webp|svg|pdf|docx?|xlsx?|pptx?|zip|tar\.gz|tgz|apk|mp3|wav|mp4)$/i;
const THREE_D_EXT_RE = /\.(glb|gltf|obj|stl|fbx|ply|blend|usdz|dae)$/i;
const PREVIEWABLE_3D_EXT_RE = /\.(glb|gltf)$/i;
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|svg)$/i;

export function inferFileKind(filename: string): '3d' | 'image' | 'file' {
  if (THREE_D_EXT_RE.test(filename)) return '3d';
  if (IMAGE_EXT_RE.test(filename)) return 'image';
  return 'file';
}

export function formatDownloadSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export function buildWorkspaceFileUrl(
  filePath: string,
  sessionDirectory?: string | null,
  download = false,
): string {
  const params = new URLSearchParams();
  if (sessionDirectory) params.set('dir', sessionDirectory);
  params.set('path', filePath.replace(/^\.\//, ''));
  if (download) params.set('download', '1');
  return `/api/workspace/file?${params.toString()}`;
}

export function parseHorusFilesBlock(raw: string): ChatFileItem[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>).files)
        ? ((parsed as Record<string, unknown>).files as unknown[])
        : parsed && typeof parsed === 'object'
          ? [parsed]
          : [];

    const items: ChatFileItem[] = [];
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const relPath = typeof obj.path === 'string' ? obj.path.trim().replace(/^\.\//, '') : '';
      if (!relPath) continue;
      const name =
        typeof obj.name === 'string' && obj.name.trim()
          ? obj.name.trim()
          : relPath.split('/').pop() || relPath;
      const size = typeof obj.size === 'number' && Number.isFinite(obj.size) ? obj.size : undefined;
      const kind =
        obj.kind === '3d' || obj.kind === 'image' || obj.kind === 'file'
          ? obj.kind
          : inferFileKind(name);
      items.push({ name, path: relPath, size, kind });
    }
    if (items.length > 0) return items;
  } catch {
    // fallback line-by-line
  }

  const lines = trimmed
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const out: ChatFileItem[] = [];
  for (const line of lines) {
    const clean = line.replace(/^[-*•]\s+/, '').replace(/^\.\//, '');
    if (!clean || !DOWNLOADABLE_EXT_RE.test(clean)) continue;
    const name = clean.split('/').pop() || clean;
    out.push({ name, path: clean, kind: inferFileKind(name) });
  }
  return out;
}

export function extractGeneratedFilesFromToolParts(parts: Part[]): ChatFileItem[] {
  const map = new Map<string, ChatFileItem>();

  for (const part of parts) {
    if (!part || part.type !== 'tool' || part.state?.status !== 'completed') continue;
    const toolName = (part.tool || '').toLowerCase();
    const output = typeof part.state.output === 'string' ? part.state.output : '';

    if (output) {
      const blockRegex = /```horus-files[^\n]*\n([\s\S]*?)```/gi;
      let match: RegExpExecArray | null;
      while ((match = blockRegex.exec(output)) !== null) {
        const parsed = parseHorusFilesBlock(match[1] || '');
        for (const item of parsed) {
          map.set(item.path, item);
        }
      }

      if (toolName.includes('blender') || toolName.includes('share_files')) {
        const linePathRe = /^-\s+([^\s(]+\.[a-zA-Z0-9]{2,6})\s*(?:\((\d+)\s*bytes\))?/gim;
        let lineMatch: RegExpExecArray | null;
        while ((lineMatch = linePathRe.exec(output)) !== null) {
          const relPath = (lineMatch[1] || '').trim().replace(/^\.\//, '');
          if (!relPath || !DOWNLOADABLE_EXT_RE.test(relPath)) continue;
          const name = relPath.split('/').pop() || relPath;
          const size = lineMatch[2] ? Number(lineMatch[2]) : undefined;
          if (!map.has(relPath)) {
            map.set(relPath, { name, path: relPath, size, kind: inferFileKind(name) });
          }
        }
      }
    }
  }

  return Array.from(map.values());
}

function getExtStyle(filename: string): {
  label: string;
  iconSrc: string;
  iconAlt: string;
} {
  const ext = (filename.split('.').pop() || 'file').toLowerCase();
  if (['glb', 'gltf'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/3d.png',
      iconAlt: `${ext.toUpperCase()} 3D Model`,
    };
  }
  if (ext === 'blend') {
    return {
      label: 'BLEND',
      iconSrc: '/assets/file-icons/blender.png',
      iconAlt: 'Blender 3D Project',
    };
  }
  if (['obj', 'fbx', 'stl', 'ply', 'usdz', 'dae'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/cad3d.png',
      iconAlt: `${ext.toUpperCase()} 3D Mesh`,
    };
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'svg', 'gif', 'avif', 'ico'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/image.png',
      iconAlt: `${ext.toUpperCase()} Image`,
    };
  }
  if (['apk', 'aab'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/apk.png',
      iconAlt: `${ext.toUpperCase()} Android Package`,
    };
  }
  if (['zip', 'gz', 'tgz', 'tar', 'rar', '7z'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/archive.png',
      iconAlt: `${ext.toUpperCase()} Archive`,
    };
  }
  if (ext === 'pdf') {
    return {
      label: 'PDF',
      iconSrc: '/assets/file-icons/pdf.png',
      iconAlt: 'PDF Document',
    };
  }
  if (['doc', 'docx', 'odt', 'rtf'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/word.png',
      iconAlt: `${ext.toUpperCase()} Document`,
    };
  }
  if (['xls', 'xlsx', 'ods', 'csv', 'tsv'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/excel.png',
      iconAlt: `${ext.toUpperCase()} Spreadsheet`,
    };
  }
  if (['ppt', 'pptx', 'odp', 'key'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/ppt.png',
      iconAlt: `${ext.toUpperCase()} Presentation`,
    };
  }
  if (['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/media.png',
      iconAlt: `${ext.toUpperCase()} Video`,
    };
  }
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/audio.png',
      iconAlt: `${ext.toUpperCase()} Audio`,
    };
  }
  if (['html', 'htm', 'css', 'scss', 'sass', 'less'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/web.png',
      iconAlt: `${ext.toUpperCase()} Web File`,
    };
  }
  if (['js', 'jsx', 'ts', 'tsx', 'mjs', 'cjs', 'vue', 'svelte', 'astro'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/code.png',
      iconAlt: `${ext.toUpperCase()} Code`,
    };
  }
  if (['py', 'pyw', 'sh', 'bash', 'zsh', 'bat', 'ps1', 'go', 'rs', 'rb', 'php', 'java', 'kt', 'c', 'cpp'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/script.png',
      iconAlt: `${ext.toUpperCase()} Script`,
    };
  }
  if (['json', 'jsonc', 'sql', 'db', 'sqlite', 'sqlite3', 'yml', 'yaml', 'toml', 'xml', 'env'].includes(ext)) {
    return {
      label: ext.toUpperCase().slice(0, 5),
      iconSrc: '/assets/file-icons/data.png',
      iconAlt: `${ext.toUpperCase()} Data`,
    };
  }
  if (['ttf', 'otf', 'woff', 'woff2', 'eot'].includes(ext)) {
    return {
      label: ext.toUpperCase(),
      iconSrc: '/assets/file-icons/font.png',
      iconAlt: `${ext.toUpperCase()} Font`,
    };
  }
  return {
    label: ext.toUpperCase().slice(0, 5),
    iconSrc: '/assets/file-icons/doc.png',
    iconAlt: `${ext.toUpperCase()} Document`,
  };
}

function ThreeModelPreviewModal({
  item,
  previewUrl,
  downloadUrl,
  onClose,
}: {
  item: ChatFileItem;
  previewUrl: string;
  downloadUrl: string;
  onClose: () => void;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [meshSummary, setMeshSummary] = useState<{ meshes: number; triangles: number } | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const rootObjectRef = useRef<THREE.Object3D | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  useEffect(() => {
    const root = rootObjectRef.current;
    if (!root) return;
    root.traverse((child: THREE.Object3D) => {
      if ((child as THREE.Mesh).isMesh) {
        const mat = (child as THREE.Mesh).material;
        const mats = Array.isArray(mat) ? mat : [mat];
        for (const m of mats) {
          if (m && 'wireframe' in m) {
            (m as THREE.MeshStandardMaterial).wireframe = wireframe;
          }
        }
      }
    });
  }, [wireframe]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 260);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d121d);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.01, 500);
    camera.position.set(2.8, 2.0, 3.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 1.8;
    controlsRef.current = controls;

    // Clean 3-point studio lighting + soft ground grid
    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 1.35);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(4, 6, 4);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 1.0);
    fillLight.position.set(-5, 3, -3);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfde68a, 0.8);
    rimLight.position.set(0, -3, -5);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(8, 16, 0x334155, 0x1e293b);
    grid.position.y = -0.001;
    scene.add(grid);

    let cancelled = false;
    let rafId = 0;

    const loader = new GLTFLoader();
    loader.load(
      previewUrl,
      (gltf: { scene: THREE.Group }) => {
        if (cancelled) return;
        const model = gltf.scene;
        rootObjectRef.current = model;

        const box = new THREE.Box3().setFromObject(model);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        const targetScale = 2.2 / maxDim;
        model.scale.multiplyScalar(targetScale);

        const scaledBox = new THREE.Box3().setFromObject(model);
        const scaledCenter = new THREE.Vector3();
        scaledBox.getCenter(scaledCenter);
        model.position.x -= scaledCenter.x;
        model.position.z -= scaledCenter.z;
        model.position.y -= scaledBox.min.y;

        let meshes = 0;
        let triangles = 0;
        model.traverse((obj: THREE.Object3D) => {
          if ((obj as THREE.Mesh).isMesh) {
            meshes += 1;
            const geom = (obj as THREE.Mesh).geometry;
            if (geom) {
              if (geom.index) {
                triangles += Math.round(geom.index.count / 3);
              } else if (geom.attributes.position) {
                triangles += Math.round(geom.attributes.position.count / 3);
              }
            }
          }
        });
        setMeshSummary({ meshes, triangles });
        scene.add(model);

        const finalBox = new THREE.Box3().setFromObject(model);
        const finalCenter = new THREE.Vector3();
        finalBox.getCenter(finalCenter);
        controls.target.copy(finalCenter);
        camera.position.set(finalCenter.x + 2.5, finalCenter.y + 1.5, finalCenter.z + 2.8);
        controls.update();
        setLoading(false);
      },
      undefined,
      (err: unknown) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Gagal memuat model 3D.');
        setLoading(false);
      },
    );

    const handleResize = () => {
      if (!mountRef.current) return;
      const w = Math.max(mountRef.current.clientWidth, 280);
      const h = Math.max(mountRef.current.clientHeight, 240);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    const animate = () => {
      if (cancelled) return;
      rafId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      renderer.dispose();
      rootObjectRef.current = null;
      controlsRef.current = null;
    };
  }, [previewUrl]);

  return createPortal(
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={onClose}
      className="fixed inset-0 z-[105] flex items-center justify-center bg-black/80 p-3 sm:p-6 backdrop-blur-sm"
    >
      <motion.div
        initial={{ scale: 0.94, opacity: 0, y: 12 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.94, opacity: 0, y: 12 }}
        transition={{ type: 'spring', stiffness: 360, damping: 26 }}
        onClick={(e) => e.stopPropagation()}
        className="flex w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-[#0D121D] text-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800/90 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-semibold text-white">{item.name}</p>
            <p className="text-[11.5px] text-zinc-400">
              {meshSummary
                ? `${meshSummary.meshes} mesh · ${meshSummary.triangles.toLocaleString()} triangles`
                : 'Geser untuk putar · Cubit/scroll untuk zoom'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup preview 3D"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white transition-colors"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <div className="relative h-[54dvh] min-h-[280px] max-h-[480px] w-full bg-[#0D121D]">
          <div ref={mountRef} className="h-full w-full touch-none" />
          {loading && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0D121D]/90 text-xs text-zinc-300">
              <div className="h-6 w-6 animate-spin rounded-full border-2 border-zinc-600 border-t-sky-400" />
              <span>Memuat model 3D...</span>
            </div>
          )}
          {loadError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-xs text-rose-300">
              <span>{loadError}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                autoRotate
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              <RotateCw className="h-3.5 w-3.5" />
              <span>Auto Rotate</span>
            </button>
            <button
              type="button"
              onClick={() => setWireframe((v) => !v)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors ${
                wireframe
                  ? 'bg-violet-500/20 text-violet-300 border border-violet-500/40'
                  : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              <span>Wireframe</span>
            </button>
          </div>

          <a
            href={downloadUrl}
            download={item.name}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-zinc-900 hover:bg-zinc-200 transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download {item.name}</span>
          </a>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  );
}

export function ChatFileDownloads({
  items,
  sessionDirectory,
}: {
  items: ChatFileItem[];
  sessionDirectory?: string | null;
}) {
  const [preview3DItem, setPreview3DItem] = useState<ChatFileItem | null>(null);
  const [zoomedImage, setZoomedImage] = useState<{ item: ChatFileItem; src: string; downloadUrl: string } | null>(null);

  const uniqueItems = useMemo(() => {
    const seen = new Set<string>();
    const result: ChatFileItem[] = [];
    for (const item of items) {
      const key = item.path.replace(/^\.\//, '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push({ ...item, path: key });
    }
    return result;
  }, [items]);

  if (uniqueItems.length === 0) return null;

  const previewImages = uniqueItems.filter((it) => IMAGE_EXT_RE.test(it.name));
  const downloadFiles = uniqueItems;

  return (
    <div className="min-w-0 max-w-full pt-1 space-y-2.5">
      {previewImages.length > 0 && (
        <div className={`grid gap-2.5 ${previewImages.length > 1 ? 'grid-cols-2' : 'grid-cols-1 max-w-xs'}`}>
          {previewImages.map((img) => {
            const inlineUrl = buildWorkspaceFileUrl(img.path, sessionDirectory, false);
            const dlUrl = buildWorkspaceFileUrl(img.path, sessionDirectory, true);
            return (
              <button
                key={`img-${img.path}`}
                type="button"
                onClick={() => setZoomedImage({ item: img, src: inlineUrl, downloadUrl: dlUrl })}
                className="group relative overflow-hidden rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-900 aspect-square text-left"
              >
                <img
                  src={inlineUrl}
                  alt={img.name}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <span className="absolute bottom-2 left-2 rounded-full bg-black/65 px-2.5 py-0.5 text-[10.5px] font-medium text-white backdrop-blur-sm">
                  Render Preview
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-2">
        {downloadFiles.map((item, idx) => {
          const { label, iconSrc, iconAlt } = getExtStyle(item.name);
          const sizeLabel = formatDownloadSize(item.size);
          const downloadUrl = buildWorkspaceFileUrl(item.path, sessionDirectory, true);
          const is3DPreviewable = PREVIEWABLE_3D_EXT_RE.test(item.name);

          return (
            <motion.div
              key={item.path}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, delay: Math.min(idx * 0.04, 0.16) }}
              className="group flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2.5 overflow-hidden rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-zinc-50/90 dark:bg-zinc-900/75 px-3.5 py-2.5"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="relative flex h-11 w-11 shrink-0 items-center justify-center transition-transform duration-200 group-hover:scale-110 group-hover:-rotate-3">
                  <img
                    src={iconSrc}
                    alt={iconAlt}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="h-11 w-11 object-contain select-none drop-shadow-sm"
                  />
                </span>
                <div className="min-w-0">
                  <p className="truncate font-display text-[13.5px] font-semibold text-zinc-950 dark:text-white">
                    {item.name}
                  </p>
                  <p className="truncate text-[11.5px] text-zinc-500 dark:text-zinc-400">
                    <span>{label}</span>
                    {sizeLabel ? <span> · {sizeLabel}</span> : null}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                {is3DPreviewable && (
                  <motion.button
                    type="button"
                    whileHover={{ y: -1 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => setPreview3DItem(item)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 px-3 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors"
                  >
                    <Box className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>3D View</span>
                  </motion.button>
                )}

                <motion.button
                  type="button"
                  whileHover={{ y: -1 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={() => void downloadUrlToDownloads(downloadUrl, item.name)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-zinc-900 dark:bg-white px-3.5 text-xs font-semibold text-white dark:text-zinc-900 hover:opacity-90 transition-opacity"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </motion.button>
              </div>
            </motion.div>
          );
        })}
      </div>

      <AnimatePresence>
        {preview3DItem && (
          <ThreeModelPreviewModal
            item={preview3DItem}
            previewUrl={buildWorkspaceFileUrl(preview3DItem.path, sessionDirectory, false)}
            downloadUrl={buildWorkspaceFileUrl(preview3DItem.path, sessionDirectory, true)}
            onClose={() => setPreview3DItem(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {zoomedImage &&
          createPortal(
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setZoomedImage(null)}
              className="fixed inset-0 z-[105] flex flex-col items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
            >
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                aria-label="Tutup preview"
                className="fixed top-[max(1rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
              >
                <X className="h-5 w-5" />
              </button>
              <div onClick={(e) => e.stopPropagation()} className="flex max-h-[86dvh] max-w-2xl flex-col items-center gap-3">
                <img
                  src={zoomedImage.src}
                  alt={zoomedImage.item.name}
                  className="max-h-[70dvh] w-auto rounded-2xl object-contain shadow-2xl"
                />
                <button
                  type="button"
                  onClick={() => void downloadUrlToDownloads(zoomedImage.downloadUrl, zoomedImage.item.name)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-4 text-xs font-semibold text-zinc-900"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download {zoomedImage.item.name}</span>
                </button>
              </div>
            </motion.div>,
            document.body,
          )}
      </AnimatePresence>
    </div>
  );
}
