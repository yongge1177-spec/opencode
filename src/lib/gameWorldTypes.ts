import type { Horus3DPartSpec } from './horus3dScene';

export type SkyPreset = 'day' | 'sunset' | 'night' | 'fog' | 'overcast';
export type WeatherPreset = 'clear' | 'rain' | 'snow';
export type TerrainPreset = 'flat' | 'hills' | 'mountains' | 'island' | 'desert' | 'snow' | 'valley';

export type ScatterKind =
  | 'pine_tree'
  | 'oak_tree'
  | 'palm_tree'
  | 'rock'
  | 'bush'
  | 'grass'
  | 'street_lamp'
  | 'fence'
  | 'building'
  | 'coin'
  | 'flower';

export type EntityKind =
  | 'house'
  | 'tower'
  | 'car'
  | 'truck'
  | 'boat'
  | 'plane'
  | 'npc'
  | 'enemy'
  | 'coin'
  | 'chest'
  | 'portal'
  | 'campfire'
  | 'bridge'
  | 'road'
  | 'custom';

export type EntityBehavior = 'idle' | 'patrol' | 'chase' | 'spin' | 'bob' | 'driveable';
export type EntityInteractAction = 'none' | 'drive' | 'collect' | 'dialog' | 'teleport' | 'bounce' | 'heal';

export interface WorldTerrainConfig {
  sizeMeters: number;
  preset: TerrainPreset;
  amplitude: number;
  frequency: number;
  seed: number;
  waterLevel: number | null;
  river: {
    enabled: boolean;
    width: number;
    curveOffset: number;
  };
  groundColor: string;
  infiniteHorizon: boolean;
}

export interface WorldScatterGroup {
  id: string;
  kind: ScatterKind;
  count: number;
  areaRadius: number;
  center: [number, number];
  minScale: number;
  maxScale: number;
  color?: string;
  seed: number;
  avoidWater?: boolean;
}

export interface WorldEntity {
  id: string;
  name: string;
  kind: EntityKind;
  pos: [number, number, number];
  rot: [number, number, number];
  scale: [number, number, number];
  snapToGround: boolean;
  color: string;
  secondaryColor?: string;
  parts?: Horus3DPartSpec[];
  behavior?: EntityBehavior;
  speed?: number;
  interactive?: {
    action: EntityInteractAction;
    label?: string;
    dialogText?: string;
    points?: number;
    targetPos?: [number, number, number];
  };
}

export type ControlActionType =
  | 'jump'
  | 'sprint'
  | 'interact'
  | 'attack'
  | 'fly_up'
  | 'fly_down'
  | 'vehicle_exit'
  | 'horn'
  | 'camera_toggle'
  | 'custom';

export interface GameControlButton {
  id: string;
  label: string;
  action: ControlActionType;
  keyHint?: string;
  color?: string;
  customMessage?: string;
}

export interface GameControlsConfig {
  mobileMode: 'auto' | 'always' | 'off';
  joystick: {
    enabled: boolean;
    side: 'left' | 'right';
    size: number;
  };
  buttons: GameControlButton[];
}

export interface GameCustomWidget {
  id: string;
  label: string;
  value: string;
  position: 'top-left' | 'top-right' | 'bottom-center';
}

export interface GameUIConfig {
  mainMenu: {
    enabled: boolean;
    title: string;
    subtitle: string;
    playLabel: string;
    accentColor: string;
  };
  pauseMenu: {
    enabled: boolean;
  };
  hud: {
    showScore: boolean;
    scoreLabel: string;
    showHealth: boolean;
    maxHealth: number;
    showStamina: boolean;
    showTimer: boolean;
    showCompass: boolean;
    showCrosshair: boolean;
    customWidgets: GameCustomWidget[];
  };
  audioEnabled: boolean;
}

export interface GamePlayerConfig {
  spawnPos: [number, number, number];
  cameraMode: 'tps' | 'fps';
  walkSpeed: number;
  sprintSpeed: number;
  jumpForce: number;
  gravity: number;
  showAvatar: boolean;
}

export interface WorldRoadPath {
  id: string;
  points: [number, number][];
  width: number;
  sidewalks?: boolean;
  lamps?: boolean;
  color?: string;
}

export interface WorldFlattenZone {
  id: string;
  x: number;
  z: number;
  radius: number;
  blendRadius: number;
  elevation?: number | null;
}

export interface HorusGameWorld {
  version: number;
  meta: {
    title: string;
    skyPreset: SkyPreset;
    weather: WeatherPreset;
    fogDensity: number;
    sunElevation: number;
  };
  terrain: WorldTerrainConfig;
  roads: WorldRoadPath[];
  flattenZones: WorldFlattenZone[];
  scatterGroups: WorldScatterGroup[];
  entities: WorldEntity[];
  player: GamePlayerConfig;
  controls: GameControlsConfig;
  ui: GameUIConfig;
}

