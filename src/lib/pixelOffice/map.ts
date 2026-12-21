import type { AgentRoleId } from './sprites';

export const TILE_SIZE = 16;
export const MAP_COLS = 24; // 384px virtual width
export const MAP_ROWS = 17; // 272px virtual height
export const CANVAS_W = MAP_COLS * TILE_SIZE;
export const CANVAS_H = MAP_ROWS * TILE_SIZE;

export type RoomId = 'boss' | 'design' | 'dev' | 'research' | 'lounge' | 'server';

export interface RoomDef {
  id: RoomId;
  title: string;
  x: number; // tile x
  y: number; // tile y
  w: number; // tile width
  h: number; // tile height
  floorType: 'mahogany' | 'birch' | 'slate' | 'cream' | 'checker' | 'grid';
  rug?: { x: number; y: number; w: number; h: number; color: string; border: string };
}

export interface FurnitureDef {
  id: string;
  kind:
    | 'boss_desk'
    | 'design_desk'
    | 'dev_desk'
    | 'research_desk'
    | 'server_rack'
    | 'sofa'
    | 'coffee_machine'
    | 'water_cooler'
    | 'aquarium'
    | 'arcade'
    | 'plant'
    | 'beanbag'
    | 'bookshelf'
    | 'duck_table'
    | 'cat_bed'
    | 'whiteboard';
  tx: number;
  ty: number;
  w: number; // tiles
  h: number; // tiles
  solid: boolean;
  label?: string;
}

export interface GridPoint {
  tx: number;
  ty: number;
}

export const OFFICE_ROOMS: RoomDef[] = [
  {
    id: 'boss',
    title: 'Ruang Bos',
    x: 1,
    y: 1,
    w: 7,
    h: 7,
    floorType: 'mahogany',
    rug: { x: 2, y: 4, w: 5, h: 3, color: '#991B1B', border: '#F59E0B' },
  },
  {
    id: 'design',
    title: 'Studio Desain',
    x: 9,
    y: 1,
    w: 7,
    h: 7,
    floorType: 'birch',
    rug: { x: 10, y: 5, w: 4, h: 2, color: '#FCE7F3', border: '#F472B6' },
  },
  {
    id: 'dev',
    title: 'Ruang Dev',
    x: 17,
    y: 1,
    w: 6,
    h: 7,
    floorType: 'slate',
  },
  {
    id: 'research',
    title: 'Ruang Riset',
    x: 1,
    y: 9,
    w: 7,
    h: 7,
    floorType: 'cream',
    rug: { x: 2, y: 12, w: 4, h: 3, color: '#EDE9FE', border: '#A78BFA' },
  },
  {
    id: 'lounge',
    title: 'Pantry & Tidur',
    x: 9,
    y: 9,
    w: 7,
    h: 7,
    floorType: 'checker',
    rug: { x: 10, y: 11, w: 4, h: 3, color: '#FEF3C7', border: '#F59E0B' },
  },
  {
    id: 'server',
    title: 'Ruang Server & QA',
    x: 17,
    y: 9,
    w: 6,
    h: 7,
    floorType: 'grid',
  },
];

