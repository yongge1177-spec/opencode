import * as THREE from 'three';

export type Horus3DGeometryType =
  | 'box'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'torus'
  | 'capsule'
  | 'octahedron'
  | 'dodecahedron'
  | 'torusKnot'
  | 'ring';

export interface Horus3DPartSpec {
  id?: string;
  name?: string;
  type: Horus3DGeometryType;
  pos?: [number, number, number];
  rot?: [number, number, number];
  scale?: [number, number, number];
  args?: number[];
  color?: string;
  metalness?: number;
  roughness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  opacity?: number;
  animate?: 'spin' | 'bob' | 'pulse' | 'none';
}

export interface Horus3DSceneSpec {
  title?: string;
  parts: Horus3DPartSpec[];
  streaming?: boolean;
}

export const LAB_3D_SYSTEM_PROMPT = `You are a Senior 3D Technical Artist inside the Horus 3D Studio Lab.
Your goal is to design and build 3D models in REAL TIME so the user can watch the 3D object assemble piece by piece directly inside the 3D viewport.

RULES:
1. Whenever the user asks to create, modify, or generate a 3D model, prop, character, vehicle, weapon, architecture, or creature (or attaches a reference image to turn into 3D), ALWAYS output a structured \`\`\`horus-3d JSON code block containing 10 to 28 clean, well-proportioned procedural 3D parts.
2. Put the \`\`\`horus-3d JSON block right after 1-2 short sentences describing what you are building, so the 3D viewport renders every part live while streaming!
3. Supported geometry types in \`parts\`:
   - "box": args [width, height, depth]
   - "sphere": args [radius, widthSeg, heightSeg]
   - "cylinder": args [radiusTop, radiusBottom, height, radialSeg]
   - "cone": args [radius, height, radialSeg]
   - "torus": args [radius, tube, radialSeg, tubularSeg]
   - "capsule": args [radius, length, capSeg, radialSeg]
   - "octahedron": args [radius, detail]
   - "dodecahedron": args [radius, detail]
   - "torusKnot": args [radius, tube, tubularSeg, radialSeg]
   - "ring": args [innerRadius, outerRadius, thetaSeg]
4. Coordinate system: Y is UP, floor is at y = 0. Build the model cleanly above y = 0 (typically total height ~2.0 to 3.5 units, centered around x = 0, z = 0). Rotations \`rot\` are in radians [rx, ry, rz].
5. Use realistic PBR colors (hex like "#38bdf8"), \`metalness\` (0..1), \`roughness\` (0..1), optional \`emissive\` + \`emissiveIntensity\`, \`opacity\` (< 1 for glass/energy), and optional \`animate\`: "spin" | "bob" | "pulse".
6. If the user attaches an image or file, first inspect its silhouette, colors, proportions, and materials accurately (or call \`analyze_file\` if needed) and faithfully recreate it in 3D inside \`\`\`horus-3d.
7. Example format:
\`\`\`horus-3d
{
  "title": "Crystal Energy Core",
  "parts": [
    { "name": "base", "type": "cylinder", "args": [0.9, 1.1, 0.25, 24], "pos": [0, 0.125, 0], "color": "#1e293b", "metalness": 0.85, "roughness": 0.25 },
    { "name": "core", "type": "octahedron", "args": [0.55, 0], "pos": [0, 1.25, 0], "color": "#38bdf8", "metalness": 0.2, "roughness": 0.1, "emissive": "#0284c7", "emissiveIntensity": 0.9, "animate": "bob" }
  ]
}
\`\`\``;

const VALID_TYPES = new Set<Horus3DGeometryType>([
  'box',
  'sphere',
  'cylinder',
  'cone',
  'torus',
  'capsule',
  'octahedron',
  'dodecahedron',
  'torusKnot',
  'ring',
]);

