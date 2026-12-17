import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Horus3DPartSpec } from './horus3dScene';
import { gameAudio } from './gameWorldAudio';
import {
  createCloudSkyTexture,
  getPbrTextures,
  getWaterBumpTexture,
} from './gameWorldMaterials';
import {
  minDistanceToRoads,
  type HorusGameWorld,
  type ScatterKind,
  type SkyPreset,
  type WorldEntity,
  type WorldFlattenZone,
  type WorldRoadPath,
  type WorldScatterGroup,
  type WorldTerrainConfig,
} from './gameWorldTypes';

export type StudioRunMode = 'god' | 'play';
export type GodCameraMode = 'fly' | 'orbit';

export interface WorldHudSnapshot {
  score: number;
  health: number;
  stamina: number;
  elapsedSec: number;
  headingDeg: number;
  coords: [number, number, number];
  nearbyInteract: {
    entityId: string;
    label: string;
    action: string;
  } | null;
  drivingEntity: {
    id: string;
    name: string;
    speedKmh: number;
  } | null;
  dialogText: string | null;
  toastText: string | null;
}

export interface WorldEngineCallbacks {
  onSelectEntity?: (entity: WorldEntity | null) => void;
  onHudUpdate?: (hud: WorldHudSnapshot) => void;
  onContextLost?: (lost: boolean) => void;
}

// Reusable math helpers (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _scaleVec = new THREE.Vector3();
const _colorTmp = new THREE.Color();

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function hash2D(ix: number, iz: number, seed: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    value += amp * (valueNoise2D(x * freq, z * freq, seed + i * 31) * 2 - 1);
    norm += amp;
    amp *= 0.5;
    freq *= 2.05;
  }
  return value / (norm || 1);
}

export function groundHeightAt(
  x: number,
  z: number,
  terrain: WorldTerrainConfig,
  flattenZones?: WorldFlattenZone[],
): number {
  let h = 0;
  if (terrain.sizeMeters > 0 && (terrain.preset !== 'flat' || terrain.river.enabled)) {
    const f = terrain.frequency;
    const amp = terrain.amplitude;

    if (terrain.preset === 'flat') {
      h = 0;
    } else if (terrain.preset === 'hills' || terrain.preset === 'snow') {
      h = fbm2D(x * f, z * f, terrain.seed, 4) * amp;
      h += fbm2D(x * f * 2.4, z * f * 2.4, terrain.seed + 97, 2) * (amp * 0.25);
    } else if (terrain.preset === 'mountains') {
      const n = Math.abs(fbm2D(x * f * 0.85, z * f * 0.85, terrain.seed, 4));
      h = Math.pow(1 - n, 1.7) * amp * 2.1 - amp * 0.25;
    } else if (terrain.preset === 'island') {
      const radius = terrain.sizeMeters * 0.44;
      const dist = Math.hypot(x, z);
      const falloff = Math.max(0, 1 - Math.pow(dist / radius, 1.8));
      const n = (fbm2D(x * f, z * f, terrain.seed, 4) + 0.65) * 0.7;
      h = n * amp * 1.45 * falloff - (1 - falloff) * 4.5;
    } else if (terrain.preset === 'desert') {
      const dune = Math.sin(x * f * 2.2 + fbm2D(x * f, z * f, terrain.seed, 2) * 3.0);
      h = dune * (amp * 0.55) + fbm2D(x * f * 0.7, z * f * 0.7, terrain.seed + 19, 3) * (amp * 0.6);
    } else if (terrain.preset === 'valley') {
      const distFromCenterLine = Math.abs(x + Math.sin(z * 0.015) * 28);
      const ridge = Math.min(1, distFromCenterLine / Math.max(40, terrain.sizeMeters * 0.28));
      h = ridge * amp * 2.0 + fbm2D(x * f, z * f, terrain.seed, 3) * (amp * 0.45);
    }

    if (terrain.river.enabled) {
      const riverX = Math.sin(z * 0.012 + terrain.seed * 0.01) * 36 + terrain.river.curveOffset;
      const dRiver = Math.abs(x - riverX);
      const halfW = Math.max(4, terrain.river.width * 0.5);
      if (dRiver < halfW * 2.2) {
        const t = Math.max(0, 1 - dRiver / (halfW * 2.2));
        const smoothT = t * t * (3 - 2 * t);
        const bed = (terrain.waterLevel ?? -0.8) - 2.6;
        h = THREE.MathUtils.lerp(h, bed, smoothT);
      }
    }
  }

  if (flattenZones && flattenZones.length > 0) {
    for (const zZone of flattenZones) {
      const dist = Math.hypot(x - zZone.x, z - zZone.z);
      const outer = zZone.radius + Math.max(6, zZone.blendRadius);
      if (dist < outer) {
        const targetElev = zZone.elevation ?? 0.5;
        if (dist <= zZone.radius) {
          h = targetElev;
        } else {
          const t = 1 - (dist - zZone.radius) / (outer - zZone.radius);
          const smooth = t * t * (3 - 2 * t);
          h = THREE.MathUtils.lerp(h, targetElev, smooth);
        }
      }
    }
  }

  return h;
}

function getSkyPalette(preset: SkyPreset): {
  top: string;
  mid: string;
  horizon: string;
  fog: string;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
} {
  switch (preset) {
    case 'sunset':
      return {
        top: '#1e1b4b',
        mid: '#c2410c',
        horizon: '#fdba74',
        fog: '#ea8c55',
        sunColor: '#ffb36b',
        sunIntensity: 2.1,
        hemiSky: '#fdba74',
        hemiGround: '#431407',
        hemiIntensity: 0.85,
      };
    case 'night':
      return {
        top: '#020617',
        mid: '#091024',
        horizon: '#1e293b',
        fog: '#0b1224',
        sunColor: '#93c5fd',
        sunIntensity: 0.7,
        hemiSky: '#1e293b',
        hemiGround: '#090d16',
        hemiIntensity: 0.52,
      };
    case 'fog':
      return {
        top: '#94a3b8',
        mid: '#b0becf',
        horizon: '#cbd5e1',
        fog: '#cbd5e1',
        sunColor: '#f8fafc',
        sunIntensity: 1.15,
        hemiSky: '#e2e8f0',
        hemiGround: '#475569',
        hemiIntensity: 0.9,
      };
    case 'overcast':
      return {
        top: '#475569',
        mid: '#64748b',
        horizon: '#94a3b8',
        fog: '#8fa0b5',
        sunColor: '#e2e8f0',
        sunIntensity: 1.35,
        hemiSky: '#cbd5e1',
        hemiGround: '#334155',
        hemiIntensity: 0.82,
      };
    case 'day':
    default:
      return {
        top: '#1e40af',
        mid: '#38bdf8',
        horizon: '#dbeafe',
        fog: '#c7e2f7',
        sunColor: '#fff6e0',
        sunIntensity: 2.35,
        hemiSky: '#93c5fd',
        hemiGround: '#3d5a34',
        hemiIntensity: 0.85,
      };
  }
}

