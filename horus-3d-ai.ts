import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  isBlenderRuntimeAvailable,
  renderBlenderOrbitPreview,
  type BlenderGeneratedFile,
  type BlenderRunResult,
} from './horus-blender.ts';

export type Lab3DEngine = 'hunyuan3d' | 'trellis' | 'blender';

export interface AI3DRunOptions {
  baseDir: string;
  engine: 'hunyuan3d' | 'trellis';
  prompt: string;
  inputImagePath?: string;
  outputName?: string;
  darkStudio?: boolean;
  timeoutMs?: number;
}

interface GradioSpaceConfig {
  host: string;
  apiPrefix: '' | '/gradio_api';
}

const HUNYUAN_PRIMARY: GradioSpaceConfig = {
  host: 'https://tencent-hunyuan3d-2.hf.space',
  apiPrefix: '',
};

const HUNYUAN_21: GradioSpaceConfig = {
  host: 'https://tencent-hunyuan3d-2-1.hf.space',
  apiPrefix: '',
};

const TRELLIS_2_SPACE: GradioSpaceConfig = {
  host: 'https://microsoft-trellis-2.hf.space',
  apiPrefix: '/gradio_api',
};

const TRELLIS_COMM_SPACE: GradioSpaceConfig = {
  host: 'https://trellis-community-trellis.hf.space',
  apiPrefix: '/gradio_api',
};

const FLUX_CONCEPT_SPACE: GradioSpaceConfig = {
  host: 'https://gokaygokay-flux-trellis.hf.space',
  apiPrefix: '',
};

function sanitizeStem(raw?: string): string {
  const cleaned = (raw || 'horus-ai-3d')
    .trim()
    .replace(/\.[a-zA-Z0-9]{1,8}$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'horus-ai-3d';
}

function hfHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = (process.env.HF_TOKEN || process.env.HUGGINGFACE_TOKEN || '').trim();
  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra || {}),
  };
}

function parseSseResult(sseText: string): { event: string; data: unknown } {
  const lines = sseText.split(/\r?\n/);
  let lastEvent = '';
  let lastDataRaw = '';
  for (const line of lines) {
    if (line.startsWith('event:')) {
      lastEvent = line.slice(6).trim();
    } else if (line.startsWith('data:')) {
      lastDataRaw = line.slice(5).trim();
    }
  }
  let parsed: unknown = null;
  if (lastDataRaw) {
    try {
      parsed = JSON.parse(lastDataRaw);
    } catch {
      parsed = lastDataRaw;
    }
  }
  return { event: lastEvent, data: parsed };
}

async function callGradioEndpoint(
  space: GradioSpaceConfig,
  endpoint: string,
  data: unknown[],
  timeoutMs = 150000,
): Promise<unknown[]> {
  const ep = endpoint.replace(/^\/+/, '');
  const callUrl = `${space.host}${space.apiPrefix}/call/${ep}`;

  const postRes = await fetch(callUrl, {
    method: 'POST',
    headers: hfHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ data }),
    signal: AbortSignal.timeout(30000),
  });

  if (!postRes.ok) {
    const errText = await postRes.text().catch(() => '');
    throw new Error(`Gradio ${ep} failed (${postRes.status}): ${errText.slice(0, 260)}`);
  }

  const postJson = (await postRes.json()) as { event_id?: string };
  if (!postJson.event_id) {
    throw new Error(`Gradio ${ep} did not return event_id.`);
  }

  const sseRes = await fetch(`${callUrl}/${postJson.event_id}`, {
    headers: hfHeaders(),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!sseRes.ok) {
    const errText = await sseRes.text().catch(() => '');
    throw new Error(`Gradio stream ${ep} failed (${sseRes.status}): ${errText.slice(0, 260)}`);
  }

  const sseBody = await sseRes.text();
  const parsed = parseSseResult(sseBody);
  if (parsed.event === 'error') {
    const errObj = parsed.data as { error?: string; title?: string } | string | null;
    const msg =
      typeof errObj === 'string'
        ? errObj
        : errObj?.error || errObj?.title || 'Cloud 3D inference returned an error.';
    throw new Error(msg);
  }

  return Array.isArray(parsed.data) ? parsed.data : [];
}