export const OFFICE_FURNITURE: FurnitureDef[] = [
  // Ruang Bos (1..7, 1..7)
  { id: 'boss-desk', kind: 'boss_desk', tx: 3, ty: 2, w: 3, h: 2, solid: true, label: 'Meja Bos' },
  { id: 'boss-whiteboard', kind: 'whiteboard', tx: 1, ty: 1, w: 2, h: 1, solid: true },
  { id: 'boss-plant', kind: 'plant', tx: 7, ty: 2, w: 1, h: 1, solid: true },
  { id: 'cat-bed', kind: 'cat_bed', tx: 6, ty: 6, w: 1, h: 1, solid: false, label: 'Mochi si Kucing Kantor' },

  // Studio Desain (9..15, 1..7)
  { id: 'design-desk', kind: 'design_desk', tx: 11, ty: 2, w: 3, h: 2, solid: true, label: 'Meja Gambar & UI' },
  { id: 'design-beanbag', kind: 'beanbag', tx: 14, ty: 6, w: 1, h: 1, solid: false, label: 'Beanbag Desain' },
  { id: 'design-plant', kind: 'plant', tx: 9, ty: 2, w: 1, h: 1, solid: true },

  // Ruang Dev (17..22, 1..7)
  { id: 'dev-desk', kind: 'dev_desk', tx: 18, ty: 2, w: 3, h: 2, solid: true, label: 'Workstation Triple Monitor' },
  { id: 'dev-plant', kind: 'plant', tx: 22, ty: 2, w: 1, h: 1, solid: true },

  // Ruang Riset (1..7, 9..15)
  { id: 'research-desk', kind: 'research_desk', tx: 3, ty: 10, w: 3, h: 2, solid: true, label: 'Meja Riset & Dokumen' },
  { id: 'research-books', kind: 'bookshelf', tx: 1, ty: 10, w: 1, h: 2, solid: true },

  // Pantry & Tidur (9..15, 9..15)
  { id: 'lounge-coffee', kind: 'coffee_machine', tx: 9, ty: 10, w: 1, h: 1, solid: true, label: 'Mesin Kopi Espresso' },
  { id: 'lounge-cooler', kind: 'water_cooler', tx: 10, ty: 10, w: 1, h: 1, solid: true, label: 'Dispenser Air' },
  { id: 'lounge-aquarium', kind: 'aquarium', tx: 12, ty: 10, w: 2, h: 1, solid: true, label: 'Akuarium Ikan Mas' },
  { id: 'lounge-arcade', kind: 'arcade', tx: 15, ty: 10, w: 1, h: 2, solid: true, label: 'Mesin Arcade Retro' },
  { id: 'lounge-sofa', kind: 'sofa', tx: 11, ty: 13, w: 3, h: 1, solid: false, label: 'Sofa Tidur Siang' },
  { id: 'lounge-plant', kind: 'plant', tx: 9, ty: 15, w: 1, h: 1, solid: true },

  // Ruang Server & QA (17..22, 9..15)
  { id: 'server-rack-1', kind: 'server_rack', tx: 21, ty: 10, w: 1, h: 2, solid: true, label: 'Rak Server Utama' },
  { id: 'server-rack-2', kind: 'server_rack', tx: 22, ty: 10, w: 1, h: 2, solid: true, label: 'Rak Server Backup' },
  { id: 'qa-desk', kind: 'duck_table', tx: 18, ty: 11, w: 2, h: 2, solid: true, label: 'Meja QA & Bebek Karet' },
];

export const ROLE_DESK_SEATS: Record<AgentRoleId, GridPoint> = {
  boss: { tx: 4, ty: 4 },
  designer: { tx: 12, ty: 4 },
  dev: { tx: 19, ty: 4 },
  research: { tx: 4, ty: 12 },
  qa: { tx: 18, ty: 13 },
};

export const ROLE_NAP_SPOTS: Record<AgentRoleId, GridPoint> = {
  boss: { tx: 4, ty: 4 }, // Bos ketiduran di kursi direktur
  designer: { tx: 14, ty: 6 }, // Rara tidur di beanbag studio
  dev: { tx: 19, ty: 4 }, // Bima tertidur di atas keyboard
  research: { tx: 11, ty: 13 }, // Mina tidur di sofa ruang santai
  qa: { tx: 13, ty: 13 }, // Koko tidur di ujung sofa ruang santai
};

export const COFFEE_STAND_POINT: GridPoint = { tx: 9, ty: 11 };
export const AQUARIUM_STAND_POINT: GridPoint = { tx: 13, ty: 11 };
export const ARCADE_STAND_POINT: GridPoint = { tx: 14, ty: 11 };
export const CAT_SLEEP_POINT: GridPoint = { tx: 6, ty: 6 };
export const CAT_PATROL_POINTS: GridPoint[] = [
  { tx: 6, ty: 6 },
  { tx: 5, ty: 8 },
  { tx: 12, ty: 8 },
  { tx: 12, ty: 12 },
  { tx: 16, ty: 6 },
  { tx: 19, ty: 8 },
  { tx: 19, ty: 6 },
];