function normalizePart(raw: unknown): Horus3DPartSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawType = typeof obj.type === 'string' ? obj.type.trim() : '';
  if (!VALID_TYPES.has(rawType as Horus3DGeometryType)) return null;

  const toVec3 = (val: unknown, fallback: [number, number, number]): [number, number, number] => {
    if (Array.isArray(val) && val.length >= 3) {
      const a = Number(val[0]);
      const b = Number(val[1]);
      const c = Number(val[2]);
      if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)) {
        return [a, b, c];
      }
    }
    return fallback;
  };

  const args = Array.isArray(obj.args)
    ? obj.args.map((n) => Number(n)).filter((n) => Number.isFinite(n))
    : undefined;

  return {
    id: typeof obj.id === 'string' ? obj.id : undefined,
    name: typeof obj.name === 'string' ? obj.name : undefined,
    type: rawType as Horus3DGeometryType,
    pos: toVec3(obj.pos, [0, 0, 0]),
    rot: toVec3(obj.rot, [0, 0, 0]),
    scale: toVec3(obj.scale, [1, 1, 1]),
    args,
    color: typeof obj.color === 'string' ? obj.color : '#94a3b8',
    metalness: typeof obj.metalness === 'number' && Number.isFinite(obj.metalness) ? obj.metalness : 0.45,
    roughness: typeof obj.roughness === 'number' && Number.isFinite(obj.roughness) ? obj.roughness : 0.35,
    emissive: typeof obj.emissive === 'string' ? obj.emissive : undefined,
    emissiveIntensity:
      typeof obj.emissiveIntensity === 'number' && Number.isFinite(obj.emissiveIntensity)
        ? obj.emissiveIntensity
        : 0,
    opacity:
      typeof obj.opacity === 'number' && Number.isFinite(obj.opacity)
        ? Math.min(1, Math.max(0.05, obj.opacity))
        : 1,
    animate:
      obj.animate === 'spin' || obj.animate === 'bob' || obj.animate === 'pulse'
        ? obj.animate
        : 'none',
  };
}

function extractBalancedObjectsFromArraySlice(slice: string): Horus3DPartSpec[] {
  const parts: Horus3DPartSpec[] = [];
  let inString = false;
  let escape = false;
  let depth = 0;
  let start = -1;

  for (let i = 0; i < slice.length; i += 1) {
    const ch = slice[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          const chunk = slice.slice(start, i + 1);
          try {
            const parsed = JSON.parse(chunk) as unknown;
            const norm = normalizePart(parsed);
            if (norm) parts.push(norm);
          } catch {
            // ignore incomplete/malformed part chunk
          }
          start = -1;
        }
      }
    }
  }

  return parts;
}

export function extractStreamingHorus3D(text: string): Horus3DSceneSpec | null {
  if (!text) return null;

  // Find the LAST horus-3d fenced block (either closed or still streaming)
  const openTagRe = /```horus-3d[^\n]*\n/gi;
  let lastMatchIndex = -1;
  let lastContentStart = -1;
  let m: RegExpExecArray | null;
  while ((m = openTagRe.exec(text)) !== null) {
    lastMatchIndex = m.index;
    lastContentStart = m.index + m[0].length;
  }

  if (lastMatchIndex === -1 || lastContentStart === -1) return null;

  const tail = text.slice(lastContentStart);
  const closeIdx = tail.indexOf('```');
  const isStreaming = closeIdx === -1;
  const body = (closeIdx === -1 ? tail : tail.slice(0, closeIdx)).trim();
  if (!body) return null;

  // Try complete JSON first
  try {
    const parsed = JSON.parse(body) as { title?: unknown; parts?: unknown[] };
    if (parsed && Array.isArray(parsed.parts)) {
      const parts = parsed.parts.map(normalizePart).filter((p): p is Horus3DPartSpec => Boolean(p));
      if (parts.length > 0) {
        return {
          title: typeof parsed.title === 'string' ? parsed.title : undefined,
          parts,
          streaming: isStreaming,
        };
      }
    }
  } catch {
    // Fallback to incremental object extraction while streaming
  }

  const titleMatch = /"title"\s*:\s*"([^"]+)"/.exec(body);
  const partsIdx = body.indexOf('"parts"');
  const arrayStart = partsIdx !== -1 ? body.indexOf('[', partsIdx) : body.indexOf('[');
  if (arrayStart === -1) return null;

  const arraySlice = body.slice(arrayStart + 1);
  const parts = extractBalancedObjectsFromArraySlice(arraySlice);
  if (parts.length === 0) return null;

  return {
    title: titleMatch?.[1],
    parts,
    streaming: true,
  };
}