function buildCompositeEntityGroup(ent: WorldEntity, maxAniso: number): {
  group: THREE.Group;
  colliderRadius: number;
  animatedParts: Array<{ obj: THREE.Object3D; mode: 'spin' | 'bob' | 'flame' | 'propeller' }>;
} {
  const group = new THREE.Group();
  const animatedParts: Array<{ obj: THREE.Object3D; mode: 'spin' | 'bob' | 'flame' | 'propeller' }> = [];

  const stoneTex = getPbrTextures('stone', maxAniso, 2, 2);
  const woodTex = getPbrTextures('wood', maxAniso, 2, 2);
  const darkMat = new THREE.MeshStandardMaterial({
    color: '#1e2430',
    roughness: 0.82,
    metalness: 0.12,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    color: '#9ca3af',
    map: stoneTex.map,
    bumpMap: stoneTex.bumpMap,
    bumpScale: 0.08,
    roughness: 0.88,
    metalness: 0.04,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#8d613e',
    map: woodTex.map,
    bumpMap: woodTex.bumpMap,
    bumpScale: 0.05,
    roughness: 0.78,
    metalness: 0.05,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#bae6fd',
    roughness: 0.08,
    metalness: 0.1,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.72,
  });

  let colliderRadius = 1.6;

  if (ent.kind === 'custom' && Array.isArray(ent.parts) && ent.parts.length > 0) {
    let minY = Infinity;
    let maxR = 1.2;
    for (const p of ent.parts) {
      const args = p.args || [];
      let geo: THREE.BufferGeometry;
      switch (p.type) {
        case 'sphere':
          geo = new THREE.SphereGeometry(args[0] ?? 0.6, args[1] ?? 24, args[2] ?? 18);
          break;
        case 'cylinder':
          geo = new THREE.CylinderGeometry(args[0] ?? 0.5, args[1] ?? 0.5, args[2] ?? 1.2, args[3] ?? 24);
          break;
        case 'cone':
          geo = new THREE.ConeGeometry(args[0] ?? 0.6, args[1] ?? 1.2, args[2] ?? 20);
          break;
        case 'torus':
          geo = new THREE.TorusGeometry(args[0] ?? 0.7, args[1] ?? 0.2, args[2] ?? 14, args[3] ?? 32);
          break;
        case 'capsule':
          geo = new THREE.CapsuleGeometry(args[0] ?? 0.35, args[1] ?? 0.9, args[2] ?? 8, args[3] ?? 16);
          break;
        case 'octahedron':
          geo = new THREE.OctahedronGeometry(args[0] ?? 0.7, args[1] ?? 0);
          break;
        case 'dodecahedron':
          geo = new THREE.DodecahedronGeometry(args[0] ?? 0.7, args[1] ?? 0);
          break;
        case 'torusKnot':
          geo = new THREE.TorusKnotGeometry(args[0] ?? 0.6, args[1] ?? 0.18, args[2] ?? 56, args[3] ?? 12);
          break;
        case 'ring':
          geo = new THREE.RingGeometry(args[0] ?? 0.4, args[1] ?? 0.8, args[2] ?? 28);
          break;
        case 'box':
        default:
          geo = new THREE.BoxGeometry(args[0] ?? 1, args[1] ?? 1, args[2] ?? 1);
          break;
      }
      const mat = new THREE.MeshStandardMaterial({
        color: p.color || ent.color || '#cbd5e1',
        metalness: p.metalness ?? 0.25,
        roughness: p.roughness ?? 0.45,
        emissive: p.emissive || '#000000',
        emissiveIntensity: p.emissiveIntensity ?? 0,
        transparent: (p.opacity ?? 1) < 1,
        opacity: p.opacity ?? 1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(p.pos?.[0] ?? 0, p.pos?.[1] ?? 0.5, p.pos?.[2] ?? 0);
      mesh.rotation.set(p.rot?.[0] ?? 0, p.rot?.[1] ?? 0, p.rot?.[2] ?? 0);
      mesh.scale.set(p.scale?.[0] ?? 1, p.scale?.[1] ?? 1, p.scale?.[2] ?? 1);
      geo.computeBoundingBox();
      if (geo.boundingBox) {
        minY = Math.min(minY, mesh.position.y + geo.boundingBox.min.y * mesh.scale.y);
        maxR = Math.max(maxR, Math.hypot(mesh.position.x, mesh.position.z) + 0.8);
      }
      if (p.animate === 'spin' || p.animate === 'bob') {
        animatedParts.push({ obj: mesh, mode: p.animate });
      }
      group.add(mesh);
    }
    if (Number.isFinite(minY) && minY < 0) {
      group.children.forEach((c) => {
        c.position.y -= minY;
      });
    }
    colliderRadius = maxR;
  } else if (ent.kind === 'house') {
    const wallTex = getPbrTextures('plaster', maxAniso, 2, 2, ent.color || '#f1ede4');
    const roofTex = getPbrTextures('roof_tile', maxAniso, 3, 3, ent.secondaryColor || '#8b3a24');
    const brickTex = getPbrTextures('brick', maxAniso, 2, 2, '#9a4f3d');

    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.04,
      roughness: 0.86,
      metalness: 0.02,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      map: roofTex.map,
      bumpMap: roofTex.bumpMap,
      bumpScale: 0.09,
      roughness: 0.72,
      metalness: 0.08,
    });
    const brickMat = new THREE.MeshStandardMaterial({
      map: brickTex.map,
      bumpMap: brickTex.bumpMap,
      bumpScale: 0.07,
      roughness: 0.88,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: '#e7e5e4', roughness: 0.65 });
    const winGlowMat = new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#f59e0b',
      emissiveIntensity: 0.55,
      roughness: 0.15,
      metalness: 0.2,
    });

    // Deep concrete foundation plinth (never floats even on hills)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(8.2, 1.8, 7.2), stoneMat);
    plinth.position.y = -0.45;
    // Main textured walls
    const walls = new THREE.Mesh(new THREE.BoxGeometry(7.6, 3.8, 6.4), wallMat);
    walls.position.y = 2.35;
    // Architectural belt course trim
    const belt = new THREE.Mesh(new THREE.BoxGeometry(7.8, 0.22, 6.6), trimMat);
    belt.position.y = 4.22;

    // Gable/hipped tiled roof with overhang + eaves trim
    const roofBase = new THREE.Mesh(new THREE.ConeGeometry(6.35, 2.75, 4), roofMat);
    roofBase.position.y = 5.65;
    roofBase.rotation.y = Math.PI / 4;
    const eave = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.2, 7.4), trimMat);
    eave.position.y = 4.35;

    // Front porch deck, steps, canopy & pillars (+Z side is front)
    const porchDeck = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.45, 1.9), stoneMat);
    porchDeck.position.set(0, 0.22, 4.1);
    const porchStep = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.22, 0.7), stoneMat);
    porchStep.position.set(0, 0.1, 5.25);
    const porchRoof = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.22, 1.9), roofMat);
    porchRoof.position.set(0, 3.35, 4.05);
    [-1.4, 1.4].forEach((px) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 2.95, 10), trimMat);
      col.position.set(px, 1.85, 4.82);
      group.add(col);
    });

    // Paneled wooden front door + frame
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.55, 2.55, 0.2), trimMat);
    doorFrame.position.set(0, 1.72, 3.22);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.32, 2.4, 0.24), woodMat);
    door.position.set(0, 1.65, 3.25);

    // Framed windows on front & sides
    const addWindow = (x: number, y: number, z: number, rotY: number) => {
      const wg = new THREE.Group();
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.25, 0.18), trimMat);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.02, 0.21), winGlowMat);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.12, 0.3), stoneMat);
      sill.position.y = -0.64;
      const mullionV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 0.24), trimMat);
      const mullionH = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.08, 0.24), trimMat);
      wg.add(frame, pane, sill, mullionV, mullionH);
      wg.position.set(x, y, z);
      wg.rotation.y = rotY;
      group.add(wg);
    };
    addWindow(-2.3, 2.4, 3.22, 0);
    addWindow(2.3, 2.4, 3.22, 0);
    addWindow(-3.82, 2.4, -0.8, -Math.PI / 2);
    addWindow(-3.82, 2.4, 1.2, -Math.PI / 2);
    addWindow(3.82, 2.4, -0.8, Math.PI / 2);
    addWindow(3.82, 2.4, 1.2, Math.PI / 2);

    // Brick chimney with cap
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.3, 0.95), brickMat);
    chimney.position.set(2.15, 5.65, -1.35);
    const chCap = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.18, 1.12), stoneMat);
    chCap.position.set(2.15, 6.84, -1.35);

    group.add(plinth, walls, belt, eave, roofBase, porchDeck, porchStep, porchRoof, doorFrame, door, chimney, chCap);
    colliderRadius = 4.9;
  } else if (ent.kind === 'tower') {
    const towerTex = getPbrTextures('stone', maxAniso, 3, 6, ent.color || '#cbd5e1');
    const towerMat = new THREE.MeshStandardMaterial({
      map: towerTex.map,
      bumpMap: towerTex.bumpMap,
      bumpScale: 0.08,
      roughness: 0.72,
      metalness: 0.15,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: ent.secondaryColor || '#1e293b',
      roughness: 0.35,
      metalness: 0.55,
    });
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.9, 2.0, 12), stoneMat);
    plinth.position.y = 0.2;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 2.75, 11.5, 12), towerMat);
    shaft.position.y = 6.95;
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(2.95, 2.35, 1.4, 12), accentMat);
    deck.position.y = 13.3;
    const lanternGlass = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.75, 1.8, 12), glassMat);
    lanternGlass.position.y = 14.8;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.3, 4.0, 12), accentMat);
    spire.position.y = 17.6;
    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.65, 0),
      new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0ea5e9', emissiveIntensity: 1.6 }),
    );
    beacon.position.y = 20.1;
    animatedParts.push({ obj: beacon, mode: 'spin' });
    group.add(plinth, shaft, deck, lanternGlass, spire, beacon);
    colliderRadius = 3.5;
  } else if (ent.kind === 'car' || ent.kind === 'truck') {
    const isTruck = ent.kind === 'truck';
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: ent.color || '#dc2626',
      roughness: 0.22,
      metalness: 0.38,
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
    });
    const bedMat = new THREE.MeshStandardMaterial({
      color: ent.secondaryColor || '#334155',
      roughness: 0.65,
      metalness: 0.35,
    });
    const rimMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.88, roughness: 0.18 });
    const tireMat = new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.9 });
    const bodyLen = isTruck ? 5.8 : 4.55;

    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.66, bodyLen), paintMat);
    lowerBody.position.y = 0.72;
    const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.28, 0.24), darkMat);
    frontBumper.position.set(0, 0.48, -bodyLen * 0.5 - 0.04);
    const rearBumper = frontBumper.clone();
    rearBumper.position.z = bodyLen * 0.5 + 0.04;
    const grille = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.32, 0.1), darkMat);
    grille.position.set(0, 0.72, -bodyLen * 0.5 - 0.03);

    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(1.86, isTruck ? 1.12 : 0.68, isTruck ? 2.15 : 2.18),
      paintMat,
    );
    cabin.position.set(0, isTruck ? 1.56 : 1.36, isTruck ? -0.95 : 0.18);
    const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.56, 0.14), glassMat);
    windshield.position.set(0, isTruck ? 1.58 : 1.34, isTruck ? -2.02 : -0.88);
    windshield.rotation.x = 0.22;
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.46, isTruck ? 1.5 : 1.75), glassMat);
    sideGlass.position.set(0, isTruck ? 1.6 : 1.38, isTruck ? -0.85 : 0.2);

    const tireGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 20);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.36, 14);
    rimGeo.rotateZ(Math.PI / 2);

    const wheelOffsets: [number, number][] = [
      [-1.04, -bodyLen * 0.32],
      [1.04, -bodyLen * 0.32],
      [-1.04, bodyLen * 0.32],
      [1.04, bodyLen * 0.32],
    ];
    wheelOffsets.forEach(([wx, wz]) => {
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.position.set(wx, 0.42, wz);
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.position.set(wx, 0.42, wz);
      group.add(tire, rim);
    });

    const headMat = new THREE.MeshStandardMaterial({
      color: '#fef9c3',
      emissive: '#fef08a',
      emissiveIntensity: 1.6,
    });
    const tailMat = new THREE.MeshStandardMaterial({
      color: '#ef4444',
      emissive: '#dc2626',
      emissiveIntensity: 1.4,
    });
    [-0.74, 0.74].forEach((hx) => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.1), headMat);
      hl.position.set(hx, 0.78, -bodyLen * 0.5 - 0.03);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.1), tailMat);
      tl.position.set(hx, 0.78, bodyLen * 0.5 + 0.03);
      group.add(hl, tl);
    });
    if (isTruck) {
      const bed = new THREE.Mesh(new THREE.BoxGeometry(2.06, 1.05, 2.95), bedMat);
      bed.position.set(0, 1.28, 1.32);
      group.add(bed);
    }
    group.add(lowerBody, frontBumper, rearBumper, grille, cabin, windshield, sideGlass);
    colliderRadius = 2.65;
  } else if (ent.kind === 'boat') {
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: ent.color || '#f8fafc',
      clearcoat: 0.85,
      roughness: 0.25,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: ent.secondaryColor || '#1e3a8a', roughness: 0.4 });
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 5.4), hullMat);
    hull.position.y = 0.5;
    const bow = new THREE.Mesh(new THREE.ConeGeometry(1.25, 1.9, 4), hullMat);
    bow.rotation.x = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.position.set(0, 0.5, -3.55);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.12, 4.9), woodMat);
    deck.position.y = 0.96;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.05, 2.1), glassMat);
    cabin.position.set(0, 1.45, 0.2);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.18, 5.5), trimMat);
    trim.position.y = 0.92;
    group.add(hull, bow, deck, cabin, trim);
    colliderRadius = 3.0;
  } else if (ent.kind === 'plane') {
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: ent.color || '#f1f5f9',
      metalness: 0.35,
      roughness: 0.22,
      clearcoat: 0.9,
    });
    const wingMat = new THREE.MeshStandardMaterial({ color: ent.secondaryColor || '#0284c7', roughness: 0.35 });
    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.45, 5.4, 16), bodyMat);
    fuselage.rotation.x = Math.PI / 2;
    fuselage.position.y = 1.3;
    const wings = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.16, 1.4), wingMat);
    wings.position.set(0, 1.35, -0.3);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.14, 0.8), wingMat);
    tail.position.set(0, 1.5, 2.35);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.15, 0.85), wingMat);
    fin.position.set(0, 2.05, 2.35);
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), glassMat);
    canopy.scale.set(0.85, 0.7, 1.5);
    canopy.position.set(0, 1.75, -0.5);
    const prop = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.18, 0.08), darkMat);
    prop.position.set(0, 1.3, -2.8);
    animatedParts.push({ obj: prop, mode: 'propeller' });
    group.add(fuselage, wings, tail, fin, canopy, prop);
    colliderRadius = 3.4;
  } else if (ent.kind === 'npc' || ent.kind === 'enemy') {
    const isEnemy = ent.kind === 'enemy';
    const bodyMat = new THREE.MeshStandardMaterial({
      color: ent.color || (isEnemy ? '#dc2626' : '#0ea5e9'),
      roughness: 0.52,
      metalness: 0.15,
    });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#f3cfa4', roughness: 0.72 });
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.55, 6, 10), darkMat);
    legL.position.set(-0.2, 0.42, 0);
    const legR = legL.clone();
    legR.position.x = 0.2;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.92, 0.44), bodyMat);
    torso.position.y = 1.25;
    const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.52, 6, 10), bodyMat);
    armL.position.set(-0.52, 1.24, 0);
    const armR = armL.clone();
    armR.position.x = 0.52;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 18, 14), isEnemy ? bodyMat : skinMat);
    head.position.y = 2.0;
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.14, 0.12),
      new THREE.MeshStandardMaterial({
        color: isEnemy ? '#fca5a5' : '#0f172a',
        emissive: isEnemy ? '#ef4444' : '#38bdf8',
        emissiveIntensity: isEnemy ? 1.2 : 0.4,
      }),
    );
    visor.position.set(0, 2.02, -0.26);
    group.add(legL, legR, torso, armL, armR, head, visor);
    colliderRadius = 0.9;
  } else if (ent.kind === 'coin') {
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.14, 24),
      new THREE.MeshStandardMaterial({
        color: ent.color || '#facc15',
        metalness: 0.92,
        roughness: 0.16,
        emissive: '#ca8a04',
        emissiveIntensity: 0.35,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 1.05;
    animatedParts.push({ obj: ring, mode: 'spin' });
    group.add(ring);
    colliderRadius = 0.85;
  } else if (ent.kind === 'chest') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.78, 0.98), woodMat);
    box.position.y = 0.39;
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.49, 1.45, 16, 1, false, 0, Math.PI), woodMat);
    lid.rotation.z = Math.PI / 2;
    lid.position.y = 0.78;
    const lock = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.3, 0.14),
      new THREE.MeshStandardMaterial({ color: '#facc15', metalness: 0.9, roughness: 0.2 }),
    );
    lock.position.set(0, 0.74, 0.51);
    group.add(box, lid, lock);
    colliderRadius = 1.1;
  } else if (ent.kind === 'portal') {
    const pillarL = new THREE.Mesh(new THREE.BoxGeometry(0.75, 4.3, 0.85), stoneMat);
    pillarL.position.set(-1.75, 2.15, 0);
    const pillarR = pillarL.clone();
    pillarR.position.x = 1.75;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.5, 0.22, 16, 36),
      new THREE.MeshStandardMaterial({
        color: ent.color || '#38bdf8',
        emissive: ent.color || '#0ea5e9',
        emissiveIntensity: 1.4,
        roughness: 0.15,
      }),
    );
    ring.position.y = 2.3;
    const vortex = new THREE.Mesh(
      new THREE.CircleGeometry(1.35, 28),
      new THREE.MeshBasicMaterial({
        color: ent.secondaryColor || '#7dd3fc',
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
      }),
    );
    vortex.position.y = 2.3;
    animatedParts.push({ obj: ring, mode: 'spin' });
    group.add(pillarL, pillarR, ring, vortex);
    colliderRadius = 1.8;
  } else if (ent.kind === 'campfire') {
    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2;
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), stoneMat);
      stone.position.set(Math.cos(ang) * 0.85, 0.18, Math.sin(ang) * 0.85);
      group.add(stone);
    }
    for (let i = 0; i < 3; i += 1) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 1.35, 10), woodMat);
      log.rotation.z = Math.PI / 2;
      log.rotation.y = (i * Math.PI) / 3;
      log.position.y = 0.22;
      group.add(log);
    }
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.38, 1.1, 10),
      new THREE.MeshStandardMaterial({
        color: '#fb923c',
        emissive: '#f97316',
        emissiveIntensity: 2.0,
        roughness: 0.3,
      }),
    );
    flame.position.y = 0.72;
    animatedParts.push({ obj: flame, mode: 'flame' });
    const light = new THREE.PointLight('#fb923c', 5, 18, 1.5);
    light.position.y = 1.2;
    group.add(flame, light);
    colliderRadius = 1.1;
  } else if (ent.kind === 'bridge') {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.48, 18), woodMat);
    deck.position.y = 0.6;
    [-2.5, 2.5].forEach((rx) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.05, 18), woodMat);
      rail.position.set(rx, 1.22, 0);
      group.add(rail);
    });
    group.add(deck);
    colliderRadius = 0;
  } else if (ent.kind === 'road') {
    const roadTex = getPbrTextures('asphalt', maxAniso, 1, 6, ent.color || '#272c34');
    const asphalt = new THREE.Mesh(
      new THREE.BoxGeometry(8.5, 0.16, 48),
      new THREE.MeshStandardMaterial({
        map: roadTex.map,
        bumpMap: roadTex.bumpMap,
        bumpScale: 0.04,
        roughness: 0.9,
      }),
    );
    asphalt.position.y = 0.08;
    group.add(asphalt);
    colliderRadius = 0;
  } else {
    const fallbackBox = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.5, 1.5), stoneMat);
    fallbackBox.position.y = 0.75;
    group.add(fallbackBox);
  }

  group.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return { group, colliderRadius, animatedParts };
}

