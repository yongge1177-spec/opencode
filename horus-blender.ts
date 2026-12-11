import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export type BlenderExportFormat = 'glb' | 'gltf' | 'obj' | 'stl' | 'fbx' | 'ply' | 'blend';

export interface BlenderRunOptions {
  baseDir: string;
  script?: string;
  inputFile?: string;
  outputName?: string;
  exportFormats?: BlenderExportFormat[];
  renderPreview?: boolean;
  previewSamples?: number;
  previewResolution?: number;
  timeoutMs?: number;
}

export interface BlenderGeneratedFile {
  name: string;
  path: string;
  ext: string;
  size: number;
  kind: '3d' | 'image' | 'file';
}

export interface BlenderRunResult {
  ok: boolean;
  version: string;
  files: BlenderGeneratedFile[];
  stats: {
    objects: number;
    meshes: number;
    vertices: number;
    faces: number;
    dimensions?: [number, number, number];
  };
  stdout: string;
  stderr: string;
  horusFilesBlock: string;
  report: string;
}

const DEFAULT_PYTHON_BINARY = '/opt/horus-3d/bin/python';
const ALLOWED_EXPORT_FORMATS = new Set<BlenderExportFormat>([
  'glb',
  'gltf',
  'obj',
  'stl',
  'fbx',
  'ply',
  'blend',
]);

function resolvePythonBin(): string {
  if (fs.existsSync(DEFAULT_PYTHON_BINARY)) return DEFAULT_PYTHON_BINARY;
  return 'python3';
}

export function isBlenderRuntimeAvailable(): boolean {
  return fs.existsSync(DEFAULT_PYTHON_BINARY);
}