export type WorldPatchOp =
  | {
      op: 'set_terrain';
      hectares?: number;
      sizeMeters?: number;
      preset?: TerrainPreset;
      amplitude?: number;
      frequency?: number;
      seed?: number;
      waterLevel?: number | null;
      river?: Partial<WorldTerrainConfig['river']>;
      groundColor?: string;
      infiniteHorizon?: boolean;
    }
  | {
      op: 'set_sky';
      title?: string;
      skyPreset?: SkyPreset;
      weather?: WeatherPreset;
      fogDensity?: number;
      sunElevation?: number;
    }
  | {
      op: 'add_scatter';
      id?: string;
      kind: ScatterKind;
      count?: number;
      areaRadius?: number;
      center?: [number, number];
      minScale?: number;
      maxScale?: number;
      color?: string;
      seed?: number;
      avoidWater?: boolean;
    }
  | {
      op: 'remove_scatter';
      id?: string;
      kind?: ScatterKind;
    }
  | {
      op: 'spawn_entity';
      id?: string;
      name?: string;
      kind: EntityKind;
      pos?: [number, number, number];
      rot?: [number, number, number];
      scale?: [number, number, number];
      snapToGround?: boolean;
      color?: string;
      secondaryColor?: string;
      parts?: Horus3DPartSpec[];
      behavior?: EntityBehavior;
      speed?: number;
      interactive?: WorldEntity['interactive'];
    }
  | {
      op: 'update_entity';
      id: string;
      name?: string;
      pos?: [number, number, number];
      rot?: [number, number, number];
      scale?: [number, number, number];
      snapToGround?: boolean;
      color?: string;
      secondaryColor?: string;
      behavior?: EntityBehavior;
      speed?: number;
      interactive?: WorldEntity['interactive'];
    }
  | {
      op: 'remove_entity';
      id?: string;
      name?: string;
      kind?: EntityKind;
    }
  | {
      op: 'set_player';
      spawnPos?: [number, number, number];
      cameraMode?: 'tps' | 'fps';
      walkSpeed?: number;
      sprintSpeed?: number;
      jumpForce?: number;
      gravity?: number;
      showAvatar?: boolean;
    }
  | {
      op: 'set_controls';
      mobileMode?: 'auto' | 'always' | 'off';
      joystick?: Partial<GameControlsConfig['joystick']>;
      buttons?: GameControlButton[];
    }
  | {
      op: 'add_control_button';
      id?: string;
      label: string;
      action: ControlActionType;
      keyHint?: string;
      color?: string;
      customMessage?: string;
    }
  | {
      op: 'remove_control_button';
      id?: string;
      action?: ControlActionType;
      label?: string;
    }
  | {
      op: 'set_ui';
      mainMenu?: Partial<GameUIConfig['mainMenu']>;
      pauseMenu?: Partial<GameUIConfig['pauseMenu']>;
      hud?: Partial<GameUIConfig['hud']>;
      audioEnabled?: boolean;
    }
  | {
      op: 'add_road';
      id?: string;
      points: [number, number][];
      width?: number;
      sidewalks?: boolean;
      lamps?: boolean;
      color?: string;
    }
  | {
      op: 'remove_road';
      id?: string;
    }
  | {
      op: 'build_town';
      center?: [number, number];
      radius?: number;
      style?: 'village' | 'suburb' | 'city' | 'coastal';
      roadPattern?: 'grid' | 'cross' | 'boulevard' | 'ring';
      houseCount?: number;
      includeVehicles?: boolean;
      includeLamps?: boolean;
      includeTrees?: boolean;
      includePlaza?: boolean;
      clearExisting?: boolean;
      seed?: number;
    }
  | {
      op: 'clear_world';
    };

export function createDefaultGameWorld(): HorusGameWorld {
  return {
    version: 1,
    meta: {
      title: 'Horus 3D World',
      skyPreset: 'day',
      weather: 'clear',
      fogDensity: 0.0022,
      sunElevation: 42,
    },
    terrain: {
      sizeMeters: 0,
      preset: 'flat',
      amplitude: 0,
      frequency: 0.014,
      seed: 1337,
      waterLevel: null,
      river: {
        enabled: false,
        width: 14,
        curveOffset: 0,
      },
      groundColor: '#4c7c44',
      infiniteHorizon: false,
    },
    roads: [],
    flattenZones: [],
    scatterGroups: [],
    entities: [],
    player: {
      spawnPos: [0, 2, 12],
      cameraMode: 'tps',
      walkSpeed: 8.5,
      sprintSpeed: 15.5,
      jumpForce: 9.2,
      gravity: 24,
      showAvatar: true,
    },
    controls: {
      mobileMode: 'auto',
      joystick: {
        enabled: true,
        side: 'left',
        size: 112,
      },
      buttons: [
        { id: 'btn-jump', label: 'Lompat', action: 'jump', keyHint: 'Space', color: '#38bdf8' },
        { id: 'btn-sprint', label: 'Sprint', action: 'sprint', keyHint: 'Shift', color: '#f59e0b' },
        { id: 'btn-interact', label: 'Aksi', action: 'interact', keyHint: 'E', color: '#10b981' },
      ],
    },
    ui: {
      mainMenu: {
        enabled: false,
        title: 'Horus 3D World',
        subtitle: 'Jelajahi dunia 3D buatanmu',
        playLabel: 'Mulai Main',
        accentColor: '#f59e0b',
      },
      pauseMenu: {
        enabled: true,
      },
      hud: {
        showScore: false,
        scoreLabel: 'Skor',
        showHealth: false,
        maxHealth: 100,
        showStamina: true,
        showTimer: false,
        showCompass: false,
        showCrosshair: false,
        customWidgets: [],
      },
      audioEnabled: true,
    },
  };
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function toVec3(val: unknown, fallback: [number, number, number]): [number, number, number] {
  if (Array.isArray(val) && val.length >= 3) {
    const x = Number(val[0]);
    const y = Number(val[1]);
    const z = Number(val[2]);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return [x, y, z];
    }
  }
  return fallback;
}