function createScatterMeshes(
  scatter: WorldScatterGroup,
  terrain: WorldTerrainConfig,
  flattenZones: WorldFlattenZone[],
  roads: WorldRoadPath[],
  entities: WorldEntity[],
  maxAniso: number,
): {
  group: THREE.Group;
  colliders: Array<{ x: number; z: number; r: number }>;
  animatedSpin?: THREE.InstancedMesh;
} {
  const group = new THREE.Group();
  const colliders: Array<{ x: number; z: number; r: number }> = [];
  const rand = seededRandom(scatter.seed || 100);

  const validPositions: Array<{ x: number; y: number; z: number; s: number; ry: number }> = [];
  const halfWorld = terrain.sizeMeters > 0 ? terrain.sizeMeters * 0.5 : Infinity;
  const maxAttempts = scatter.count * 5;
  const waterY = terrain.waterLevel ?? (terrain.river.enabled ? -0.8 : null);

  for (let i = 0; i < maxAttempts && validPositions.length < scatter.count; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = Math.sqrt(rand()) * scatter.areaRadius;
    const x = scatter.center[0] + Math.cos(angle) * dist;
    const z = scatter.center[1] + Math.sin(angle) * dist;
    if (Math.abs(x) > halfWorld * 0.97 || Math.abs(z) > halfWorld * 0.97) continue;

    // Never spawn scatter items on roads or sidewalks
    if (roads.length > 0) {
      const roadCheck = minDistanceToRoads(x, z, roads);
      if (roadCheck.dist < (scatter.kind === 'building' ? 6.2 : 1.6)) continue;
    }

    // Never spawn inside existing buildings/entities
    let blockedByEntity = false;
    for (const ent of entities) {
      if (ent.kind === 'road' || ent.kind === 'coin') continue;
      const minClear = ent.kind === 'house' || ent.kind === 'tower' ? 6.4 : 2.8;
      if (Math.hypot(x - ent.pos[0], z - ent.pos[2]) < minClear) {
        blockedByEntity = true;
        break;
      }
    }
    if (blockedByEntity) continue;

    const y = groundHeightAt(x, z, terrain, flattenZones);
    if (scatter.avoidWater !== false && waterY !== null && y <= waterY + 0.35) {
      continue;
    }
    const s = scatter.minScale + rand() * (scatter.maxScale - scatter.minScale);
    const ry = rand() * Math.PI * 2;
    validPositions.push({ x, y, z, s, ry });
  }

  const count = validPositions.length;
  if (count === 0) return { group, colliders };

  const addInstancedPart = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    offsetY: number,
    baseColorHex?: string,
    hasColliderRadius = 0,
    tiltX = 0,
    offsetX = 0,
    offsetZ = 0,
  ): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i += 1) {
      const p = validPositions[i];
      const cosR = Math.cos(p.ry);
      const sinR = Math.sin(p.ry);
      const ox = (offsetX * cosR + offsetZ * sinR) * p.s;
      const oz = (-offsetX * sinR + offsetZ * cosR) * p.s;
      dummy.position.set(p.x + ox, p.y + offsetY * p.s, p.z + oz);
      dummy.rotation.set(tiltX, p.ry, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      if (baseColorHex) {
        _colorTmp.set(baseColorHex);
        const shift = (rand() - 0.5) * 0.14;
        _colorTmp.offsetHSL(shift * 0.22, 0, shift * 0.45);
        mesh.setColorAt(i, _colorTmp);
      }

      if (hasColliderRadius > 0) {
        colliders.push({ x: p.x, z: p.z, r: hasColliderRadius * p.s });
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  };

  const barkTex = getPbrTextures('bark', maxAniso, 1, 2);
  const foliageTex = getPbrTextures('foliage', maxAniso, 2, 2);
  const stoneTex = getPbrTextures('stone', maxAniso, 2, 2);

  const kind: ScatterKind = scatter.kind;
  if (kind === 'pine_tree') {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#6b4a33',
      map: barkTex.map,
      bumpMap: barkTex.bumpMap,
      bumpScale: 0.08,
      roughness: 0.92,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: foliageTex.map,
      bumpMap: foliageTex.bumpMap,
      bumpScale: 0.07,
      roughness: 0.82,
    });
    const leafColor = scatter.color || '#275732';
    addInstancedPart(new THREE.CylinderGeometry(0.16, 0.34, 2.5, 9), trunkMat, 1.25, undefined, 0.48);
    addInstancedPart(new THREE.ConeGeometry(1.9, 2.3, 10), leafMat, 2.4, leafColor);
    addInstancedPart(new THREE.ConeGeometry(1.5, 2.1, 10), leafMat, 3.6, leafColor);
    addInstancedPart(new THREE.ConeGeometry(1.05, 1.8, 10), leafMat, 4.7, leafColor);
    addInstancedPart(new THREE.ConeGeometry(0.6, 1.35, 9), leafMat, 5.65, leafColor);
  } else if (kind === 'oak_tree') {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#6e4e37',
      map: barkTex.map,
      bumpMap: barkTex.bumpMap,
      bumpScale: 0.09,
      roughness: 0.92,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: foliageTex.map,
      bumpMap: foliageTex.bumpMap,
      bumpScale: 0.08,
      roughness: 0.78,
    });
    const leafColor = scatter.color || '#3b7a37';
    addInstancedPart(new THREE.CylinderGeometry(0.2, 0.4, 2.8, 9), trunkMat, 1.4, undefined, 0.52);
    addInstancedPart(new THREE.DodecahedronGeometry(1.55, 1), leafMat, 3.35, leafColor);
    addInstancedPart(new THREE.DodecahedronGeometry(1.15, 1), leafMat, 4.15, leafColor, 0, 0, 0.55, 0.3);
    addInstancedPart(new THREE.DodecahedronGeometry(1.05, 1), leafMat, 3.7, leafColor, 0, 0, -0.55, -0.3);
  } else if (kind === 'palm_tree') {
    const trunkMat = new THREE.MeshStandardMaterial({
      color: '#8f6944',
      map: barkTex.map,
      bumpMap: barkTex.bumpMap,
      bumpScale: 0.08,
      roughness: 0.9,
    });
    const leafMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: foliageTex.map,
      bumpMap: foliageTex.bumpMap,
      bumpScale: 0.06,
      roughness: 0.75,
    });
    const leafColor = scatter.color || '#4d8b31';
    addInstancedPart(new THREE.CylinderGeometry(0.15, 0.3, 5.1, 9), trunkMat, 2.55, undefined, 0.42, 0.07);
    addInstancedPart(new THREE.ConeGeometry(2.1, 0.75, 7), leafMat, 5.05, leafColor);
    addInstancedPart(new THREE.ConeGeometry(1.4, 0.65, 7), leafMat, 5.35, leafColor);
  } else if (kind === 'rock') {
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: stoneTex.map,
      bumpMap: stoneTex.bumpMap,
      bumpScale: 0.14,
      roughness: 0.9,
      metalness: 0.04,
    });
    addInstancedPart(new THREE.DodecahedronGeometry(1.18, 1), rockMat, 0.55, scatter.color || '#78716c', 0.95);
    addInstancedPart(new THREE.DodecahedronGeometry(0.68, 0), rockMat, 0.35, scatter.color || '#6b7280', 0, 0, 0.65, 0.25);
  } else if (kind === 'bush' || kind === 'grass' || kind === 'flower') {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: foliageTex.map,
      bumpMap: foliageTex.bumpMap,
      bumpScale: 0.05,
      roughness: 0.84,
    });
    const defaultCol = kind === 'flower' ? '#f472b6' : kind === 'grass' ? '#65a30d' : '#397534';
    const geo =
      kind === 'grass'
        ? new THREE.ConeGeometry(0.24, 0.82, 6)
        : kind === 'flower'
          ? new THREE.DodecahedronGeometry(0.28, 0)
          : new THREE.DodecahedronGeometry(0.82, 1);
    addInstancedPart(geo, mat, kind === 'grass' ? 0.38 : 0.46, scatter.color || defaultCol);
  } else if (kind === 'street_lamp') {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.78, roughness: 0.28 });
    const glowMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#fbbf24',
      emissiveIntensity: 1.8,
      roughness: 0.2,
    });
    addInstancedPart(new THREE.CylinderGeometry(0.08, 0.14, 5.2, 10), poleMat, 2.6, undefined, 0.3);
    addInstancedPart(new THREE.SphereGeometry(0.28, 12, 10), glowMat, 5.3);
  } else if (kind === 'fence') {
    const woodTex = getPbrTextures('wood', maxAniso, 1, 1, scatter.color || '#92663c');
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex.map,
      bumpMap: woodTex.bumpMap,
      bumpScale: 0.05,
      roughness: 0.86,
    });
    addInstancedPart(new THREE.BoxGeometry(0.18, 1.3, 0.18), woodMat, 0.65, undefined, 0.35);
    addInstancedPart(new THREE.BoxGeometry(2.6, 0.16, 0.1), woodMat, 0.95);
  } else if (kind === 'building') {
    const wallTex = getPbrTextures('plaster', maxAniso, 2, 4, '#ffffff');
    const wallMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: wallTex.map,
      bumpMap: wallTex.bumpMap,
      bumpScale: 0.05,
      roughness: 0.68,
      metalness: 0.16,
    });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.5, metalness: 0.35 });
    addInstancedPart(new THREE.BoxGeometry(8.5, 16, 8.5), wallMat, 8, scatter.color || '#cbd5e1', 4.8);
    addInstancedPart(new THREE.BoxGeometry(9.0, 0.9, 9.0), roofMat, 16.45);
  } else if (kind === 'coin') {
    const goldMat = new THREE.MeshStandardMaterial({
      color: scatter.color || '#facc15',
      metalness: 0.92,
      roughness: 0.16,
      emissive: '#ca8a04',
      emissiveIntensity: 0.35,
    });
    const geo = new THREE.CylinderGeometry(0.5, 0.5, 0.14, 18);
    geo.rotateX(Math.PI / 2);
    const mesh = addInstancedPart(geo, goldMat, 1.0);
    return { group, colliders, animatedSpin: mesh };
  }

  return { group, colliders };
}