function sanitizeOutputStem(raw?: string): string {
  const cleaned = (raw || 'horus-model')
    .trim()
    .replace(/\.[a-zA-Z0-9]{1,8}$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || 'horus-model';
}

function classifyExt(ext: string): '3d' | 'image' | 'file' {
  const lower = ext.toLowerCase();
  if (['glb', 'gltf', 'obj', 'fbx', 'stl', 'ply', 'blend', 'usdz', 'dae'].includes(lower)) {
    return '3d';
  }
  if (['png', 'jpg', 'jpeg', 'webp', 'svg'].includes(lower)) {
    return 'image';
  }
  return 'file';
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 100 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export async function runBlenderJob(opts: BlenderRunOptions): Promise<BlenderRunResult> {
  const baseDir = path.resolve(opts.baseDir);
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }

  const exportsDir = path.resolve(baseDir, 'exports');
  fs.mkdirSync(exportsDir, { recursive: true });

  const stem = sanitizeOutputStem(opts.outputName);
  const requestedFormats = (opts.exportFormats && opts.exportFormats.length > 0
    ? opts.exportFormats
    : ['glb']
  )
    .map((f) => String(f).toLowerCase().trim() as BlenderExportFormat)
    .filter((f) => ALLOWED_EXPORT_FORMATS.has(f));

  if (requestedFormats.length === 0) {
    requestedFormats.push('glb');
  }

  let safeInputPath = '';
  if (opts.inputFile && opts.inputFile.trim()) {
    const cleaned = opts.inputFile.trim().replace(/^\/+/, '');
    const candidate = path.resolve(baseDir, cleaned);
    if (candidate.startsWith(`${baseDir}${path.sep}`) && fs.existsSync(candidate)) {
      safeInputPath = candidate;
    } else {
      throw new Error(`Input file not found inside workspace: ${opts.inputFile}`);
    }
  }

  const tmpDir = path.resolve(baseDir, '.horus-tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const userScriptPath = path.join(tmpDir, `user-${jobId}.py`);
  const runnerScriptPath = path.join(tmpDir, `runner-${jobId}.py`);
  const resultJsonPath = path.join(tmpDir, `result-${jobId}.json`);

  fs.writeFileSync(userScriptPath, opts.script || '', 'utf8');

  const runnerSource = `import bpy, bmesh, math, mathutils, os, json, runpy, traceback

CONFIG = ${JSON.stringify({
    baseDir,
    exportsDir,
    stem,
    requestedFormats,
    inputPath: safeInputPath,
    userScriptPath,
    resultJsonPath,
    renderPreview: Boolean(opts.renderPreview),
    previewSamples: Math.min(Math.max(Number(opts.previewSamples) || 12, 4), 48),
    previewResolution: Math.min(Math.max(Number(opts.previewResolution) || 512, 256), 1024),
  })}

def reset_or_load():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    inp = CONFIG["inputPath"]
    if inp and os.path.exists(inp):
        ext = os.path.splitext(inp)[1].lower()
        if ext == ".blend":
            bpy.ops.wm.open_mainfile(filepath=inp)
        elif ext in (".glb", ".gltf"):
            bpy.ops.import_scene.gltf(filepath=inp)
        elif ext == ".obj":
            bpy.ops.wm.obj_import(filepath=inp)
        elif ext == ".stl":
            bpy.ops.wm.stl_import(filepath=inp)
        elif ext == ".fbx":
            bpy.ops.import_scene.fbx(filepath=inp)
        elif ext == ".ply":
            bpy.ops.wm.ply_import(filepath=inp)

reset_or_load()

os.environ["HORUS_WORKSPACE_DIR"] = CONFIG["baseDir"]
os.environ["HORUS_EXPORTS_DIR"] = CONFIG["exportsDir"]
os.environ["HORUS_OUTPUT_STEM"] = CONFIG["stem"]

user_code = ""
with open(CONFIG["userScriptPath"], "r", encoding="utf-8") as f:
    user_code = f.read()

if user_code.strip():
    ns = {
        "__name__": "__main__",
        "bpy": bpy,
        "bmesh": bmesh,
        "math": math,
        "mathutils": mathutils,
        "os": os,
        "HORUS_WORKSPACE_DIR": CONFIG["baseDir"],
        "HORUS_EXPORTS_DIR": CONFIG["exportsDir"],
        "HORUS_OUTPUT_STEM": CONFIG["stem"],
    }
    exec(compile(user_code, CONFIG["userScriptPath"], "exec"), ns)

def compute_scene_bounds():
    min_co = mathutils.Vector((1e9, 1e9, 1e9))
    max_co = mathutils.Vector((-1e9, -1e9, -1e9))
    mesh_count = 0
    vert_count = 0
    face_count = 0
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH":
            mesh_count += 1
            vert_count += len(obj.data.vertices)
            face_count += len(obj.data.polygons)
            for corner in obj.bound_box:
                world_pt = obj.matrix_world @ mathutils.Vector(corner)
                min_co.x = min(min_co.x, world_pt.x)
                min_co.y = min(min_co.y, world_pt.y)
                min_co.z = min(min_co.z, world_pt.z)
                max_co.x = max(max_co.x, world_pt.x)
                max_co.y = max(max_co.y, world_pt.y)
                max_co.z = max(max_co.z, world_pt.z)
    if mesh_count == 0:
        return None, (0, 0, 0)
    center = (min_co + max_co) * 0.5
    dims = max_co - min_co
    return (center, dims), (mesh_count, vert_count, face_count)

bounds_info, counts = compute_scene_bounds()
generated = []

def record_file(abs_path):
    if os.path.exists(abs_path) and os.path.isfile(abs_path) and os.path.getsize(abs_path) > 0:
        rel = os.path.relpath(abs_path, CONFIG["baseDir"]).replace("\\\\", "/")
        ext = os.path.splitext(abs_path)[1].lstrip(".").lower()
        generated.append({
            "name": os.path.basename(abs_path),
            "path": rel,
            "ext": ext,
            "size": os.path.getsize(abs_path),
        })

# Check if user script already wrote any matching export files inside exportsDir
for fmt in CONFIG["requestedFormats"]:
    out_file = os.path.join(CONFIG["exportsDir"], f"{CONFIG['stem']}.{fmt}")
    if not (os.path.exists(out_file) and os.path.getsize(out_file) > 0):
        if fmt in ("glb", "gltf"):
            bpy.ops.export_scene.gltf(
                filepath=out_file,
                export_format="GLB" if fmt == "glb" else "GLTF_SEPARATE",
                export_apply=True,
                export_texcoords=True,
                export_normals=True,
                export_materials="EXPORT",
            )
        elif fmt == "obj":
            bpy.ops.wm.obj_export(filepath=out_file, export_materials=True)
        elif fmt == "stl":
            bpy.ops.wm.stl_export(filepath=out_file)
        elif fmt == "fbx":
            bpy.ops.export_scene.fbx(filepath=out_file, use_selection=False, bake_anim=True)
        elif fmt == "ply":
            bpy.ops.wm.ply_export(filepath=out_file)
        elif fmt == "blend":
            bpy.ops.wm.save_as_mainfile(filepath=out_file)
    record_file(out_file)
    if fmt == "obj":
        mtl_file = os.path.join(CONFIG["exportsDir"], f"{CONFIG['stem']}.mtl")
        if os.path.exists(mtl_file):
            record_file(mtl_file)

# Render Cycles CPU preview if requested
if CONFIG["renderPreview"] and bounds_info is not None:
    center, dims = bounds_info
    radius = max(dims.length * 0.5, 0.5)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = CONFIG["previewSamples"]
    scene.cycles.use_denoising = False
    res = CONFIG["previewResolution"]
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    if scene.world is None:
        scene.world = bpy.data.worlds.new("HorusWorld")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.94, 0.95, 0.97, 1.0)
        bg.inputs[1].default_value = 0.7

    if scene.camera is None:
        cam_dist = radius * 2.65
        cam_loc = center + mathutils.Vector((cam_dist * 0.72, -cam_dist * 0.78, cam_dist * 0.52))
        bpy.ops.object.camera_add(location=cam_loc)
        cam = bpy.context.active_object
        direction = center - cam_loc
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam

    has_light = any(o.type == "LIGHT" for o in scene.objects)
    if not has_light:
        bpy.ops.object.light_add(type="AREA", location=center + mathutils.Vector((radius * 2.2, -radius * 1.8, radius * 2.5)))
        key = bpy.context.active_object
        key.data.energy = max(180.0, radius * radius * 160.0)
        key.data.size = radius * 1.4
        key.rotation_euler = (center - key.location).to_track_quat("-Z", "Y").to_euler()

        bpy.ops.object.light_add(type="AREA", location=center + mathutils.Vector((-radius * 2.0, radius * 1.5, radius * 1.6)))
        rim = bpy.context.active_object
        rim.data.energy = max(90.0, radius * radius * 80.0)
        rim.data.size = radius * 1.5
        rim.rotation_euler = (center - rim.location).to_track_quat("-Z", "Y").to_euler()

    preview_path = os.path.join(CONFIG["exportsDir"], f"{CONFIG['stem']}-preview.png")
    scene.render.filepath = preview_path
    bpy.ops.render.render(write_still=True)
    record_file(preview_path)

payload = {
    "version": bpy.app.version_string,
    "files": generated,
    "stats": {
        "objects": len(bpy.context.scene.objects),
        "meshes": counts[0],
        "vertices": counts[1],
        "faces": counts[2],
        "dimensions": [round(float(bounds_info[1].x), 3), round(float(bounds_info[1].y), 3), round(float(bounds_info[1].z), 3)] if bounds_info else None,
    },
}
with open(CONFIG["resultJsonPath"], "w", encoding="utf-8") as f:
    json.dump(payload, f)
`;

  fs.writeFileSync(runnerScriptPath, runnerSource, 'utf8');

  const pythonBin = resolvePythonBin();
  const timeoutMs = Math.min(Math.max(Number(opts.timeoutMs) || 90000, 10000), 180000);

  return new Promise<BlenderRunResult>((resolve, reject) => {
    const child = spawn(pythonBin, [runnerScriptPath], {
      cwd: baseDir,
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });

    let stdout = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        child.kill('SIGKILL');
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < 16000) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < 16000) stderr += chunk.toString('utf8');
    });

    const cleanup = () => {
      clearTimeout(timer);
      for (const p of [userScriptPath, runnerScriptPath, resultJsonPath]) {
        try {
          if (fs.existsSync(p)) fs.unlinkSync(p);
        } catch {
          // ignore
        }
      }
    };

    child.on('error', (err) => {
      finished = true;
      cleanup();
      reject(err);
    });

    child.on('close', (code) => {
      finished = true;
      let parsed: {
        version?: string;
        files?: Array<{ name: string; path: string; ext: string; size: number }>;
        stats?: BlenderRunResult['stats'];
      } | null = null;

      try {
        if (fs.existsSync(resultJsonPath)) {
          parsed = JSON.parse(fs.readFileSync(resultJsonPath, 'utf8'));
        }
      } catch {
        parsed = null;
      }

      cleanup();

      if (code !== 0 || !parsed) {
        const msg = (stderr || stdout || `Blender exited with code ${code}`).trim();
        reject(new Error(msg.slice(-3000)));
        return;
      }

      const files: BlenderGeneratedFile[] = (parsed.files || []).map((f) => ({
        name: f.name,
        path: f.path,
        ext: f.ext,
        size: f.size,
        kind: classifyExt(f.ext),
      }));

      const stats = parsed.stats || { objects: 0, meshes: 0, vertices: 0, faces: 0 };
      const horusFilesPayload = files.map((f) => ({
        name: f.name,
        path: f.path,
        size: f.size,
        kind: f.kind,
      }));
      const horusFilesBlock =
        horusFilesPayload.length > 0
          ? `\`\`\`horus-files\n${JSON.stringify(horusFilesPayload, null, 2)}\n\`\`\``
          : '';

      const lines = [
        `Blender ${parsed.version || '5.0'} execution succeeded.`,
        `Scene stats: ${stats.meshes} mesh(es), ${stats.vertices} vertices, ${stats.faces} faces${
          stats.dimensions
            ? `, dimensions ${stats.dimensions[0]}m x ${stats.dimensions[1]}m x ${stats.dimensions[2]}m`
            : ''
        }.`,
        '',
        'Generated files:',
        ...files.map((f) => `- ${f.path} (${formatBytes(f.size)})`),
      ];

      if (horusFilesBlock) {
        lines.push(
          '',
          'IMPORTANT: Include the following block at the end of your chat response so the user gets direct Download + 3D Preview cards:',
          horusFilesBlock,
        );
      }

      resolve({
        ok: true,
        version: parsed.version || '5.0.1',
        files,
        stats,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        horusFilesBlock,
        report: lines.join('\n'),
      });
    });
  });
}