function toVec2(val: unknown, fallback: [number, number]): [number, number] {
  if (Array.isArray(val) && val.length >= 2) {
    const x = Number(val[0]);
    const z = Number(val[1]);
    if (Number.isFinite(x) && Number.isFinite(z)) {
      return [x, z];
    }
  }
  return fallback;
}

function distToSegmentSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq <= 0.0001) return wx * wx + wz * wz;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  const cx = ax + vx * t;
  const cz = az + vz * t;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

export function minDistanceToRoads(x: number, z: number, roads: WorldRoadPath[]): { dist: number; halfWidth: number } {
  let bestDist = Infinity;
  let bestHalfW = 4;
  for (const road of roads) {
    const pts = road.points;
    const hw = (road.width || 8) * 0.5 + (road.sidewalks !== false ? 2.2 : 0.6);
    for (let i = 0; i < pts.length - 1; i += 1) {
      const d = Math.sqrt(distToSegmentSq(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
      const clearDist = d - hw;
      if (clearDist < bestDist) {
        bestDist = clearDist;
        bestHalfW = hw;
      }
    }
  }
  return { dist: bestDist, halfWidth: bestHalfW };
}

function isSpotClearForEntity(
  x: number,
  z: number,
  footprintRadius: number,
  roads: WorldRoadPath[],
  entities: WorldEntity[],
  ignoreRoadCheck: boolean,
): boolean {
  if (!ignoreRoadCheck && roads.length > 0) {
    const { dist } = minDistanceToRoads(x, z, roads);
    if (dist < footprintRadius + 0.8) return false;
  }
  for (const ent of entities) {
    if (ent.kind === 'road' || ent.kind === 'bridge' || ent.kind === 'coin') continue;
    const otherR = ent.kind === 'house' || ent.kind === 'tower' ? 5.8 : ent.kind === 'car' || ent.kind === 'truck' ? 2.8 : 2.2;
    const d = Math.hypot(x - ent.pos[0], z - ent.pos[2]);
    if (d < footprintRadius + otherR + 1.4) return false;
  }
  return true;
}

function findCleanPlacement(
  desiredX: number,
  desiredZ: number,
  footprintRadius: number,
  roads: WorldRoadPath[],
  entities: WorldEntity[],
  ignoreRoadCheck: boolean,
): [number, number] {
  if (isSpotClearForEntity(desiredX, desiredZ, footprintRadius, roads, entities, ignoreRoadCheck)) {
    return [desiredX, desiredZ];
  }
  for (let ring = 1; ring <= 14; ring += 1) {
    const r = ring * 4.5;
    const steps = 12 + ring * 2;
    for (let s = 0; s < steps; s += 1) {
      const ang = (s / steps) * Math.PI * 2;
      const cx = desiredX + Math.cos(ang) * r;
      const cz = desiredZ + Math.sin(ang) * r;
      if (isSpotClearForEntity(cx, cz, footprintRadius, roads, entities, ignoreRoadCheck)) {
        return [Number(cx.toFixed(2)), Number(cz.toFixed(2))];
      }
    }
  }
  return [desiredX, desiredZ];
}

function buildTownIntoWorld(
  next: HorusGameWorld,
  op: Extract<WorldPatchOp, { op: 'build_town' }>,
): void {
  if (op.clearExisting) {
    next.roads = [];
    next.flattenZones = [];
    next.entities = [];
    next.scatterGroups = [];
  }

  if (next.terrain.sizeMeters <= 0) {
    const fallbackR = clampNum(op.radius, 35, 600, 95);
    next.terrain.sizeMeters = Math.max(240, Math.round(fallbackR * 3));
    next.terrain.infiniteHorizon = true;
  }

  const center = toVec2(op.center, [0, 0]);
  const maxAllowedR = Math.max(45, next.terrain.sizeMeters * 0.42);
  const radius = clampNum(op.radius, 35, maxAllowedR, Math.min(95, maxAllowedR));
  const style = op.style || 'suburb';
  const pattern = op.roadPattern || (style === 'city' ? 'grid' : style === 'coastal' ? 'boulevard' : 'grid');
  const seed = Math.round(clampNum(op.seed, 1, 999999, 404));
  let s = seed % 2147483647;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  // Grade/flatten district terrain cleanly above water level
  const safeElevation =
    next.terrain.waterLevel !== null
      ? Math.max(next.terrain.waterLevel + 1.8, 0.5)
      : next.terrain.preset === 'flat'
        ? 0
        : 1.2;

  next.flattenZones.push({
    id: `zone-town-${Date.now().toString(36)}`,
    x: center[0],
    z: center[1],
    radius: radius + 10,
    blendRadius: Math.max(20, radius * 0.32),
    elevation: safeElevation,
  });

  const roadW = style === 'city' ? 10 : style === 'village' ? 7 : 8.5;
  const lamps = op.includeLamps !== false;
  const generatedRoads: WorldRoadPath[] = [];

  if (pattern === 'cross') {
    generatedRoads.push(
      { id: `road-ns-${seed}`, points: [[center[0], center[1] - radius], [center[0], center[1] + radius]], width: roadW, sidewalks: true, lamps },
      { id: `road-ew-${seed}`, points: [[center[0] - radius, center[1]], [center[0] + radius, center[1]]], width: roadW, sidewalks: true, lamps },
    );
  } else if (pattern === 'boulevard') {
    generatedRoads.push({
      id: `road-main-${seed}`,
      points: [
        [center[0] - radius, center[1]],
        [center[0], center[1]],
        [center[0] + radius, center[1]],
      ],
      width: roadW + 1.5,
      sidewalks: true,
      lamps,
    });
    const branches = Math.max(1, Math.floor(radius / 38));
    for (let i = -branches; i <= branches; i += 1) {
      if (i === 0 && op.includePlaza !== false) {
        generatedRoads.push({
          id: `road-branch-${i}-${seed}`,
          points: [[center[0], center[1] - radius * 0.85], [center[0], center[1] + radius * 0.85]],
          width: roadW - 0.5,
          sidewalks: true,
          lamps,
        });
      } else if (i !== 0) {
        const bx = center[0] + i * 38;
        if (Math.abs(bx - center[0]) < radius - 16) {
          generatedRoads.push({
            id: `road-branch-${i}-${seed}`,
            points: [[bx, center[1] - radius * 0.8], [bx, center[1] + radius * 0.8]],
            width: roadW - 1,
            sidewalks: true,
            lamps,
          });
        }
      }
    }
  } else if (pattern === 'ring') {
    const rr = radius * 0.72;
    const pts: [number, number][] = [];
    const sides = 12;
    for (let i = 0; i <= sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      pts.push([Number((center[0] + Math.cos(a) * rr).toFixed(1)), Number((center[1] + Math.sin(a) * rr).toFixed(1))]);
    }
    generatedRoads.push(
      { id: `road-ring-${seed}`, points: pts, width: roadW, sidewalks: true, lamps },
      { id: `road-ns-${seed}`, points: [[center[0], center[1] - radius], [center[0], center[1] + radius]], width: roadW, sidewalks: true, lamps },
      { id: `road-ew-${seed}`, points: [[center[0] - radius, center[1]], [center[0] + radius, center[1]]], width: roadW, sidewalks: true, lamps },
    );
  } else {
    // 'grid'
    const spacing = style === 'city' ? 44 : 42;
    const steps = Math.max(1, Math.floor((radius * 0.82) / spacing));
    for (let i = -steps; i <= steps; i += 1) {
      const offset = i * spacing;
      const halfSpan = Math.sqrt(Math.max(100, radius * radius - offset * offset)) * 0.92;
      generatedRoads.push({
        id: `road-v-${i}-${seed}`,
        points: [[center[0] + offset, center[1] - halfSpan], [center[0] + offset, center[1] + halfSpan]],
        width: i === 0 ? roadW + 1 : roadW,
        sidewalks: true,
        lamps,
      });
      generatedRoads.push({
        id: `road-h-${i}-${seed}`,
        points: [[center[0] - halfSpan, center[1] + offset], [center[0] + halfSpan, center[1] + offset]],
        width: i === 0 ? roadW + 1 : roadW,
        sidewalks: true,
        lamps,
      });
    }
  }

  next.roads.push(...generatedRoads);

  // Optional central plaza monument / campfire / fountain
  if (op.includePlaza !== false) {
    next.entities.push({
      id: `plaza-center-${seed}`,
      name: style === 'city' ? 'Menara Kota' : 'Tugu Alun-Alun',
      kind: 'tower',
      pos: [center[0], 0, center[1]],
      rot: [0, 0, 0],
      scale: style === 'city' ? [1.2, 1.35, 1.2] : [0.75, 0.75, 0.75],
      snapToGround: true,
      color: style === 'city' ? '#e2e8f0' : '#d6d3d1',
      secondaryColor: style === 'city' ? '#0284c7' : '#b45309',
    });
  }

  // Generate building lots cleanly along roadsides, facing each road, avoiding intersections & collisions
  const targetHouses = Math.round(clampNum(op.houseCount, 2, 48, style === 'city' ? 22 : 14));
  const wallPalettes =
    style === 'village'
      ? ['#f3ead8', '#e8dcc4', '#f5e6d3', '#dfd3c3']
      : style === 'coastal'
        ? ['#f8fafc', '#fef3c7', '#e0f2fe', '#f1f5f9']
        : ['#f5f0e6', '#e7dfd3', '#d6cfc4', '#cbd5e1', '#f3e8d8'];
  const roofPalettes =
    style === 'city'
      ? ['#1e293b', '#334155', '#475569', '#0f172a']
      : ['#9a3412', '#7c2d12', '#3f6212', '#334155', '#78350f'];

  const houseSetback = roadW * 0.5 + 7.2;
  const candidateLots: Array<{ x: number; z: number; yaw: number }> = [];

  for (const road of generatedRoads) {
    for (let i = 0; i < road.points.length - 1; i += 1) {
      const [ax, az] = road.points[i];
      const [bx, bz] = road.points[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 18) continue;
      const tx = dx / len;
      const tz = dz / len;
      const nx = -tz;
      const nz = tx;

      const lotStride = style === 'city' ? 16 : 15;
      for (let d = 14; d <= len - 14; d += lotStride) {
        const px = ax + tx * d;
        const pz = az + tz * d;
        for (const side of [-1, 1]) {
          const lx = px + nx * houseSetback * side;
          const lz = pz + nz * houseSetback * side;
          // Face toward the road
          const faceX = -nx * side;
          const faceZ = -nz * side;
          const yaw = Math.atan2(faceX, faceZ);
          candidateLots.push({ x: Number(lx.toFixed(2)), z: Number(lz.toFixed(2)), yaw: Number(yaw.toFixed(3)) });
        }
      }
    }
  }

  // Deterministic shuffle of candidate lots for natural variety
  for (let i = candidateLots.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = candidateLots[i];
    candidateLots[i] = candidateLots[j];
    candidateLots[j] = tmp;
  }

  let placedHouses = 0;
  for (const lot of candidateLots) {
    if (placedHouses >= targetHouses) break;
    if (Math.hypot(lot.x - center[0], lot.z - center[1]) > radius + 6) continue;
    const clear = isSpotClearForEntity(lot.x, lot.z, 5.4, next.roads, next.entities, false);
    if (!clear) continue;

    const wallCol = wallPalettes[placedHouses % wallPalettes.length];
    const roofCol = roofPalettes[(placedHouses + 1) % roofPalettes.length];
    const scaleXZ = style === 'city' ? 1.12 + rand() * 0.25 : 0.92 + rand() * 0.22;
    const scaleY = style === 'city' ? 1.45 + rand() * 1.4 : 0.95 + rand() * 0.25;

    next.entities.push({
      id: `town-house-${seed}-${placedHouses + 1}`,
      name: style === 'city' ? `Gedung ${placedHouses + 1}` : `Rumah ${placedHouses + 1}`,
      kind: 'house',
      pos: [lot.x, 0, lot.z],
      rot: [0, lot.yaw, 0],
      scale: [Number(scaleXZ.toFixed(2)), Number(scaleY.toFixed(2)), Number(scaleXZ.toFixed(2))],
      snapToGround: true,
      color: wallCol,
      secondaryColor: roofCol,
    });
    placedHouses += 1;
  }

  // Place driveable cars cleanly along main road shoulders
  if (op.includeVehicles !== false && generatedRoads.length > 0) {
    const carColors = ['#dc2626', '#2563eb', '#eab308', '#f8fafc', '#059669'];
    let carsPlaced = 0;
    for (let rIdx = 0; rIdx < generatedRoads.length && carsPlaced < 3; rIdx += 1) {
      const road = generatedRoads[rIdx];
      if (road.points.length < 2) continue;
      const [ax, az] = road.points[0];
      const [bx, bz] = road.points[1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 24) continue;
      const tx = dx / len;
      const tz = dz / len;
      const nx = -tz;
      const nz = tx;
      const distAlong = len * (0.28 + carsPlaced * 0.22);
      const laneOffset = (road.width * 0.26) * (carsPlaced % 2 === 0 ? 1 : -1);
      const cx = ax + tx * distAlong + nx * laneOffset;
      const cz = az + tz * distAlong + nz * laneOffset;
      const yaw = Math.atan2(-tx, -tz);
      next.entities.push({
        id: `town-car-${seed}-${carsPlaced + 1}`,
        name: carsPlaced === 2 ? 'Truk Kota' : `Mobil ${carsPlaced + 1}`,
        kind: carsPlaced === 2 ? 'truck' : 'car',
        pos: [Number(cx.toFixed(2)), 0, Number(cz.toFixed(2))],
        rot: [0, Number(yaw.toFixed(3)), 0],
        scale: [1, 1, 1],
        snapToGround: true,
        color: carColors[carsPlaced % carColors.length],
        behavior: 'driveable',
        speed: 28,
        interactive: { action: 'drive', label: 'Kendarai' },
      });
      carsPlaced += 1;
    }
  }

  // Add lush trees/bushes around the town (engine automatically excludes roads & houses)
  if (op.includeTrees !== false) {
    next.scatterGroups.push(
      {
        id: `town-trees-${seed}`,
        kind: style === 'coastal' ? 'palm_tree' : 'oak_tree',
        count: Math.round(Math.min(180, radius * 1.1)),
        areaRadius: radius * 1.15,
        center: [center[0], center[1]],
        minScale: 0.85,
        maxScale: 1.35,
        seed: seed + 17,
        avoidWater: true,
      },
      {
        id: `town-bushes-${seed}`,
        kind: 'bush',
        count: Math.round(Math.min(140, radius * 0.9)),
        areaRadius: radius * 1.05,
        center: [center[0], center[1]],
        minScale: 0.75,
        maxScale: 1.25,
        seed: seed + 53,
        avoidWater: true,
      },
    );
  }
}

export function applyWorldPatches(base: HorusGameWorld, rawOps: WorldPatchOp[]): HorusGameWorld {
  let next: HorusGameWorld = {
    ...base,
    version: base.version + 1,
    meta: { ...base.meta },
    terrain: { ...base.terrain, river: { ...base.terrain.river } },
    roads: (base.roads || []).map((r) => ({ ...r, points: r.points.map((p) => [...p] as [number, number]) })),
    flattenZones: (base.flattenZones || []).map((z) => ({ ...z })),
    scatterGroups: base.scatterGroups.map((s) => ({ ...s, center: [...s.center] as [number, number] })),
    entities: base.entities.map((e) => ({
      ...e,
      pos: [...e.pos] as [number, number, number],
      rot: [...e.rot] as [number, number, number],
      scale: [...e.scale] as [number, number, number],
      interactive: e.interactive ? { ...e.interactive } : undefined,
    })),
    player: { ...base.player, spawnPos: [...base.player.spawnPos] as [number, number, number] },
    controls: {
      ...base.controls,
      joystick: { ...base.controls.joystick },
      buttons: base.controls.buttons.map((b) => ({ ...b })),
    },
    ui: {
      ...base.ui,
      mainMenu: { ...base.ui.mainMenu },
      pauseMenu: { ...base.ui.pauseMenu },
      hud: {
        ...base.ui.hud,
        customWidgets: [...base.ui.hud.customWidgets],
      },
    },
  };

  for (const op of rawOps) {
    if (!op || typeof op !== 'object') continue;
    switch (op.op) {
      case 'clear_world': {
        next = {
          ...createDefaultGameWorld(),
          version: next.version + 1,
        };
        break;
      }
      case 'set_terrain': {
        const wasEmpty = next.terrain.sizeMeters <= 0;
        let sizeMeters = wasEmpty ? 240 : next.terrain.sizeMeters;
        if (typeof op.hectares === 'number' && Number.isFinite(op.hectares) && op.hectares > 0) {
          sizeMeters = Math.round(Math.sqrt(clampNum(op.hectares, 0.04, 2500, 1) * 10000));
        } else if (typeof op.sizeMeters === 'number' && Number.isFinite(op.sizeMeters)) {
          sizeMeters = op.sizeMeters <= 0 ? 0 : Math.round(clampNum(op.sizeMeters, 30, 5000, sizeMeters));
        }
        const nextPreset = op.preset || next.terrain.preset;
        const defaultAmp = wasEmpty && op.amplitude === undefined && nextPreset !== 'flat' ? 6 : next.terrain.amplitude;
        next.terrain = {
          ...next.terrain,
          sizeMeters,
          preset: nextPreset,
          amplitude:
            op.amplitude !== undefined ? clampNum(op.amplitude, 0, 120, next.terrain.amplitude) : defaultAmp,
          frequency:
            op.frequency !== undefined
              ? clampNum(op.frequency, 0.001, 0.2, next.terrain.frequency)
              : next.terrain.frequency,
          seed: op.seed !== undefined ? Math.round(clampNum(op.seed, 1, 999999, next.terrain.seed)) : next.terrain.seed,
          waterLevel: op.waterLevel !== undefined ? op.waterLevel : next.terrain.waterLevel,
          river: op.river ? { ...next.terrain.river, ...op.river } : next.terrain.river,
          groundColor: typeof op.groundColor === 'string' ? op.groundColor : next.terrain.groundColor,
          infiniteHorizon:
            typeof op.infiniteHorizon === 'boolean'
              ? op.infiniteHorizon
              : sizeMeters <= 0
                ? false
                : wasEmpty
                  ? true
                  : next.terrain.infiniteHorizon,
        };
        break;
      }
      case 'set_sky': {
        next.meta = {
          ...next.meta,
          title: typeof op.title === 'string' && op.title.trim() ? op.title.trim() : next.meta.title,
          skyPreset: op.skyPreset || next.meta.skyPreset,
          weather: op.weather || next.meta.weather,
          fogDensity:
            op.fogDensity !== undefined ? clampNum(op.fogDensity, 0, 0.05, next.meta.fogDensity) : next.meta.fogDensity,
          sunElevation:
            op.sunElevation !== undefined
              ? clampNum(op.sunElevation, 2, 88, next.meta.sunElevation)
              : next.meta.sunElevation,
        };
        break;
      }
      case 'add_scatter': {
        const id =
          (typeof op.id === 'string' && op.id.trim()) ||
          `scatter-${op.kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const defaultRadius = Math.max(25, Math.min((next.terrain.sizeMeters || 240) * 0.45, 420));
        const item: WorldScatterGroup = {
          id,
          kind: op.kind,
          count: Math.round(clampNum(op.count, 1, 4000, 120)),
          areaRadius: clampNum(op.areaRadius, 8, 2500, defaultRadius),
          center: toVec2(op.center, [0, 0]),
          minScale: clampNum(op.minScale, 0.25, 8, 0.85),
          maxScale: clampNum(op.maxScale, 0.3, 10, 1.35),
          color: typeof op.color === 'string' ? op.color : undefined,
          seed:
            op.seed !== undefined
              ? Math.round(clampNum(op.seed, 1, 999999, 100))
              : Math.floor(Math.random() * 90000) + 1000,
          avoidWater: op.avoidWater !== false,
        };
        const existingIdx = next.scatterGroups.findIndex((s) => s.id === id);
        if (existingIdx >= 0) next.scatterGroups[existingIdx] = item;
        else next.scatterGroups.push(item);
        break;
      }
      case 'remove_scatter': {
        next.scatterGroups = next.scatterGroups.filter((s) => {
          if (op.id && s.id === op.id) return false;
          if (op.kind && s.kind === op.kind) return false;
          return true;
        });
        break;
      }
      case 'spawn_entity': {
        const id =
          (typeof op.id === 'string' && op.id.trim()) ||
          `ent-${op.kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        const rawPos = toVec3(op.pos, [0, 0, 0]);
        const isVehicle = op.kind === 'car' || op.kind === 'truck' || op.kind === 'boat' || op.kind === 'plane';
        const isStaticStruct = op.kind === 'house' || op.kind === 'tower' || op.kind === 'chest' || op.kind === 'portal';
        let finalPos = rawPos;
        if ((isStaticStruct || isVehicle) && !op.id) {
          const fpRadius = op.kind === 'house' ? 5.2 : op.kind === 'tower' ? 3.8 : 2.6;
          const [cx, cz] = findCleanPlacement(
            rawPos[0],
            rawPos[2],
            fpRadius,
            next.roads,
            next.entities,
            isVehicle,
          );
          finalPos = [cx, rawPos[1], cz];
        }
        const entity: WorldEntity = {
          id,
          name: (typeof op.name === 'string' && op.name.trim()) || op.kind,
          kind: op.kind,
          pos: finalPos,
          rot: toVec3(op.rot, [0, 0, 0]),
          scale: toVec3(op.scale, [1, 1, 1]),
          snapToGround: op.snapToGround !== false,
          color: typeof op.color === 'string' ? op.color : '#f1ede4',
          secondaryColor: typeof op.secondaryColor === 'string' ? op.secondaryColor : undefined,
          parts: Array.isArray(op.parts) ? op.parts : undefined,
          behavior: op.behavior,
          speed: op.speed !== undefined ? clampNum(op.speed, 0.5, 80, 12) : undefined,
          interactive: op.interactive,
        };
        const existingIdx = next.entities.findIndex((e) => e.id === id);
        if (existingIdx >= 0) next.entities[existingIdx] = entity;
        else next.entities.push(entity);
        break;
      }
      case 'update_entity': {
        const target = next.entities.find((e) => e.id === op.id);
        if (target) {
          if (op.name) target.name = op.name;
          if (op.pos) target.pos = toVec3(op.pos, target.pos);
          if (op.rot) target.rot = toVec3(op.rot, target.rot);
          if (op.scale) target.scale = toVec3(op.scale, target.scale);
          if (typeof op.snapToGround === 'boolean') target.snapToGround = op.snapToGround;
          if (op.color) target.color = op.color;
          if (op.secondaryColor) target.secondaryColor = op.secondaryColor;
          if (op.behavior) target.behavior = op.behavior;
          if (op.speed !== undefined) target.speed = clampNum(op.speed, 0.5, 80, target.speed || 12);
          if (op.interactive) target.interactive = { ...target.interactive, ...op.interactive };
        }
        break;
      }
      case 'remove_entity': {
        next.entities = next.entities.filter((e) => {
          if (op.id && e.id === op.id) return false;
          if (op.name && e.name.toLowerCase() === op.name.toLowerCase()) return false;
          if (op.kind && e.kind === op.kind) return false;
          return true;
        });
        break;
      }
      case 'set_player': {
        next.player = {
          ...next.player,
          spawnPos: op.spawnPos ? toVec3(op.spawnPos, next.player.spawnPos) : next.player.spawnPos,
          cameraMode: op.cameraMode || next.player.cameraMode,
          walkSpeed:
            op.walkSpeed !== undefined ? clampNum(op.walkSpeed, 2, 40, next.player.walkSpeed) : next.player.walkSpeed,
          sprintSpeed:
            op.sprintSpeed !== undefined
              ? clampNum(op.sprintSpeed, 4, 80, next.player.sprintSpeed)
              : next.player.sprintSpeed,
          jumpForce:
            op.jumpForce !== undefined ? clampNum(op.jumpForce, 2, 40, next.player.jumpForce) : next.player.jumpForce,
          gravity: op.gravity !== undefined ? clampNum(op.gravity, 2, 60, next.player.gravity) : next.player.gravity,
          showAvatar: typeof op.showAvatar === 'boolean' ? op.showAvatar : next.player.showAvatar,
        };
        break;
      }
      case 'set_controls': {
        next.controls = {
          mobileMode: op.mobileMode || next.controls.mobileMode,
          joystick: op.joystick ? { ...next.controls.joystick, ...op.joystick } : next.controls.joystick,
          buttons: Array.isArray(op.buttons) ? op.buttons : next.controls.buttons,
        };
        break;
      }
      case 'add_control_button': {
        const id =
          (typeof op.id === 'string' && op.id.trim()) ||
          `btn-${op.action}-${Date.now().toString(36).slice(-4)}`;
        const btn: GameControlButton = {
          id,
          label: op.label || 'Aksi',
          action: op.action || 'custom',
          keyHint: op.keyHint,
          color: op.color,
          customMessage: op.customMessage,
        };
        const idx = next.controls.buttons.findIndex((b) => b.id === id);
        if (idx >= 0) next.controls.buttons[idx] = btn;
        else next.controls.buttons.push(btn);
        break;
      }
      case 'remove_control_button': {
        next.controls.buttons = next.controls.buttons.filter((b) => {
          if (op.id && b.id === op.id) return false;
          if (op.action && b.action === op.action) return false;
          if (op.label && b.label.toLowerCase() === op.label.toLowerCase()) return false;
          return true;
        });
        break;
      }
      case 'set_ui': {
        next.ui = {
          mainMenu: op.mainMenu ? { ...next.ui.mainMenu, ...op.mainMenu } : next.ui.mainMenu,
          pauseMenu: op.pauseMenu ? { ...next.ui.pauseMenu, ...op.pauseMenu } : next.ui.pauseMenu,
          hud: op.hud
            ? {
                ...next.ui.hud,
                ...op.hud,
                customWidgets: Array.isArray(op.hud.customWidgets)
                  ? op.hud.customWidgets
                  : next.ui.hud.customWidgets,
              }
            : next.ui.hud,
          audioEnabled: typeof op.audioEnabled === 'boolean' ? op.audioEnabled : next.ui.audioEnabled,
        };
        break;
      }
      case 'add_road': {
        if (Array.isArray(op.points) && op.points.length >= 2) {
          const pts = op.points.map((p) => toVec2(p, [0, 0]));
          const id =
            (typeof op.id === 'string' && op.id.trim()) ||
            `road-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          const road: WorldRoadPath = {
            id,
            points: pts,
            width: clampNum(op.width, 3, 24, 8.5),
            sidewalks: op.sidewalks !== false,
            lamps: op.lamps !== false,
            color: typeof op.color === 'string' ? op.color : undefined,
          };
          const idx = next.roads.findIndex((r) => r.id === id);
          if (idx >= 0) next.roads[idx] = road;
          else next.roads.push(road);
        }
        break;
      }
      case 'remove_road': {
        next.roads = next.roads.filter((r) => (op.id ? r.id !== op.id : false));
        break;
      }
      case 'build_town': {
        buildTownIntoWorld(next, op);
        break;
      }
    }
  }

  return next;
}

export interface ParsedWorldBlock {
  blockKey: string;
  ops: WorldPatchOp[];
}

export function extractWorldPatchBlocks(text: string): ParsedWorldBlock[] {
  if (!text) return [];
  const results: ParsedWorldBlock[] = [];

  const worldRe = /```horus-world\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = worldRe.exec(text)) !== null) {
    const raw = (match[1] || '').trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const ops: WorldPatchOp[] = Array.isArray(parsed)
        ? (parsed as WorldPatchOp[])
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { ops?: unknown[] }).ops)
          ? ((parsed as { ops: WorldPatchOp[] }).ops)
          : parsed && typeof parsed === 'object' && 'op' in parsed
            ? [parsed as WorldPatchOp]
            : [];
      if (ops.length > 0) {
        results.push({ blockKey: raw, ops });
      }
    } catch {
      // ignore invalid partial JSON during streaming
    }
  }

  // Backward compatibility if model emits a ```horus-3d block: spawn as custom entity
  const threeRe = /```horus-3d\s*([\s\S]*?)```/gi;
  while ((match = threeRe.exec(text)) !== null) {
    const raw = (match[1] || '').trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as { title?: string; parts?: Horus3DPartSpec[] };
      if (parsed && Array.isArray(parsed.parts) && parsed.parts.length > 0) {
        results.push({
          blockKey: `3d:${raw}`,
          ops: [
            {
              op: 'spawn_entity',
              name: parsed.title || 'Custom 3D Object',
              kind: 'custom',
              pos: [0, 0, -6],
              snapToGround: true,
              parts: parsed.parts,
            },
          ],
        });
      }
    } catch {
      // ignore invalid JSON
    }
  }

  return results;
}