export class HorusGameWorldEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private orbitControls: OrbitControls;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyDome: THREE.Mesh;
  private terrainGroup: THREE.Group;
  private roadGroupRoot: THREE.Group;
  private scatterGroupRoot: THREE.Group;
  private entityGroupRoot: THREE.Group;
  private weatherPoints: THREE.Points | null = null;
  private selectionRing: THREE.Mesh;
  private playerAvatar: THREE.Group;

  private world: HorusGameWorld;
  private callbacks: WorldEngineCallbacks;
  private isSoftwareGl = false;
  private maxAniso = 1;
  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;

  private runMode: StudioRunMode = 'god';
  private godCamMode: GodCameraMode = 'fly';
  private paused = false;
  private selectedEntityId: string | null = null;

  // Input state
  private keys: Record<string, boolean> = {};
  private joystickVec = { x: 0, y: 0 };
  private touchActionState = {
    jump: false,
    sprint: false,
    flyUp: false,
    flyDown: false,
  };
  private lookYaw = 0;
  private lookPitch = -0.22;
  private isPointerLooking = false;
  private lastPointer = { x: 0, y: 0 };
  private pointerDownPos = { x: 0, y: 0 };
  private flySpeed = 28;

  // Runtime world caches
  private entityEntries = new Map<
    string,
    {
      data: WorldEntity;
      group: THREE.Group;
      colliderRadius: number;
      animatedParts: Array<{ obj: THREE.Object3D; mode: 'spin' | 'bob' | 'flame' | 'propeller' }>;
      collected?: boolean;
    }
  >();
  private scatterColliders: Array<{ x: number; z: number; r: number }> = [];
  private animatedInstancedCoins: THREE.InstancedMesh[] = [];
  private waterMeshes: THREE.Mesh[] = [];

  // Play mode physics & gameplay state
  private playerPos = new THREE.Vector3(0, 4, 12);
  private playerVel = new THREE.Vector3(0, 0, 0);
  private isGrounded = false;
  private score = 0;
  private health = 100;
  private stamina = 100;
  private playElapsed = 0;
  private drivingEntityId: string | null = null;
  private vehicleSpeed = 0;
  private dialogText: string | null = null;
  private toastText: string | null = null;
  private toastUntil = 0;
  private lastStepAudioAt = 0;
  private lastHudEmitAt = 0;
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();

  private resizeObserver: ResizeObserver;

  constructor(container: HTMLElement, initialWorld: HorusGameWorld, callbacks: WorldEngineCallbacks = {}) {
    this.container = container;
    this.world = initialWorld;
    this.callbacks = callbacks;

    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 240);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(64, w / h, 0.25, 4500);
    this.camera.position.set(0, 18, 36);

    this.orbitControls = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbitControls.enableDamping = !this.isSoftwareGl;
    this.orbitControls.dampingFactor = 0.07;
    this.orbitControls.maxDistance = 1800;
    this.orbitControls.minDistance = 2;
    this.orbitControls.enabled = false;

    this.hemiLight = new THREE.HemisphereLight('#93c5fd', '#3f5e36', 0.8);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff5dc', 2.0);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.02;
    const sd = 85;
    this.sunLight.shadow.camera.left = -sd;
    this.sunLight.shadow.camera.right = sd;
    this.sunLight.shadow.camera.top = sd;
    this.sunLight.shadow.camera.bottom = -sd;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 360;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    const skyGeo = new THREE.SphereGeometry(2800, 24, 16);
    const skyMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyDome);

    this.terrainGroup = new THREE.Group();
    this.roadGroupRoot = new THREE.Group();
    this.scatterGroupRoot = new THREE.Group();
    this.entityGroupRoot = new THREE.Group();
    this.scene.add(this.terrainGroup, this.roadGroupRoot, this.scatterGroupRoot, this.entityGroupRoot);

    this.selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.35, 32),
      new THREE.MeshBasicMaterial({ color: '#facc15', side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
    );
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.playerAvatar = this.buildPlayerAvatar();
    this.playerAvatar.visible = false;
    this.scene.add(this.playerAvatar);

    this.applyWorld(initialWorld, true);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.tick();
  }

  private buildPlayerAvatar(): THREE.Group {
    const g = new THREE.Group();
    const suit = new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.45, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.7 });
    const visor = new THREE.MeshStandardMaterial({
      color: '#e0f2fe',
      emissive: '#38bdf8',
      emissiveIntensity: 0.7,
      roughness: 0.15,
    });
    const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.5, 4, 8), dark);
    legL.position.set(-0.18, 0.38, 0);
    const legR = legL.clone();
    legR.position.x = 0.18;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.85, 0.38), suit);
    torso.position.y = 1.15;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 14, 12), suit);
    head.position.y = 1.85;
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.15, 0.14), visor);
    mask.position.set(0, 1.87, -0.22);
    g.add(legL, legR, torso, head, mask);
    g.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = true;
      }
    });
    return g;
  }

  private bindEvents(): void {
    const canvas = this.renderer.domElement;

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.callbacks.onContextLost?.(true);
    });
    canvas.addEventListener('webglcontextrestored', () => {
      this.callbacks.onContextLost?.(false);
    });

    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
  }

  private onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.button !== 2) return;
    this.isPointerLooking = true;
    this.lastPointer = { x: e.clientX, y: e.clientY };
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.isPointerLooking) return;
    if (this.runMode === 'god' && this.godCamMode === 'orbit') return;
    const dx = e.clientX - this.lastPointer.x;
    const dy = e.clientY - this.lastPointer.y;
    this.lastPointer = { x: e.clientX, y: e.clientY };
    this.lookYaw -= dx * 0.0042;
    this.lookPitch = THREE.MathUtils.clamp(this.lookPitch - dy * 0.0042, -1.42, 1.42);
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.isPointerLooking) return;
    this.isPointerLooking = false;

    const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
    if (moved < 6 && this.runMode === 'god' && e.target === this.renderer.domElement) {
      this.pickEntityAt(e.clientX, e.clientY);
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.runMode === 'god' && this.godCamMode === 'fly') {
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      this.flySpeed = THREE.MathUtils.clamp(this.flySpeed * factor, 4, 260);
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    this.keys[e.code] = true;
    if (e.code === 'KeyE' && this.runMode === 'play') {
      this.triggerInteract();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.code] = false;
  };

  private pickEntityAt(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const groups = Array.from(this.entityEntries.values()).map((entry) => entry.group);
    const hits = this.raycaster.intersectObjects(groups, true);
    if (hits.length > 0) {
      let cur: THREE.Object3D | null = hits[0].object;
      while (cur && !cur.userData.entityId) {
        cur = cur.parent;
      }
      const id = cur?.userData.entityId as string | undefined;
      if (id && this.entityEntries.has(id)) {
        this.selectedEntityId = id;
        const entry = this.entityEntries.get(id)!;
        this.callbacks.onSelectEntity?.(entry.data);
        return;
      }
    }
    this.selectedEntityId = null;
    this.selectionRing.visible = false;
    this.callbacks.onSelectEntity?.(null);
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
  }

  public setRunMode(mode: StudioRunMode): void {
    this.runMode = mode;
    if (mode === 'play') {
      this.orbitControls.enabled = false;
      this.selectionRing.visible = false;
      this.selectedEntityId = null;
      this.callbacks.onSelectEntity?.(null);
      this.resetPlaySession();
    } else {
      this.drivingEntityId = null;
      this.playerAvatar.visible = false;
      this.dialogText = null;
      this.orbitControls.enabled = this.godCamMode === 'orbit';
      if (this.godCamMode === 'orbit') {
        this.orbitControls.target.copy(this.playerPos);
      }
    }
  }

  public setGodCameraMode(mode: GodCameraMode): void {
    this.godCamMode = mode;
    if (this.runMode === 'god') {
      this.orbitControls.enabled = mode === 'orbit';
      if (mode === 'orbit') {
        this.camera.getWorldDirection(_forward);
        this.orbitControls.target.copy(this.camera.position).addScaledVector(_forward, 25);
        this.orbitControls.update();
      } else {
        _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
        this.lookYaw = _euler.y;
        this.lookPitch = THREE.MathUtils.clamp(_euler.x, -1.42, 1.42);
      }
    }
  }

  public setJoystickVector(x: number, y: number): void {
    this.joystickVec.x = THREE.MathUtils.clamp(x, -1, 1);
    this.joystickVec.y = THREE.MathUtils.clamp(y, -1, 1);
  }

  public setTouchAction(action: 'jump' | 'sprint' | 'flyUp' | 'flyDown', pressed: boolean): void {
    this.touchActionState[action] = pressed;
  }

  public resetPlaySession(): void {
    const [sx, , sz] = this.world.player.spawnPos;
    const gy = groundHeightAt(sx, sz, this.world.terrain, this.world.flattenZones);
    this.playerPos.set(sx, gy + 0.5, sz);
    this.playerVel.set(0, 0, 0);
    this.isGrounded = true;
    this.score = 0;
    this.health = this.world.ui.hud.maxHealth || 100;
    this.stamina = 100;
    this.playElapsed = 0;
    this.drivingEntityId = null;
    this.vehicleSpeed = 0;
    this.dialogText = null;
    this.entityEntries.forEach((entry) => {
      entry.collected = false;
      entry.group.visible = true;
    });
    this.playerAvatar.visible = this.world.player.cameraMode === 'tps' && this.world.player.showAvatar;
    this.playerAvatar.position.copy(this.playerPos);
  }

  public triggerInteract(): void {
    if (this.drivingEntityId) {
      this.drivingEntityId = null;
      this.vehicleSpeed = 0;
      this.playerPos.x += 2.6;
      this.playerAvatar.visible = this.world.player.cameraMode === 'tps' && this.world.player.showAvatar;
      gameAudio.playClick();
      return;
    }
    const near = this.findNearbyInteractive();
    if (!near) return;
    const { data, group } = near;
    const action = data.interactive?.action || (data.behavior === 'driveable' ? 'drive' : 'none');

    if (action === 'drive') {
      this.drivingEntityId = data.id;
      this.vehicleSpeed = 0;
      this.playerAvatar.visible = false;
      this.showToast(`Mengendarai ${data.name}`);
      gameAudio.playClick();
    } else if (action === 'collect') {
      near.collected = true;
      group.visible = false;
      this.score += data.interactive?.points ?? 10;
      this.showToast(`+${data.interactive?.points ?? 10} ${this.world.ui.hud.scoreLabel}`);
      gameAudio.playCollect();
    } else if (action === 'dialog') {
      this.dialogText = data.interactive?.dialogText || `Halo! Saya ${data.name}.`;
      gameAudio.playClick();
    } else if (action === 'teleport') {
      const target = data.interactive?.targetPos || [0, 2, 0];
      const ty = groundHeightAt(target[0], target[2], this.world.terrain, this.world.flattenZones);
      this.playerPos.set(target[0], ty + 1, target[2]);
      gameAudio.playPortal();
      this.showToast('Teleport!');
    } else if (action === 'heal') {
      this.health = Math.min(this.world.ui.hud.maxHealth || 100, this.health + 25);
      this.showToast('+25 HP');
      gameAudio.playCollect();
    } else if (action === 'bounce') {
      this.playerVel.y = this.world.player.jumpForce * 1.8;
      this.isGrounded = false;
      gameAudio.playJump();
    }
  }

  public dismissDialog(): void {
    this.dialogText = null;
  }

  public triggerCustomButton(action: string, label: string, customMessage?: string): void {
    if (action === 'interact') {
      this.triggerInteract();
    } else if (action === 'vehicle_exit' && this.drivingEntityId) {
      this.triggerInteract();
    } else if (action === 'horn') {
      gameAudio.playHorn();
    } else if (action === 'camera_toggle') {
      this.world.player.cameraMode = this.world.player.cameraMode === 'tps' ? 'fps' : 'tps';
      if (this.runMode === 'play' && !this.drivingEntityId) {
        this.playerAvatar.visible = this.world.player.cameraMode === 'tps' && this.world.player.showAvatar;
      }
      gameAudio.playClick();
    } else if (action === 'attack') {
      gameAudio.playJump();
      this.showToast(customMessage || `${label}!`);
    } else if (action === 'custom') {
      gameAudio.playClick();
      if (customMessage) this.showToast(customMessage);
    }
  }

  public focusEntity(id: string): void {
    const entry = this.entityEntries.get(id);
    if (!entry) return;
    this.selectedEntityId = id;
    const p = entry.group.position;
    if (this.godCamMode === 'orbit') {
      this.orbitControls.target.copy(p);
      this.camera.position.set(p.x + 12, p.y + 8, p.z + 12);
      this.orbitControls.update();
    } else {
      this.camera.position.set(p.x + 8, p.y + 6, p.z + 10);
      this.camera.lookAt(p);
      _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.lookYaw = _euler.y;
      this.lookPitch = _euler.x;
    }
  }

  private showToast(msg: string): void {
    this.toastText = msg;
    this.toastUntil = performance.now() + 2200;
  }

  private isWorldEmpty(w: HorusGameWorld): boolean {
    return (
      w.terrain.sizeMeters <= 0 &&
      (w.roads?.length || 0) === 0 &&
      w.scatterGroups.length === 0 &&
      w.entities.length === 0
    );
  }

  public applyWorld(nextWorld: HorusGameWorld, resetCamera = false): void {
    const prevEmpty = this.isWorldEmpty(this.world);
    const prevTerrainSig =
      JSON.stringify(this.world.terrain) + '|' + JSON.stringify(this.world.flattenZones || []);
    const prevRoadsSig = JSON.stringify(this.world.roads || []) + '|' + prevTerrainSig;
    const prevSkySig = JSON.stringify(this.world.meta);
    const prevScatterSig =
      JSON.stringify(this.world.scatterGroups) + '|' + prevRoadsSig + '|' + JSON.stringify(this.world.entities);

    this.world = nextWorld;
    gameAudio.enabled = nextWorld.ui.audioEnabled;

    const nextEmpty = this.isWorldEmpty(nextWorld);
    const nextTerrainSig =
      JSON.stringify(nextWorld.terrain) + '|' + JSON.stringify(nextWorld.flattenZones || []);
    const nextRoadsSig = JSON.stringify(nextWorld.roads || []) + '|' + nextTerrainSig;
    const nextScatterSig =
      JSON.stringify(nextWorld.scatterGroups) + '|' + nextRoadsSig + '|' + JSON.stringify(nextWorld.entities);

    if (resetCamera || prevEmpty !== nextEmpty || prevSkySig !== JSON.stringify(nextWorld.meta)) {
      this.rebuildSkyAndWeather();
    }
    if (resetCamera || prevTerrainSig !== nextTerrainSig) {
      this.rebuildTerrain();
    }
    if (resetCamera || prevRoadsSig !== nextRoadsSig) {
      this.rebuildRoads();
    }
    if (resetCamera || prevScatterSig !== nextScatterSig) {
      this.rebuildScatter();
    }
    this.syncEntities();

    if (resetCamera) {
      if (nextWorld.terrain.sizeMeters <= 0) {
        this.camera.position.set(0, 14, 28);
        this.camera.lookAt(0, 0, 0);
      } else {
        const span = Math.min(90, Math.max(24, nextWorld.terrain.sizeMeters * 0.14));
        const gy = groundHeightAt(0, span, nextWorld.terrain, nextWorld.flattenZones);
        this.camera.position.set(0, Math.max(12, gy + 16), span);
        this.camera.lookAt(0, groundHeightAt(0, 0, nextWorld.terrain, nextWorld.flattenZones), 0);
      }
      _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.lookYaw = _euler.y;
      this.lookPitch = _euler.x;
    }
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        if (mesh.material) {
          if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
          else mesh.material.dispose();
        }
      });
    }
  }

  private rebuildSkyAndWeather(): void {
    const pal = getSkyPalette(this.world.meta.skyPreset);
    if (this.isWorldEmpty(this.world) && this.world.meta.weather === 'clear') {
      this.skyDome.visible = false;
      this.scene.background = new THREE.Color('#070B12');
      this.scene.fog = null;
    } else {
      this.skyDome.visible = true;
      const skyMat = this.skyDome.material as THREE.MeshBasicMaterial;
      if (skyMat.map) skyMat.map.dispose();
      skyMat.map = createCloudSkyTexture(
        pal.top,
        pal.mid,
        pal.horizon,
        this.world.meta.skyPreset === 'night',
      );
      skyMat.needsUpdate = true;

      this.scene.background = new THREE.Color(pal.horizon);
      this.scene.fog = new THREE.FogExp2(pal.fog, this.world.meta.fogDensity);
    }

    this.sunLight.color.set(pal.sunColor);
    this.sunLight.intensity = pal.sunIntensity;
    this.hemiLight.color.set(pal.hemiSky);
    this.hemiLight.groundColor.set(pal.hemiGround);
    this.hemiLight.intensity = pal.hemiIntensity;

    if (this.weatherPoints) {
      this.scene.remove(this.weatherPoints);
      this.weatherPoints.geometry.dispose();
      (this.weatherPoints.material as THREE.Material).dispose();
      this.weatherPoints = null;
    }

    if (this.world.meta.weather !== 'clear') {
      const isSnow = this.world.meta.weather === 'snow';
      const count = 1600;
      const positions = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        positions[i * 3] = (Math.random() - 0.5) * 90;
        positions[i * 3 + 1] = Math.random() * 45;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 90;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.PointsMaterial({
        color: isSnow ? '#f8fafc' : '#93c5fd',
        size: isSnow ? 0.35 : 0.16,
        transparent: true,
        opacity: isSnow ? 0.85 : 0.65,
      });
      this.weatherPoints = new THREE.Points(geo, mat);
      this.scene.add(this.weatherPoints);
    }
  }

  private rebuildTerrain(): void {
    this.clearGroup(this.terrainGroup);
    this.waterMeshes = [];

    const t = this.world.terrain;
    if (t.sizeMeters <= 0) return;

    const zones = this.world.flattenZones || [];
    const size = t.sizeMeters;
    const segs = Math.min(200, Math.max(64, Math.round(size / 4)));

    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const grassCol = new THREE.Color(t.groundColor || '#4c7c44');
    const rockCol = new THREE.Color('#6b7280');
    const sandCol = new THREE.Color('#d6bc8b');
    const snowCol = new THREE.Color('#edf4fa');
    const waterY = t.waterLevel ?? (t.river.enabled ? -0.8 : null);

    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = groundHeightAt(x, z, t, zones);
      pos.setY(i, y);

      _colorTmp.copy(grassCol);
      if (t.preset === 'desert') {
        _colorTmp.copy(sandCol);
      } else if (t.preset === 'snow') {
        _colorTmp.copy(snowCol);
      } else {
        const slopeEst =
          Math.abs(groundHeightAt(x + 2.5, z, t, zones) - y) +
          Math.abs(groundHeightAt(x, z + 2.5, t, zones) - y);
        if (waterY !== null && y < waterY + 1.4) {
          _colorTmp.lerp(sandCol, 0.72);
        } else if (slopeEst > 1.85 || y > Math.max(9, t.amplitude * 1.1)) {
          _colorTmp.lerp(rockCol, Math.min(0.88, Math.max(slopeEst * 0.24, (y - t.amplitude * 0.9) / 14)));
        }
        if (y > 24) {
          _colorTmp.lerp(snowCol, Math.min(0.92, (y - 24) / 12));
        }
      }
      colors[i * 3] = _colorTmp.r;
      colors[i * 3 + 1] = _colorTmp.g;
      colors[i * 3 + 2] = _colorTmp.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const pbrKind = t.preset === 'desert' ? 'desert' : t.preset === 'snow' ? 'snow' : 'grass';
    const repeat = Math.max(14, Math.round(size / 12));
    const pbr = getPbrTextures(pbrKind, this.maxAniso, repeat, repeat);

    const groundMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: pbr.map,
      bumpMap: pbr.bumpMap,
      bumpScale: 0.25,
      roughness: 0.92,
      metalness: 0.02,
    });
    const terrainMesh = new THREE.Mesh(geo, groundMat);
    terrainMesh.receiveShadow = true;
    this.terrainGroup.add(terrainMesh);

    if (t.infiniteHorizon) {
      const skirtGeo = new THREE.RingGeometry(size * 0.49, 3200, 48);
      skirtGeo.rotateX(-Math.PI / 2);
      const skirtY = t.preset === 'island' ? -5.0 : -1.5;
      const skirtMat = new THREE.MeshStandardMaterial({
        color: waterY !== null && t.preset === 'island' ? '#0284c7' : t.groundColor || '#4c7c44',
        roughness: 0.9,
      });
      const skirt = new THREE.Mesh(skirtGeo, skirtMat);
      skirt.position.y = skirtY;
      skirt.receiveShadow = true;
      this.terrainGroup.add(skirt);
    }

    if (waterY !== null) {
      const waterSize = t.infiniteHorizon ? 4200 : size;
      const waterGeo = new THREE.PlaneGeometry(waterSize, waterSize, 32, 32);
      waterGeo.rotateX(-Math.PI / 2);
      const waterBump = getWaterBumpTexture(this.maxAniso);
      const waterMat = new THREE.MeshPhysicalMaterial({
        color: '#0284c7',
        bumpMap: waterBump,
        bumpScale: 0.14,
        roughness: 0.12,
        metalness: 0.25,
        clearcoat: 0.85,
        clearcoatRoughness: 0.1,
        transparent: true,
        opacity: 0.82,
      });
      const water = new THREE.Mesh(waterGeo, waterMat);
      water.position.y = waterY;
      water.receiveShadow = true;
      this.terrainGroup.add(water);
      this.waterMeshes.push(water);
    }
  }

  private rebuildRoads(): void {
    this.clearGroup(this.roadGroupRoot);
    const roads = this.world.roads || [];
    if (roads.length === 0) return;

    const zones = this.world.flattenZones || [];
    const sidewalkPbr = getPbrTextures('sidewalk', this.maxAniso, 1, 1);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.78, roughness: 0.28 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: '#fef08a',
      emissive: '#fbbf24',
      emissiveIntensity: 1.75,
    });
    const lampPositions: Array<{ x: number; y: number; z: number; yaw: number }> = [];

    for (const road of roads) {
      const pts = road.points;
      if (pts.length < 2) continue;
      const w = road.width || 8.5;
      const halfW = w * 0.5;
      const sidewalkW = road.sidewalks !== false ? 1.85 : 0;

      for (let i = 0; i < pts.length - 1; i += 1) {
        const [ax, az] = pts[i];
        const [bx, bz] = pts[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 1) continue;

        const steps = Math.max(2, Math.ceil(segLen / 5));
        const stepLen = segLen / steps;
        const yaw = Math.atan2(dx, dz);
        const tx = dx / segLen;
        const tz = dz / segLen;
        const nx = -tz;
        const nz = tx;

        const asphaltTex = getPbrTextures(
          'asphalt',
          this.maxAniso,
          1,
          Math.max(1, Math.round(stepLen / 7)),
          road.color || '#272c34',
        );
        const asphaltMat = new THREE.MeshStandardMaterial({
          map: asphaltTex.map,
          bumpMap: asphaltTex.bumpMap,
          bumpScale: 0.04,
          roughness: 0.88,
          metalness: 0.05,
        });
        const sidewalkMat = new THREE.MeshStandardMaterial({
          map: sidewalkPbr.map,
          bumpMap: sidewalkPbr.bumpMap,
          bumpScale: 0.04,
          roughness: 0.85,
        });

        for (let s = 0; s < steps; s += 1) {
          const tMid = (s + 0.5) / steps;
          const mx = ax + dx * tMid;
          const mz = az + dz * tMid;
          const gy = groundHeightAt(mx, mz, this.world.terrain, zones);

          const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, stepLen + 0.25), asphaltMat);
          deck.position.set(mx, gy + 0.05, mz);
          deck.rotation.y = yaw;
          deck.receiveShadow = true;
          this.roadGroupRoot.add(deck);

          if (sidewalkW > 0) {
            for (const side of [-1, 1]) {
              const sw = new THREE.Mesh(new THREE.BoxGeometry(sidewalkW, 0.24, stepLen + 0.25), sidewalkMat);
              sw.position.set(mx + nx * (halfW + sidewalkW * 0.5) * side, gy + 0.1, mz + nz * (halfW + sidewalkW * 0.5) * side);
              sw.rotation.y = yaw;
              sw.receiveShadow = true;
              sw.castShadow = true;
              this.roadGroupRoot.add(sw);
            }
          }
        }

        if (road.lamps !== false && segLen >= 18) {
          const lampStride = 24;
          for (let d = 10; d <= segLen - 10; d += lampStride) {
            for (const side of [-1, 1]) {
              const lx = ax + tx * d + nx * (halfW + 0.85) * side;
              const lz = az + tz * d + nz * (halfW + 0.85) * side;
              // Skip if near another crossing road
              const check = minDistanceToRoads(lx, lz, roads.filter((r) => r.id !== road.id));
              if (check.dist < 1.5) continue;
              const ly = groundHeightAt(lx, lz, this.world.terrain, zones);
              lampPositions.push({ x: lx, y: ly, z: lz, yaw: Math.atan2(-nx * side, -nz * side) });
            }
          }
        }
      }
    }

    if (lampPositions.length > 0) {
      const poleGeo = new THREE.CylinderGeometry(0.07, 0.12, 4.8, 8);
      const armGeo = new THREE.BoxGeometry(0.09, 0.09, 1.15);
      const headGeo = new THREE.BoxGeometry(0.28, 0.12, 0.42);
      const poleIM = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
      const armIM = new THREE.InstancedMesh(armGeo, poleMat, lampPositions.length);
      const headIM = new THREE.InstancedMesh(headGeo, bulbMat, lampPositions.length);
      poleIM.castShadow = true;
      const dummy = new THREE.Object3D();
      lampPositions.forEach((lp, idx) => {
        dummy.position.set(lp.x, lp.y + 2.4, lp.z);
        dummy.rotation.set(0, lp.yaw, 0);
        dummy.updateMatrix();
        poleIM.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(lp.x + Math.sin(lp.yaw) * 0.5, lp.y + 4.75, lp.z + Math.cos(lp.yaw) * 0.5);
        dummy.updateMatrix();
        armIM.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(lp.x + Math.sin(lp.yaw) * 0.95, lp.y + 4.66, lp.z + Math.cos(lp.yaw) * 0.95);
        dummy.updateMatrix();
        headIM.setMatrixAt(idx, dummy.matrix);
      });
      poleIM.instanceMatrix.needsUpdate = true;
      armIM.instanceMatrix.needsUpdate = true;
      headIM.instanceMatrix.needsUpdate = true;
      this.roadGroupRoot.add(poleIM, armIM, headIM);
    }
  }

  private rebuildScatter(): void {
    this.clearGroup(this.scatterGroupRoot);
    this.scatterColliders = [];
    this.animatedInstancedCoins = [];

    const zones = this.world.flattenZones || [];
    const roads = this.world.roads || [];
    for (const s of this.world.scatterGroups) {
      const built = createScatterMeshes(
        s,
        this.world.terrain,
        zones,
        roads,
        this.world.entities,
        this.maxAniso,
      );
      this.scatterGroupRoot.add(built.group);
      this.scatterColliders.push(...built.colliders);
      if (built.animatedSpin) {
        this.animatedInstancedCoins.push(built.animatedSpin);
      }
    }
  }

  private syncEntities(): void {
    const incomingIds = new Set(this.world.entities.map((e) => e.id));
    const zones = this.world.flattenZones || [];

    for (const [id, entry] of this.entityEntries.entries()) {
      if (!incomingIds.has(id)) {
        this.entityGroupRoot.remove(entry.group);
        entry.group.traverse((obj) => {
          const m = obj as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          if (m.material) {
            if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
            else m.material.dispose();
          }
        });
        this.entityEntries.delete(id);
        if (this.selectedEntityId === id) {
          this.selectedEntityId = null;
          this.selectionRing.visible = false;
          this.callbacks.onSelectEntity?.(null);
        }
      }
    }

    for (const ent of this.world.entities) {
      const existing = this.entityEntries.get(ent.id);
      if (existing) {
        const needsRebuild =
          existing.data.kind !== ent.kind ||
          existing.data.color !== ent.color ||
          existing.data.secondaryColor !== ent.secondaryColor ||
          JSON.stringify(existing.data.parts || []) !== JSON.stringify(ent.parts || []);
        if (!needsRebuild) {
          const y = ent.snapToGround
            ? groundHeightAt(ent.pos[0], ent.pos[2], this.world.terrain, zones) + ent.pos[1]
            : ent.pos[1];
          existing.group.position.set(ent.pos[0], y, ent.pos[2]);
          existing.group.rotation.set(ent.rot[0], ent.rot[1], ent.rot[2]);
          existing.group.scale.set(ent.scale[0], ent.scale[1], ent.scale[2]);
          existing.data = ent;
          continue;
        }
        this.entityGroupRoot.remove(existing.group);
        this.entityEntries.delete(ent.id);
      }

      const built = buildCompositeEntityGroup(ent, this.maxAniso);
      built.group.userData.entityId = ent.id;
      const y = ent.snapToGround
        ? groundHeightAt(ent.pos[0], ent.pos[2], this.world.terrain, zones) + ent.pos[1]
        : ent.pos[1];
      built.group.position.set(ent.pos[0], y, ent.pos[2]);
      built.group.rotation.set(ent.rot[0], ent.rot[1], ent.rot[2]);
      built.group.scale.set(ent.scale[0], ent.scale[1], ent.scale[2]);
      this.entityGroupRoot.add(built.group);
      this.entityEntries.set(ent.id, {
        data: ent,
        group: built.group,
        colliderRadius: built.colliderRadius * Math.max(ent.scale[0], ent.scale[2]),
        animatedParts: built.animatedParts,
      });
    }
  }

  private findNearbyInteractive() {
    let best: (ReturnType<typeof this.entityEntries.get> & object) | null = null;
    let bestDist = 4.6;
    for (const entry of this.entityEntries.values()) {
      if (entry.collected) continue;
      const action = entry.data.interactive?.action || (entry.data.behavior === 'driveable' ? 'drive' : 'none');
      if (action === 'none') continue;
      const d = entry.group.position.distanceTo(this.playerPos);
      if (d < bestDist) {
        bestDist = d;
        best = entry;
      }
    }
    return best;
  }

  private resolveHorizontalCollisions(pos: THREE.Vector3, radius: number): void {
    for (const col of this.scatterColliders) {
      const dx = pos.x - col.x;
      const dz = pos.z - col.z;
      const minD = radius + col.r;
      const distSq = dx * dx + dz * dz;
      if (distSq > 0.0001 && distSq < minD * minD) {
        const dist = Math.sqrt(distSq);
        const push = (minD - dist) / dist;
        pos.x += dx * push;
        pos.z += dz * push;
      }
    }
    for (const entry of this.entityEntries.values()) {
      if (entry.collected || entry.colliderRadius <= 0 || entry.data.id === this.drivingEntityId) continue;
      const action = entry.data.interactive?.action;
      if (action === 'collect' || action === 'teleport') continue;
      const ep = entry.group.position;
      const dx = pos.x - ep.x;
      const dz = pos.z - ep.z;
      const minD = radius + entry.colliderRadius;
      const distSq = dx * dx + dz * dz;
      if (distSq > 0.0001 && distSq < minD * minD) {
        const dist = Math.sqrt(distSq);
        const push = (minD - dist) / dist;
        pos.x += dx * push;
        pos.z += dz * push;
      }
    }
  }

  private updateGodMode(dt: number): void {
    if (this.godCamMode === 'orbit') {
      this.orbitControls.update();
      return;
    }

    _euler.set(this.lookPitch, this.lookYaw, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(_euler);

    const moveZ =
      (this.keys.KeyW || this.keys.ArrowUp ? 1 : 0) -
      (this.keys.KeyS || this.keys.ArrowDown ? 1 : 0) +
      this.joystickVec.y;
    const moveX =
      (this.keys.KeyD || this.keys.ArrowRight ? 1 : 0) -
      (this.keys.KeyA || this.keys.ArrowLeft ? 1 : 0) +
      this.joystickVec.x;
    const moveY =
      (this.keys.Space || this.keys.KeyE || this.touchActionState.flyUp ? 1 : 0) -
      (this.keys.KeyC || this.keys.KeyQ || this.touchActionState.flyDown ? 1 : 0);

    const boost = this.keys.ShiftLeft || this.keys.ShiftRight || this.touchActionState.sprint ? 2.6 : 1;
    const speed = this.flySpeed * boost * dt;

    this.camera.getWorldDirection(_forward);
    _right.crossVectors(_forward, this.camera.up).normalize();

    if (Math.abs(moveZ) > 0.01) this.camera.position.addScaledVector(_forward, moveZ * speed);
    if (Math.abs(moveX) > 0.01) this.camera.position.addScaledVector(_right, moveX * speed);
    if (Math.abs(moveY) > 0.01) this.camera.position.y += moveY * speed;

    const minY = groundHeightAt(this.camera.position.x, this.camera.position.z, this.world.terrain, this.world.flattenZones) + 1.1;
    if (this.camera.position.y < minY) {
      this.camera.position.y = minY;
    }
  }

  private updatePlayMode(dt: number, elapsed: number): void {
    this.playElapsed += dt;

    const moveFwd =
      (this.keys.KeyW || this.keys.ArrowUp ? 1 : 0) -
      (this.keys.KeyS || this.keys.ArrowDown ? 1 : 0) +
      this.joystickVec.y;
    const moveRight =
      (this.keys.KeyD || this.keys.ArrowRight ? 1 : 0) -
      (this.keys.KeyA || this.keys.ArrowLeft ? 1 : 0) +
      this.joystickVec.x;

    // Driving mode
    if (this.drivingEntityId && this.entityEntries.has(this.drivingEntityId)) {
      const veh = this.entityEntries.get(this.drivingEntityId)!;
      const isPlane = veh.data.kind === 'plane';
      const maxSpd = veh.data.speed || (isPlane ? 38 : 26);
      const accel = moveFwd * 24;
      this.vehicleSpeed = THREE.MathUtils.damp(this.vehicleSpeed, moveFwd !== 0 ? Math.sign(moveFwd) * maxSpd : 0, moveFwd !== 0 ? 1.8 : 2.5, dt);
      if (Math.abs(accel) > 0 && Math.abs(this.vehicleSpeed) < maxSpd) {
        this.vehicleSpeed += accel * dt * 0.25;
      }

      if (Math.abs(this.vehicleSpeed) > 0.3 || isPlane) {
        const steer = -moveRight * 1.9 * dt * (this.vehicleSpeed >= 0 ? 1 : -1);
        veh.group.rotation.y += steer;
      }

      const sinY = Math.sin(veh.group.rotation.y);
      const cosY = Math.cos(veh.group.rotation.y);
      veh.group.position.x -= sinY * this.vehicleSpeed * dt;
      veh.group.position.z -= cosY * this.vehicleSpeed * dt;

      const gy = groundHeightAt(veh.group.position.x, veh.group.position.z, this.world.terrain, this.world.flattenZones);
      if (isPlane) {
        const climb =
          (this.keys.Space || this.touchActionState.flyUp ? 1 : 0) -
          (this.keys.KeyC || this.touchActionState.flyDown ? 1 : 0);
        veh.group.position.y = Math.max(gy + 0.5, veh.group.position.y + climb * 14 * dt);
      } else if (veh.data.kind === 'boat' && this.world.terrain.waterLevel !== null) {
        veh.group.position.y = Math.max(gy, this.world.terrain.waterLevel + Math.sin(elapsed * 2) * 0.08);
      } else {
        veh.group.position.y = gy;
      }

      this.playerPos.copy(veh.group.position);

      const camDist = isPlane ? 13 : 9.5;
      const camHeight = isPlane ? 4.8 : 3.8;
      _vec3A.set(
        veh.group.position.x + Math.sin(veh.group.rotation.y + this.lookYaw * 0.3) * camDist,
        veh.group.position.y + camHeight,
        veh.group.position.z + Math.cos(veh.group.rotation.y + this.lookYaw * 0.3) * camDist,
      );
      this.camera.position.lerp(_vec3A, 1 - Math.exp(-7 * dt));
      _vec3B.set(veh.group.position.x, veh.group.position.y + 1.5, veh.group.position.z);
      this.camera.lookAt(_vec3B);
      return;
    }

    // On-foot player physics
    const wantSprint = (this.keys.ShiftLeft || this.keys.ShiftRight || this.touchActionState.sprint) && this.stamina > 2;
    const isMoving = Math.hypot(moveFwd, moveRight) > 0.08;
    if (wantSprint && isMoving) {
      this.stamina = Math.max(0, this.stamina - 22 * dt);
    } else {
      this.stamina = Math.min(100, this.stamina + 16 * dt);
    }

    const speed = wantSprint ? this.world.player.sprintSpeed : this.world.player.walkSpeed;
    const sinY = Math.sin(this.lookYaw);
    const cosY = Math.cos(this.lookYaw);
    _forward.set(-sinY, 0, -cosY).normalize();
    _right.set(cosY, 0, -sinY).normalize();

    _vec3A.set(0, 0, 0).addScaledVector(_forward, moveFwd).addScaledVector(_right, moveRight);
    if (_vec3A.lengthSq() > 1) _vec3A.normalize();

    this.playerPos.x += _vec3A.x * speed * dt;
    this.playerPos.z += _vec3A.z * speed * dt;

    this.resolveHorizontalCollisions(this.playerPos, 0.55);

    const wantJump = this.keys.Space || this.touchActionState.jump;
    if (wantJump && this.isGrounded) {
      this.playerVel.y = this.world.player.jumpForce;
      this.isGrounded = false;
      gameAudio.playJump();
    }

    this.playerVel.y -= this.world.player.gravity * dt;
    this.playerPos.y += this.playerVel.y * dt;

    const groundY = groundHeightAt(this.playerPos.x, this.playerPos.z, this.world.terrain, this.world.flattenZones);
    if (this.playerPos.y <= groundY) {
      this.playerPos.y = groundY;
      this.playerVel.y = 0;
      this.isGrounded = true;
    } else {
      this.isGrounded = false;
    }

    // Auto-collect coins on touch
    for (const entry of this.entityEntries.values()) {
      if (entry.collected) continue;
      if (entry.data.interactive?.action === 'collect' || entry.data.kind === 'coin') {
        if (entry.group.position.distanceTo(this.playerPos) < 2.1) {
          entry.collected = true;
          entry.group.visible = false;
          const pts = entry.data.interactive?.points ?? 10;
          this.score += pts;
          this.showToast(`+${pts} ${this.world.ui.hud.scoreLabel}`);
          gameAudio.playCollect();
        }
      }
    }

    if (isMoving && this.isGrounded && performance.now() - this.lastStepAudioAt > (wantSprint ? 260 : 400)) {
      this.lastStepAudioAt = performance.now();
      gameAudio.playStep();
    }

    // Avatar & camera
    if (this.world.player.cameraMode === 'tps') {
      this.playerAvatar.visible = this.world.player.showAvatar;
      this.playerAvatar.position.copy(this.playerPos);
      if (isMoving) {
        const targetRot = Math.atan2(-_vec3A.x, -_vec3A.z);
        this.playerAvatar.rotation.y = targetRot;
      }
      const dist = 5.4;
      const camX = this.playerPos.x + Math.sin(this.lookYaw) * Math.cos(this.lookPitch) * dist;
      const camY = this.playerPos.y + 2.1 - Math.sin(this.lookPitch) * dist * 0.75;
      const camZ = this.playerPos.z + Math.cos(this.lookYaw) * Math.cos(this.lookPitch) * dist;
      const safeCamY = Math.max(groundHeightAt(camX, camZ, this.world.terrain, this.world.flattenZones) + 0.8, camY);
      _vec3C.set(camX, safeCamY, camZ);
      this.camera.position.lerp(_vec3C, 1 - Math.exp(-12 * dt));
      _vec3B.set(this.playerPos.x, this.playerPos.y + 1.5, this.playerPos.z);
      this.camera.lookAt(_vec3B);
    } else {
      this.playerAvatar.visible = false;
      this.camera.position.set(this.playerPos.x, this.playerPos.y + 1.72, this.playerPos.z);
      _euler.set(this.lookPitch, this.lookYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);
    }
  }

  private updateEntitiesAndAtmosphere(dt: number, elapsed: number): void {
    // Sun shadow follows camera smoothly across massive 50+ hectare terrain
    const cx = this.camera.position.x;
    const cz = this.camera.position.z;
    const gy = groundHeightAt(cx, cz, this.world.terrain, this.world.flattenZones);
    const elevRad = THREE.MathUtils.degToRad(this.world.meta.sunElevation);
    this.sunLight.position.set(cx + 70, gy + Math.sin(elevRad) * 120, cz + Math.cos(elevRad) * 70);
    this.sunLight.target.position.set(cx, gy, cz);
    this.sunLight.target.updateMatrixWorld();

    this.skyDome.position.copy(this.camera.position);
    this.skyDome.rotation.y += dt * 0.002;

    if (this.weatherPoints) {
      this.weatherPoints.position.set(cx, 0, cz);
      const posAttr = this.weatherPoints.geometry.attributes.position as THREE.BufferAttribute;
      const fallSpeed = this.world.meta.weather === 'snow' ? 3.5 : 22;
      for (let i = 0; i < posAttr.count; i += 1) {
        let y = posAttr.getY(i) - fallSpeed * dt;
        if (y < 0) y = 45;
        posAttr.setY(i, y);
      }
      posAttr.needsUpdate = true;
    }

    for (const water of this.waterMeshes) {
      water.position.y = (this.world.terrain.waterLevel ?? -0.8) + Math.sin(elapsed * 1.4) * 0.05;
      const mat = water.material as THREE.MeshPhysicalMaterial;
      if (mat.bumpMap) {
        mat.bumpMap.offset.x += dt * 0.015;
        mat.bumpMap.offset.y += dt * 0.01;
      }
    }

    for (const coinMesh of this.animatedInstancedCoins) {
      for (let i = 0; i < Math.min(coinMesh.count, 300); i += 1) {
        coinMesh.getMatrixAt(i, _mat4);
        _mat4.decompose(_vec3A, _quat, _scaleVec);
        _euler.setFromQuaternion(_quat);
        _euler.y += dt * 2.2;
        _quat.setFromEuler(_euler);
        _mat4.compose(_vec3A, _quat, _scaleVec);
        coinMesh.setMatrixAt(i, _mat4);
      }
      coinMesh.instanceMatrix.needsUpdate = true;
    }

    for (const entry of this.entityEntries.values()) {
      if (entry.collected) continue;
      for (const anim of entry.animatedParts) {
        if (anim.mode === 'spin' || anim.mode === 'propeller') {
          anim.obj.rotation.y += dt * (anim.mode === 'propeller' ? 18 : 1.8);
        } else if (anim.mode === 'bob') {
          anim.obj.position.y += Math.sin(elapsed * 2.4) * 0.004;
        } else if (anim.mode === 'flame') {
          const s = 0.88 + Math.sin(elapsed * 14 + entry.group.position.x) * 0.16;
          anim.obj.scale.set(1, s, 1);
        }
      }

      if (this.runMode === 'play') {
        if (entry.data.behavior === 'patrol') {
          const spd = entry.data.speed || 2.4;
          const phase = elapsed * 0.6 + entry.group.position.z * 0.1;
          entry.group.position.x += Math.cos(phase) * spd * dt;
          entry.group.position.y = groundHeightAt(entry.group.position.x, entry.group.position.z, this.world.terrain, this.world.flattenZones);
          entry.group.rotation.y = Math.cos(phase) >= 0 ? -Math.PI / 2 : Math.PI / 2;
        } else if (entry.data.behavior === 'chase') {
          const dist = entry.group.position.distanceTo(this.playerPos);
          if (dist < 32 && dist > 1.4) {
            const spd = entry.data.speed || 4.2;
            _vec3A.subVectors(this.playerPos, entry.group.position);
            _vec3A.y = 0;
            _vec3A.normalize();
            entry.group.position.x += _vec3A.x * spd * dt;
            entry.group.position.z += _vec3A.z * spd * dt;
            entry.group.position.y = groundHeightAt(entry.group.position.x, entry.group.position.z, this.world.terrain, this.world.flattenZones);
            entry.group.rotation.y = Math.atan2(-_vec3A.x, -_vec3A.z);
          } else if (dist <= 1.5 && this.world.ui.hud.showHealth) {
            this.health = Math.max(0, this.health - 12 * dt);
          }
        }
      }
    }

    if (this.runMode === 'god' && this.selectedEntityId && this.entityEntries.has(this.selectedEntityId)) {
      const sel = this.entityEntries.get(this.selectedEntityId)!;
      this.selectionRing.visible = true;
      this.selectionRing.position.set(sel.group.position.x, sel.group.position.y + 0.12, sel.group.position.z);
      const rScale = Math.max(1.2, sel.colliderRadius * 0.9);
      this.selectionRing.scale.setScalar(rScale);
    } else {
      this.selectionRing.visible = false;
    }
  }

  private emitHudIfNeeded(): void {
    const now = performance.now();
    if (now - this.lastHudEmitAt < 90) return;
    this.lastHudEmitAt = now;

    const near = this.runMode === 'play' && !this.drivingEntityId ? this.findNearbyInteractive() : null;
    const driving = this.drivingEntityId ? this.entityEntries.get(this.drivingEntityId) : null;
    const activeToast = now < this.toastUntil ? this.toastText : null;
    if (!activeToast) this.toastText = null;

    this.camera.getWorldDirection(_forward);
    const headingDeg = Math.round(((Math.atan2(_forward.x, -_forward.z) * 180) / Math.PI + 360) % 360);

    const refPos = this.runMode === 'play' ? this.playerPos : this.camera.position;

    this.callbacks.onHudUpdate?.({
      score: this.score,
      health: Math.round(this.health),
      stamina: Math.round(this.stamina),
      elapsedSec: Math.floor(this.playElapsed),
      headingDeg,
      coords: [Math.round(refPos.x), Math.round(refPos.y), Math.round(refPos.z)],
      nearbyInteract: near
        ? {
            entityId: near.data.id,
            label:
              near.data.interactive?.label ||
              (near.data.behavior === 'driveable' ? `Naik ${near.data.name}` : `Interaksi ${near.data.name}`),
            action: near.data.interactive?.action || 'drive',
          }
        : null,
      drivingEntity: driving
        ? {
            id: driving.data.id,
            name: driving.data.name,
            speedKmh: Math.round(Math.abs(this.vehicleSpeed) * 3.6),
          }
        : null,
      dialogText: this.dialogText,
      toastText: activeToast,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;
    const dt = Math.min(this.clock.getDelta(), 0.08);
    const elapsed = this.clock.elapsedTime;

    if (this.runMode === 'god') {
      this.updateGodMode(dt);
      this.updateEntitiesAndAtmosphere(dt, elapsed);
    } else if (!this.paused) {
      this.updatePlayMode(dt, elapsed);
      this.updateEntitiesAndAtmosphere(dt, elapsed);
    }

    this.renderer.render(this.scene, this.camera);
    this.emitHudIfNeeded();

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private handleResize(): void {
    if (this.disposed) return;
    const w = Math.max(this.container.clientWidth, 320);
    const h = Math.max(this.container.clientHeight, 240);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.resizeObserver.disconnect();

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);

    this.orbitControls.dispose();
    this.clearGroup(this.terrainGroup);
    this.clearGroup(this.roadGroupRoot);
    this.clearGroup(this.scatterGroupRoot);
    this.clearGroup(this.entityGroupRoot);
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