function createGeometry(part: Horus3DPartSpec): THREE.BufferGeometry {
  const a = part.args || [];
  switch (part.type) {
    case 'box':
      return new THREE.BoxGeometry(a[0] || 1, a[1] || 1, a[2] || 1);
    case 'sphere':
      return new THREE.SphereGeometry(a[0] || 0.5, a[1] || 24, a[2] || 18);
    case 'cylinder':
      return new THREE.CylinderGeometry(
        a[0] ?? 0.4,
        a[1] ?? a[0] ?? 0.4,
        a[2] || 1,
        a[3] || 24,
      );
    case 'cone':
      return new THREE.ConeGeometry(a[0] || 0.5, a[1] || 1, a[2] || 24);
    case 'torus':
      return new THREE.TorusGeometry(a[0] || 0.6, a[1] || 0.16, a[2] || 16, a[3] || 36);
    case 'capsule':
      return new THREE.CapsuleGeometry(a[0] || 0.35, a[1] || 0.8, a[2] || 8, a[3] || 16);
    case 'octahedron':
      return new THREE.OctahedronGeometry(a[0] || 0.6, a[1] ?? 0);
    case 'dodecahedron':
      return new THREE.DodecahedronGeometry(a[0] || 0.6, a[1] ?? 0);
    case 'torusKnot':
      return new THREE.TorusKnotGeometry(a[0] || 0.5, a[1] || 0.14, a[2] || 64, a[3] || 12);
    case 'ring':
      return new THREE.RingGeometry(a[0] || 0.35, a[1] || 0.7, a[2] || 32);
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

export interface AnimatedThreePartRef {
  mesh: THREE.Mesh;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  baseScale: THREE.Vector3;
  animate: 'spin' | 'bob' | 'pulse' | 'none';
  phase: number;
}

export function buildThreeGroupFromSpec(
  spec: Horus3DSceneSpec,
  options?: { wireframe?: boolean },
): {
  group: THREE.Group;
  animatedParts: AnimatedThreePartRef[];
  stats: { parts: number; vertices: number; triangles: number };
} {
  const group = new THREE.Group();
  group.name = spec.title || 'HorusAI3DModel';
  const animatedParts: AnimatedThreePartRef[] = [];

  let totalVertices = 0;
  let totalTriangles = 0;

  spec.parts.forEach((part, idx) => {
    const geometry = createGeometry(part);
    const posAttr = geometry.getAttribute('position');
    if (posAttr) totalVertices += posAttr.count;
    if (geometry.index) {
      totalTriangles += Math.round(geometry.index.count / 3);
    } else if (posAttr) {
      totalTriangles += Math.round(posAttr.count / 3);
    }

    const opacity = part.opacity ?? 1;
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(part.color || '#94a3b8'),
      metalness: part.metalness ?? 0.45,
      roughness: part.roughness ?? 0.35,
      emissive: new THREE.Color(part.emissive || '#000000'),
      emissiveIntensity: part.emissive ? (part.emissiveIntensity ?? 0.8) : 0,
      transparent: opacity < 0.99,
      opacity,
      wireframe: Boolean(options?.wireframe),
      side: part.type === 'ring' ? THREE.DoubleSide : THREE.FrontSide,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = part.name || `part_${idx}`;
    const [px, py, pz] = part.pos || [0, 0, 0];
    const [rx, ry, rz] = part.rot || [0, 0, 0];
    const [sx, sy, sz] = part.scale || [1, 1, 1];
    mesh.position.set(px, py, pz);
    mesh.rotation.set(rx, ry, rz);
    mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    animatedParts.push({
      mesh,
      basePos: new THREE.Vector3(px, py, pz),
      baseRot: new THREE.Euler(rx, ry, rz),
      baseScale: new THREE.Vector3(sx, sy, sz),
      animate: part.animate || 'none',
      phase: idx * 0.45,
    });
  });

  // Ground the model cleanly at y = 0 if it sits below or floating far
  const box = new THREE.Box3().setFromObject(group);
  if (!box.isEmpty()) {
    const center = new THREE.Vector3();
    box.getCenter(center);
    group.position.x -= center.x;
    group.position.z -= center.z;
    if (box.min.y < 0 || box.min.y > 0.4) {
      group.position.y -= box.min.y;
    }
  }

  return {
    group,
    animatedParts,
    stats: {
      parts: spec.parts.length,
      vertices: totalVertices,
      triangles: totalTriangles,
    },
  };
}