// Build walkable grid once: false = blocked wall/furniture, true = walkable
function buildWalkableGrid(): boolean[][] {
  const grid: boolean[][] = Array.from({ length: MAP_ROWS }, () =>
    Array.from({ length: MAP_COLS }, () => true),
  );

  // Outer perimeter walls
  for (let x = 0; x < MAP_COLS; x += 1) {
    grid[0][x] = false;
    grid[MAP_ROWS - 1][x] = false;
  }
  for (let y = 0; y < MAP_ROWS; y += 1) {
    grid[y][0] = false;
    grid[y][MAP_COLS - 1] = false;
  }

  // Interior walls separating top & bottom rows (row 8 is horizontal hallway!)
  // Wait: leave row 8 completely open as main corridor, and doorways on cols 8 and 16!
  // Col 8 separates Boss/Research from Design/Lounge; Col 16 separates Design/Lounge from Dev/Server.
  for (let y = 1; y <= 7; y += 1) {
    if (y !== 5 && y !== 6) {
      grid[y][8] = false;
      grid[y][16] = false;
    }
  }
  for (let y = 9; y <= 15; y += 1) {
    if (y !== 13 && y !== 14) {
      grid[y][8] = false;
      grid[y][16] = false;
    }
  }

  // Horizontal divider walls at y=8 except wide doorways into every room!
  for (let x = 1; x < MAP_COLS - 1; x += 1) {
    const isDoorway =
      x === 4 || x === 5 || x === 12 || x === 13 || x === 19 || x === 20;
    if (!isDoorway) {
      grid[8][x] = false;
    }
  }

  // Solid furniture
  for (const f of OFFICE_FURNITURE) {
    if (!f.solid) continue;
    for (let dy = 0; dy < f.h; dy += 1) {
      for (let dx = 0; dx < f.w; dx += 1) {
        const gx = f.tx + dx;
        const gy = f.ty + dy;
        if (gy >= 0 && gy < MAP_ROWS && gx >= 0 && gx < MAP_COLS) {
          grid[gy][gx] = false;
        }
      }
    }
  }

  return grid;
}

export const WALKABLE_GRID = buildWalkableGrid();

export function findTilePath(from: GridPoint, to: GridPoint): GridPoint[] {
  const start: GridPoint = {
    tx: Math.max(1, Math.min(MAP_COLS - 2, Math.round(from.tx))),
    ty: Math.max(1, Math.min(MAP_ROWS - 2, Math.round(from.ty))),
  };
  const goal: GridPoint = {
    tx: Math.max(1, Math.min(MAP_COLS - 2, Math.round(to.tx))),
    ty: Math.max(1, Math.min(MAP_ROWS - 2, Math.round(to.ty))),
  };

  if (start.tx === goal.tx && start.ty === goal.ty) return [];
  if (!WALKABLE_GRID[goal.ty]?.[goal.tx]) return [];

  const queue: GridPoint[] = [start];
  const cameFrom = new Map<string, GridPoint | null>();
  const key = (p: GridPoint) => `${p.tx},${p.ty}`;
  cameFrom.set(key(start), null);

  const dirs = [
    { dx: 1, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: 0, dy: -1 },
  ];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (curr.tx === goal.tx && curr.ty === goal.ty) {
      const path: GridPoint[] = [];
      let step: GridPoint | null = curr;
      while (step && !(step.tx === start.tx && step.ty === start.ty)) {
        path.unshift(step);
        step = cameFrom.get(key(step)) || null;
      }
      return path;
    }

    for (const d of dirs) {
      const nx = curr.tx + d.dx;
      const ny = curr.ty + d.dy;
      if (ny < 0 || ny >= MAP_ROWS || nx < 0 || nx >= MAP_COLS) continue;
      if (!WALKABLE_GRID[ny][nx]) continue;
      const nk = `${nx},${ny}`;
      if (!cameFrom.has(nk)) {
        cameFrom.set(nk, curr);
        queue.push({ tx: nx, ty: ny });
      }
    }
  }

  return [];
}