async function uploadFileToGradio(
  space: GradioSpaceConfig,
  localFilePath: string,
): Promise<{ path: string; orig_name: string; meta: { _type: 'gradio.FileData' } }> {
  const buf = fs.readFileSync(localFilePath);
  const fileName = path.basename(localFilePath);
  const ext = path.extname(fileName).toLowerCase();
  const mime =
    ext === '.png'
      ? 'image/png'
      : ext === '.webp'
        ? 'image/webp'
        : 'image/jpeg';

  const form = new FormData();
  form.append('files', new Blob([buf], { type: mime }), fileName);

  const res = await fetch(`${space.host}${space.apiPrefix}/upload`, {
    method: 'POST',
    headers: hfHeaders(),
    body: form,
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gradio upload failed (${res.status}): ${errText.slice(0, 220)}`);
  }

  const uploaded = (await res.json()) as string[];
  const remotePath = uploaded?.[0];
  if (!remotePath) {
    throw new Error('Gradio upload returned empty path.');
  }

  return {
    path: remotePath,
    orig_name: fileName,
    meta: { _type: 'gradio.FileData' },
  };
}

function extractGradioFileUrl(space: GradioSpaceConfig, item: unknown): string | null {
  if (!item || typeof item !== 'object') return null;
  const obj = item as { url?: string; path?: string };
  if (typeof obj.url === 'string' && /^https?:\/\//i.test(obj.url)) {
    return obj.url;
  }
  if (typeof obj.path === 'string' && obj.path.trim()) {
    if (/^https?:\/\//i.test(obj.path)) return obj.path;
    const prefix = space.apiPrefix || '';
    return `${space.host}${prefix}/file=${obj.path}`;
  }
  return null;
}

async function downloadToFile(url: string, outPath: string): Promise<number> {
  const res = await fetch(url, {
    headers: hfHeaders(),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    throw new Error(`Failed to download 3D output (${res.status}) from ${url}`);
  }
  const ab = await res.arrayBuffer();
  const buf = Buffer.from(ab);
  if (buf.length < 100) {
    throw new Error('Downloaded 3D file was empty or invalid.');
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, buf);
  return buf.length;
}

async function generateConceptStudioImage(
  prompt: string,
  outImagePath: string,
): Promise<string> {
  const cleanPrompt =
    `${prompt.trim()}, single isolated 3D object centered on pure solid white background, studio product lighting, crisp silhouette, high detail PBR materials, 3/4 view, no text, no watermark`;

  // 1) Try Gemini Image generation if GEMINI_API_KEY is available
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (geminiKey) {
    try {
      const ai = new GoogleGenAI({ apiKey: geminiKey });
      const resp = await ai.models.generateContent({
        model: 'gemini-2.5-flash-image',
        contents: cleanPrompt,
      });
      const parts = resp.candidates?.[0]?.content?.parts || [];
      for (const p of parts) {
        if (p.inlineData?.data) {
          fs.mkdirSync(path.dirname(outImagePath), { recursive: true });
          fs.writeFileSync(outImagePath, Buffer.from(p.inlineData.data, 'base64'));
          return outImagePath;
        }
      }
    } catch {
      // fall through to HuggingFace Flux space
    }
  }

  // 2) Free HuggingFace FLUX concept generator (gokaygokay/Flux-TRELLIS)
  try {
    const outputs = await callGradioEndpoint(
      FLUX_CONCEPT_SPACE,
      'generate_flux_image',
      [cleanPrompt, 42, true, 768, 768, 3.5],
      90000,
    );
    const imgUrl = extractGradioFileUrl(FLUX_CONCEPT_SPACE, outputs[0]);
    if (imgUrl) {
      await downloadToFile(imgUrl, outImagePath);
      return outImagePath;
    }
  } catch {
    // fall through
  }

  throw new Error('Gagal membuat gambar konsep 3D dari prompt teks. Coba lampirkan gambar referensi atau aktifkan GEMINI_API_KEY.');
}

async function runHunyuan3D(
  prompt: string,
  imagePath: string | null,
  glbOutPath: string,
  conceptFallbackPath: string,
  timeoutMs: number,
): Promise<{ engineLabel: string; usedImage: boolean }> {
  // If user attached a reference image, prefer Hunyuan3D-2.1 (highest detail) -> fallback Hunyuan3D-2
  if (imagePath && fs.existsSync(imagePath)) {
    for (const [label, space] of [
      ['Hunyuan3D 2.1', HUNYUAN_21],
      ['Hunyuan3D 2.0', HUNYUAN_PRIMARY],
    ] as const) {
      try {
        const uploaded = await uploadFileToGradio(space, imagePath);
        const args =
          space === HUNYUAN_21
            ? [uploaded, null, null, null, null, 28, 5, 1234, 256, true, 8000, true]
            : [null, uploaded, null, null, null, null, 28, 5, 1234, 256, true, 8000, true];
        const outputs = await callGradioEndpoint(space, 'generation_all', args, timeoutMs);
        const glbUrl =
          extractGradioFileUrl(space, outputs[1]) || extractGradioFileUrl(space, outputs[0]);
        if (glbUrl) {
          await downloadToFile(glbUrl, glbOutPath);
          return { engineLabel: label, usedImage: true };
        }
      } catch {
        // try next fallback
      }
    }
  }

  // Text-only prompt: try native caption on Hunyuan3D-2 first, then concept image -> Hunyuan3D
  try {
    const outputs = await callGradioEndpoint(
      HUNYUAN_PRIMARY,
      'generation_all',
      [prompt, null, null, null, null, null, 28, 5, 1234, 256, true, 8000, true],
      timeoutMs,
    );
    const glbUrl =
      extractGradioFileUrl(HUNYUAN_PRIMARY, outputs[1]) ||
      extractGradioFileUrl(HUNYUAN_PRIMARY, outputs[0]);
    if (glbUrl) {
      await downloadToFile(glbUrl, glbOutPath);
      return { engineLabel: 'Hunyuan3D 2.0', usedImage: false };
    }
  } catch {
    // Fallback: synthesize studio concept image first then run Image-to-3D on Hunyuan3D-2.1
    const generatedImg = await generateConceptStudioImage(prompt, conceptFallbackPath);
    const uploaded = await uploadFileToGradio(HUNYUAN_21, generatedImg);
    const outputs = await callGradioEndpoint(
      HUNYUAN_21,
      'generation_all',
      [uploaded, null, null, null, null, 28, 5, 1234, 256, true, 8000, true],
      timeoutMs,
    );
    const glbUrl =
      extractGradioFileUrl(HUNYUAN_21, outputs[1]) ||
      extractGradioFileUrl(HUNYUAN_21, outputs[0]);
    if (glbUrl) {
      await downloadToFile(glbUrl, glbOutPath);
      return { engineLabel: 'Hunyuan3D 2.1', usedImage: true };
    }
  }

  throw new Error('Hunyuan3D sedang sibuk atau antrean GPU penuh. Coba lagi sebentar atau pilih engine lain.');
}

async function runTrellis3D(
  prompt: string,
  imagePath: string | null,
  glbOutPath: string,
  conceptOutPath: string,
  timeoutMs: number,
): Promise<{ engineLabel: string }> {
  let sourceImage = imagePath && fs.existsSync(imagePath) ? imagePath : '';
  if (!sourceImage) {
    sourceImage = await generateConceptStudioImage(prompt, conceptOutPath);
  }

  // 1) Primary: official microsoft/TRELLIS.2
  try {
    await callGradioEndpoint(TRELLIS_2_SPACE, 'start_session', [], 20000).catch(() => null);
    const uploaded = await uploadFileToGradio(TRELLIS_2_SPACE, sourceImage);
    const pre = await callGradioEndpoint(TRELLIS_2_SPACE, 'preprocess_image', [uploaded], 45000);
    const preImg = pre[0] || uploaded;

    const outputs = await callGradioEndpoint(
      TRELLIS_2_SPACE,
      'generate_glb',
      [
        preImg,
        0,
        '1024',
        7.5,
        0.7,
        12,
        5,
        7.5,
        0.5,
        12,
        3,
        1,
        0,
        12,
        3,
        200000,
        2048,
      ],
      timeoutMs,
    );
    const glbUrl = extractGradioFileUrl(TRELLIS_2_SPACE, outputs[0]);
    if (glbUrl) {
      await downloadToFile(glbUrl, glbOutPath);
      return { engineLabel: 'Microsoft TRELLIS.2' };
    }
  } catch {
    // Fall back to trellis-community/TRELLIS
  }

  // 2) Fallback: trellis-community/TRELLIS
  await callGradioEndpoint(TRELLIS_COMM_SPACE, 'start_session', [], 20000).catch(() => null);
  const uploaded = await uploadFileToGradio(TRELLIS_COMM_SPACE, sourceImage);
  const pre = await callGradioEndpoint(TRELLIS_COMM_SPACE, 'preprocess_image', [uploaded], 45000);
  const preImg = pre[0] || uploaded;
  const outputs = await callGradioEndpoint(
    TRELLIS_COMM_SPACE,
    'generate_and_extract_glb',
    [preImg, [], 0, 7.5, 12, 3, 12, 'stochastic', 0.95, 1024],
    timeoutMs,
  );
  const glbUrl =
    extractGradioFileUrl(TRELLIS_COMM_SPACE, outputs[2]) ||
    extractGradioFileUrl(TRELLIS_COMM_SPACE, outputs[1]);
  if (glbUrl) {
    await downloadToFile(glbUrl, glbOutPath);
    return { engineLabel: 'Microsoft TRELLIS' };
  }

  throw new Error('Microsoft TRELLIS sedang penuh atau kehabisan kuota GPU sementara. Coba lagi sebentar atau pilih Hunyuan3D / Blender.');
}

export async function runAI3DJob(opts: AI3DRunOptions): Promise<BlenderRunResult> {
  const baseDir = path.resolve(opts.baseDir);
  const exportsDir = path.resolve(baseDir, 'exports');
  fs.mkdirSync(exportsDir, { recursive: true });

  const stem = sanitizeStem(opts.outputName);
  const glbPath = path.join(exportsDir, `${stem}.glb`);
  const conceptPath = path.join(exportsDir, `${stem}-concept.png`);
  const timeoutMs = Math.min(Math.max(Number(opts.timeoutMs) || 160000, 30000), 220000);

  let safeInputImage: string | null = null;
  if (opts.inputImagePath && opts.inputImagePath.trim()) {
    const cleaned = opts.inputImagePath.trim().replace(/^\/+/, '');
    const candidate = path.resolve(baseDir, cleaned);
    if (candidate.startsWith(`${baseDir}${path.sep}`) && fs.existsSync(candidate)) {
      safeInputImage = candidate;
    }
  }

  let engineLabel = opts.engine === 'trellis' ? 'Microsoft TRELLIS.2' : 'Hunyuan3D 2.0';
  if (opts.engine === 'trellis') {
    const r = await runTrellis3D(opts.prompt, safeInputImage, glbPath, conceptPath, timeoutMs);
    engineLabel = r.engineLabel;
  } else {
    const r = await runHunyuan3D(opts.prompt, safeInputImage, glbPath, conceptPath, timeoutMs);
    engineLabel = r.engineLabel;
  }

  const relGlb = path.relative(baseDir, glbPath).replace(/\\/g, '/');
  const glbSize = fs.existsSync(glbPath) ? fs.statSync(glbPath).size : 0;

  const files: BlenderGeneratedFile[] = [
    {
      name: path.basename(glbPath),
      path: relGlb,
      ext: 'glb',
      size: glbSize,
      kind: '3d',
    },
  ];

  let stats: BlenderRunResult['stats'] = { objects: 1, meshes: 1, vertices: 0, faces: 0 };

  // Render transparent Cycles studio preview using local Blender if installed
  if (isBlenderRuntimeAvailable() && glbSize > 0) {
    try {
      const orbitRes = await renderBlenderOrbitPreview({
        baseDir,
        inputFile: relGlb,
        azimuthDeg: 42,
        elevationDeg: 24,
        zoom: 1.0,
        samples: 10,
        resolution: 640,
        darkStudio: opts.darkStudio !== false,
      });
      stats = orbitRes.stats || stats;
      const previewImg = orbitRes.files.find((f) => f.kind === 'image');
      if (previewImg) {
        files.push(previewImg);
      }
    } catch {
      // Keep generated GLB even if Cycles preview fails
    }
  }

  const horusFilesPayload = files.map((f) => ({
    name: f.name,
    path: f.path,
    size: f.size,
    kind: f.kind,
  }));

  const horusFilesBlock = `\`\`\`horus-files\n${JSON.stringify(horusFilesPayload, null, 2)}\n\`\`\``;
  const lines = [
    `${engineLabel} 3D generation succeeded.`,
    `Scene stats: ${stats.meshes} mesh(es), ${stats.vertices} vertices, ${stats.faces} faces${
      stats.dimensions
        ? `, dimensions ${stats.dimensions[0]}m x ${stats.dimensions[1]}m x ${stats.dimensions[2]}m`
        : ''
    }.`,
    '',
    'Generated files:',
    ...files.map((f) => `- ${f.path} (${Math.round(f.size / 1024)} KB)`),
    '',
    'IMPORTANT: Include the following block at the end of your chat response so the user gets direct Download + 3D Preview cards:',
    horusFilesBlock,
  ];

  return {
    ok: true,
    version: engineLabel,
    files,
    stats,
    stdout: '',
    stderr: '',
    horusFilesBlock,
    report: lines.join('\n'),
  };
}
