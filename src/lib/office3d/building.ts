import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { OFFICE_ROOMS, TILE_SIZE, WALKABLE_GRID } from '../pixelOffice/map';
import { CHARACTER_PROFILES } from '../pixelOffice/sprites';
import { createRoomSignTexture, type OfficeTexturePack } from './textures';

export interface InteractiveZoneHit {
  worldX: number;
  worldZ: number;
  kind: 'coffee' | 'aquarium' | 'arcade' | 'duck' | 'server' | 'whiteboard' | 'room';
  roomId?: string;
}

export interface OfficeBuildingHandles {
  root: THREE.Group;
  hitProxies: THREE.Mesh[];
  clockSecondHand: THREE.Object3D;
  clockMinuteHand: THREE.Object3D;
  koiFish: Array<{ mesh: THREE.Group; baseX: number; phase: number; speed: number }>;
  serverLeds: THREE.Mesh[];
  duckGroup: THREE.Group;
  fanBlades: THREE.Object3D[];
  monitorMats: {
    boss: THREE.MeshStandardMaterial;
    design: THREE.MeshStandardMaterial;
    dev: THREE.MeshStandardMaterial;
    research: THREE.MeshStandardMaterial;
    qa: THREE.MeshStandardMaterial;
    arcade: THREE.MeshStandardMaterial;
  };
  roomLights: {
    bossLamp: THREE.PointLight;
    aquariumLight: THREE.PointLight;
  };
  dispose: () => void;
}

export function gridTo3D(tx: number, ty: number): { x: number; z: number } {
  return {
    x: tx - 11.5,
    z: ty - 8.0,
  };
}

export function simPixelTo3D(px: number, py: number): { x: number; z: number } {
  return {
    x: px / TILE_SIZE - 12.0,
    z: py / TILE_SIZE - 8.5,
  };
}

export function buildOfficeBuilding(
  textures: OfficeTexturePack,
  options: { dark: boolean; isSoftwareGl: boolean; maxAnisotropy: number },
): OfficeBuildingHandles {
  const { dark, isSoftwareGl, maxAnisotropy } = options;
  const root = new THREE.Group();
  const hitProxies: THREE.Mesh[] = [];
  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const extraTex: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  // Shared PBR Materials
  const wallOuterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: dark ? 0x2a3142 : 0xe8e4dc,
      roughness: 0.78,
      metalness: 0.05,
    }),
  );
  const wallBaseboardMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: dark ? 0x181c26 : 0x3f4756,
      roughness: 0.48,
      metalness: 0.25,
    }),
  );
  const oakWoodMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xb6895b,
      roughness: 0.52,
      metalness: 0.04,
    }),
  );
  const walnutMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x5c331c,
      roughness: 0.42,
      metalness: 0.06,
    }),
  );
  const darkMetalMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1e2430,
      roughness: 0.34,
      metalness: 0.78,
    }),
  );
  const chromeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xdbe2ec,
      roughness: 0.16,
      metalness: 0.92,
    }),
  );
  const brassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xd99b26,
      roughness: 0.24,
      metalness: 0.88,
    }),
  );
  const ceramicWhiteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.22,
      metalness: 0.05,
    }),
  );
  const partitionGlassMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: dark ? 0x93c5fd : 0xe0f2fe,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: isSoftwareGl ? 0.26 : 0.22,
      depthWrite: false,
      ior: 1.5,
      clearcoat: 1.0,
    }),
  );

  // Helper to add a shadow-ready mesh
  const makeBox = (
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    radius = 0,
    cast = true,
    receive = true,
  ) => {
    const geo = trackGeo(
      radius > 0 ? new RoundedBoxGeometry(w, h, d, 2, radius) : new THREE.BoxGeometry(w, h, d),
    );
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = receive;
    return m;
  };

  // 1. ARCHITECTURAL PLINTH & CONTINUOUS CORRIDOR SLAB
  const plinth = makeBox(24.6, 0.5, 17.6, wallBaseboardMat, 0, -0.27, 0, 0.06, false, true);
  root.add(plinth);

  const corridorFloorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: textures.oakFloor,
      roughness: 0.58,
      metalness: 0.04,
    }),
  );
  const corridorSlab = makeBox(24.0, 0.08, 17.0, corridorFloorMat, 0, -0.04, 0, 0, false, true);
  root.add(corridorSlab);

  // Distinct inlaid floor zones per room (offset +0.015 Y so no Z-fighting!)
  const roomFloorMap: Record<string, THREE.CanvasTexture> = {
    boss: textures.mahoganyFloor,
    design: textures.birchFloor,
    dev: textures.slateTile,
    research: textures.oakFloor,
    lounge: textures.checkerTile,
    server: textures.serverTile,
  };

  for (const room of OFFICE_ROOMS) {
    const floorMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: roomFloorMap[room.id] || textures.oakFloor,
        roughness: room.id === 'dev' || room.id === 'server' ? 0.38 : 0.56,
        metalness: room.id === 'server' ? 0.2 : 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    const cx = room.x + room.w / 2 - 12;
    const cz = room.y + room.h / 2 - 8.5;
    const zone = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(room.w, 0.02, room.h)),
      floorMat,
    );
    zone.position.set(cx, 0.01, cz);
    zone.receiveShadow = true;
    root.add(zone);
  }

  // Rugs
  const persianMesh = makeBox(
    4.6,
    0.025,
    2.8,
    trackMat(new THREE.MeshStandardMaterial({ map: textures.persianRug, roughness: 0.92 })),
    -7.5,
    0.03,
    -2.9,
    0.005,
    false,
    true,
  );
  root.add(persianMesh);

  const pastelRugMesh = makeBox(
    3.6,
    0.025,
    2.4,
    trackMat(new THREE.MeshStandardMaterial({ map: textures.pastelRug, roughness: 0.9 })),
    0.6,
    0.03,
    -2.3,
    0.005,
    false,
    true,
  );
  root.add(pastelRugMesh);

  const loungeRugMesh = makeBox(
    4.2,
    0.025,
    3.0,
    trackMat(new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.92 })),
    0.5,
    0.03,
    4.3,
    0.005,
    false,
    true,
  );
  root.add(loungeRugMesh);

  const researchRugMesh = makeBox(
    3.8,
    0.025,
    2.7,
    trackMat(new THREE.MeshStandardMaterial({ color: 0xddd6fe, roughness: 0.92 })),
    -7.5,
    0.03,
    4.8,
    0.005,
    false,
    true,
  );
  root.add(researchRugMesh);

  // 2. UNIFIED BUILDING EXTERIOR WALLS + PANORAMIC GLASS WINDOWS + SKYLINE BACKDROP
  const wallH = 2.75;
  // Back wall spans x=-12.15..+12.15 at z=-8.0 with 3 big window cutouts!
  const backColumns = [
    { x: -11.4, w: 1.5 },
    { x: -4.0, w: 2.3 },
    { x: 4.1, w: 2.4 },
    { x: 11.4, w: 1.5 },
  ];
  for (const col of backColumns) {
    root.add(makeBox(col.w, wallH, 0.32, wallOuterMat, col.x, wallH / 2, -8.0, 0.02));
    root.add(makeBox(col.w + 0.04, 0.14, 0.36, wallBaseboardMat, col.x, 0.07, -8.0));
  }
  // Window sills, headers & glass panes for the 3 panoramic windows
  const backWindows = [
    { x: -7.65, w: 5.0 },
    { x: 0.05, w: 5.8 },
    { x: 7.95, w: 5.3 },
  ];
  for (const win of backWindows) {
    // Low knee wall under window
    root.add(makeBox(win.w, 0.65, 0.3, wallOuterMat, win.x, 0.325, -8.0));
    root.add(makeBox(win.w, 0.08, 0.36, oakWoodMat, win.x, 0.68, -8.0));
    // Upper beam header
    root.add(makeBox(win.w, 0.28, 0.32, wallOuterMat, win.x, wallH - 0.14, -8.0));
    // Glass pane
    const glass = makeBox(win.w, 1.78, 0.05, partitionGlassMat, win.x, 1.6, -8.0, 0, false, false);
    glass.renderOrder = 4;
    root.add(glass);
    // Vertical aluminum mullions
    for (let mx = -win.w / 2 + 1.25; mx < win.w / 2 - 0.6; mx += 1.65) {
      root.add(makeBox(0.06, 1.82, 0.1, darkMetalMat, win.x + mx, 1.6, -8.0));
    }
  }

  // Outdoor skyline backdrop right behind the panoramic glass
  const skyPlane = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(25, 4.2)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: textures.skyBackdrop,
      }),
    ),
  );
  skyPlane.position.set(0, 1.9, -9.2);
  root.add(skyPlane);

  // Left outer cutaway wall (x=-12.0) & Right outer stepped wall (x=+12.0) & Front architectural plinth trim (z=+8.0)
  root.add(makeBox(0.32, wallH, 16.3, wallOuterMat, -12.0, wallH / 2, 0, 0.02));
  root.add(makeBox(0.32, 1.45, 16.3, wallOuterMat, 12.0, 0.725, 0, 0.02));
  root.add(makeBox(24.3, 0.24, 0.26, wallBaseboardMat, 0, 0.12, 8.0, 0.02));

  // Continuous ceiling perimeter beam frame (locks everything into ONE cohesive building!)
  root.add(makeBox(24.4, 0.16, 0.36, darkMetalMat, 0, wallH + 0.06, -8.0));
  root.add(makeBox(0.36, 0.16, 16.4, darkMetalMat, -12.0, wallH + 0.06, 0));
  // Architectural cross-truss over partition lines
  root.add(makeBox(0.18, 0.14, 16.0, darkMetalMat, -3.5, wallH + 0.04, 0));
  root.add(makeBox(0.18, 0.14, 16.0, darkMetalMat, 4.5, wallH + 0.04, 0));
  root.add(makeBox(23.8, 0.14, 0.18, darkMetalMat, 0, wallH + 0.04, 0));

  // 3. INTERIOR GLASS-AND-OAK PARTITION WALLS WITH DOORFRAMES
  const buildInteriorWallTile = (x: number, z: number, orient: 'v' | 'h') => {
    const w = orient === 'h' ? 1.0 : 0.18;
    const d = orient === 'v' ? 1.0 : 0.18;
    // Wood wainscot lower wall (0.72m)
    root.add(makeBox(w, 0.72, d, wallOuterMat, x, 0.36, z));
    root.add(makeBox(w + 0.02, 0.06, d + 0.02, oakWoodMat, x, 0.74, z));
    // Glass partition upper pane (0.95m)
    const gw = orient === 'h' ? 0.98 : 0.04;
    const gd = orient === 'v' ? 0.98 : 0.04;
    const pane = makeBox(gw, 0.96, gd, partitionGlassMat, x, 1.25, z, 0, false, false);
    pane.renderOrder = 3;
    root.add(pane);
    // Steel top rail & corner post
    root.add(makeBox(w, 0.07, d, darkMetalMat, x, 1.75, z));
  };

  for (let ty = 1; ty <= 15; ty += 1) {
    if (ty === 8) continue;
    if (!WALKABLE_GRID[ty][8]) {
      const p = gridTo3D(8, ty);
      buildInteriorWallTile(p.x, p.z, 'v');
    } else {
      // Doorway brass threshold strip
      const p = gridTo3D(8, ty);
      root.add(makeBox(0.22, 0.02, 1.0, brassMat, p.x, 0.02, p.z, 0, false, true));
    }
    if (!WALKABLE_GRID[ty][16]) {
      const p = gridTo3D(16, ty);
      buildInteriorWallTile(p.x, p.z, 'v');
    } else {
      const p = gridTo3D(16, ty);
      root.add(makeBox(0.22, 0.02, 1.0, brassMat, p.x, 0.02, p.z, 0, false, true));
    }
  }

  for (let tx = 1; tx < 23; tx += 1) {
    if (!WALKABLE_GRID[8][tx]) {
      const p = gridTo3D(tx, 8);
      buildInteriorWallTile(p.x, p.z, 'h');
    } else {
      const p = gridTo3D(tx, 8);
      root.add(makeBox(1.0, 0.02, 0.22, brassMat, p.x, 0.02, p.z, 0, false, true));
    }
  }

  // Room Plaques mounted neatly on partition rails
  const roomSignSpots: Array<{ id: string; title: string; accent: string; x: number; z: number; rotY: number }> = [
    { id: 'boss', title: 'Ruang Bos', accent: CHARACTER_PROFILES.boss.accentHex, x: -7.5, z: -0.05, rotY: 0 },
    { id: 'design', title: 'Studio Desain', accent: CHARACTER_PROFILES.designer.accentHex, x: 0.5, z: -0.05, rotY: 0 },
    { id: 'dev', title: 'Ruang Dev', accent: CHARACTER_PROFILES.dev.accentHex, x: 7.5, z: -0.05, rotY: 0 },
    { id: 'research', title: 'Ruang Riset', accent: CHARACTER_PROFILES.research.accentHex, x: -7.5, z: 0.14, rotY: 0 },
    { id: 'lounge', title: 'Pantry & Tidur', accent: '#F59E0B', x: 0.5, z: 0.14, rotY: 0 },
    { id: 'server', title: 'Server & QA', accent: CHARACTER_PROFILES.qa.accentHex, x: 7.5, z: 0.14, rotY: 0 },
  ];
  for (const rs of roomSignSpots) {
    const tex = createRoomSignTexture(rs.title, rs.accent, maxAnisotropy);
    extraTex.push(tex);
    const sign = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(1.5, 0.34, 0.05)),
      trackMat(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35 })),
    );
    sign.position.set(rs.x, 2.48, rs.z);
    sign.rotation.y = rs.rotY;
    root.add(sign);
  }

  // Helper: Ergonomic 5-caster Swivel Chair
  const buildSwivelChair = (x: number, z: number, colorHex: number, rotY = Math.PI, highBack = false) => {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.rotation.y = rotY;
    const cushionMat = trackMat(new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.65 }));
    // 5 caster legs
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      const leg = makeBox(0.05, 0.04, 0.28, chromeMat, Math.sin(a) * 0.14, 0.05, Math.cos(a) * 0.14);
      leg.rotation.y = a;
      g.add(leg);
      const wheel = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10)), darkMetalMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(Math.sin(a) * 0.26, 0.03, Math.cos(a) * 0.26);
      g.add(wheel);
    }
    // Hydraulic cylinder
    const stem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.34, 12)), chromeMat);
    stem.position.y = 0.22;
    g.add(stem);
    // Seat cushion
    g.add(makeBox(0.5, 0.09, 0.48, cushionMat, 0, 0.41, 0, 0.03));
    // Backrest
    const backH = highBack ? 0.68 : 0.48;
    g.add(makeBox(0.46, backH, 0.08, cushionMat, 0, 0.44 + backH / 2, -0.21, 0.03));
    // Armrests
    g.add(makeBox(0.05, 0.18, 0.05, darkMetalMat, -0.27, 0.51, 0));
    g.add(makeBox(0.05, 0.18, 0.05, darkMetalMat, 0.27, 0.51, 0));
    g.add(makeBox(0.07, 0.035, 0.32, darkMetalMat, -0.27, 0.61, -0.02, 0.01));
    g.add(makeBox(0.07, 0.035, 0.32, darkMetalMat, 0.27, 0.61, -0.02, 0.01));
    root.add(g);
  };

  // Helper: Multi-part Potted Plant
  const buildPlant = (x: number, z: number, scale = 1.0, potColor = 0xb45309) => {
    const g = new THREE.Group();
    g.position.set(x, 0.02, z);
    g.scale.setScalar(scale);
    const potMat = trackMat(new THREE.MeshStandardMaterial({ color: potColor, roughness: 0.72 }));
    const soilMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x3f2718, roughness: 0.95 }));
    const leafMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.55 }));
    const leafHiMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.5 }));
    const pot = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.17, 0.34, 16)), potMat);
    pot.position.y = 0.17;
    pot.castShadow = true;
    g.add(pot);
    const rim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.24, 0.025, 8, 20)), potMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.34;
    g.add(rim);
    const soil = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.03, 14)), soilMat);
    soil.position.y = 0.33;
    g.add(soil);
    // Stems + 7 sculpted leaves
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2;
      const h = 0.45 + (i % 3) * 0.14;
      const stem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.015, 0.022, h, 8)), leafMat);
      stem.position.set(Math.cos(a) * 0.06, 0.32 + h / 2, Math.sin(a) * 0.06);
      stem.rotation.z = -Math.cos(a) * 0.32;
      stem.rotation.x = Math.sin(a) * 0.32;
      g.add(stem);
      const leaf = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(0.14, 10, 8)),
        i % 2 === 0 ? leafMat : leafHiMat,
      );
      leaf.scale.set(1.2, 0.25, 0.85);
      leaf.position.set(Math.cos(a) * 0.24, 0.35 + h * 0.85, Math.sin(a) * 0.24);
      leaf.rotation.y = -a;
      leaf.rotation.z = 0.28;
      leaf.castShadow = true;
      g.add(leaf);
    }
    root.add(g);
  };

  // Monitor Screen Materials (live brightness modulated by whether worker is active!)
  const monitorMats = {
    boss: trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.bossScreen,
        emissiveMap: textures.bossScreen,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.75,
        roughness: 0.18,
      }),
    ),
    design: trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.designScreen,
        emissiveMap: textures.designScreen,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.85,
        roughness: 0.18,
      }),
    ),
    dev: trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.devCodeScreen,
        emissiveMap: textures.devCodeScreen,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.85,
        roughness: 0.18,
      }),
    ),
    research: trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.researchScreen,
        emissiveMap: textures.researchScreen,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.7,
        roughness: 0.18,
      }),
    ),
    qa: trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.qaScreen,
        emissiveMap: textures.qaScreen,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.8,
        roughness: 0.18,
      }),
    ),
    arcade: trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.arcadeScreen,
        emissiveMap: textures.arcadeScreen,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 1.0,
        roughness: 0.16,
      }),
    ),
  };

  // Helper: Register interactive invisible bounding hit box for reliable raycasting
  const registerHit = (
    kind: InteractiveZoneHit['kind'],
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    roomId?: string,
  ) => {
    const proxy = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(w, h, d)),
      trackMat(new THREE.MeshBasicMaterial({ visible: false })),
    );
    proxy.position.set(x, y, z);
    proxy.userData = { hitKind: kind, worldX: x, worldZ: z, roomId };
    root.add(proxy);
    hitProxies.push(proxy);
  };

  // =========================================================================
  // ROOM 1: RUANG BOS (-11.5..-4.0, -7.5..-0.5)
  // =========================================================================
  // Mahogany Executive Desk at (-7.5, -5.5)
  const bossDesk = new THREE.Group();
  bossDesk.position.set(-7.5, 0, -5.5);
  bossDesk.add(makeBox(2.65, 0.08, 1.25, walnutMat, 0, 0.76, 0, 0.02));
  bossDesk.add(makeBox(0.58, 0.74, 1.12, walnutMat, -0.96, 0.37, 0, 0.01));
  bossDesk.add(makeBox(0.58, 0.74, 1.12, walnutMat, 0.96, 0.37, 0, 0.01));
  // Drawer brass handles
  for (const dx of [-0.96, 0.96]) {
    for (const dy of [0.24, 0.44, 0.62]) {
      bossDesk.add(makeBox(0.18, 0.025, 0.04, brassMat, dx, dy, 0.58));
    }
  }
  // Leather desk blotter pad
  const leatherMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.72 }));
  bossDesk.add(makeBox(1.05, 0.015, 0.62, leatherMat, 0, 0.81, 0.14, 0.005));
  // Open Sleek Laptop facing Bos (+Z seat)
  bossDesk.add(makeBox(0.52, 0.02, 0.34, chromeMat, 0, 0.825, 0.08, 0.005));
  const laptopLid = makeBox(0.52, 0.34, 0.018, chromeMat, 0, 0.98, -0.09, 0.005);
  laptopLid.rotation.x = -0.22;
  bossDesk.add(laptopLid);
  const laptopScr = makeBox(0.47, 0.29, 0.01, monitorMats.boss, 0, 0.98, -0.08, 0, false, false);
  laptopScr.rotation.x = -0.22;
  bossDesk.add(laptopScr);
  // Brass Banker's Lamp
  const lampBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 0.04, 14)), brassMat);
  lampBase.position.set(-0.85, 0.82, -0.22);
  bossDesk.add(lampBase);
  const lampStem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.02, 0.025, 0.34, 10)), brassMat);
  lampStem.position.set(-0.85, 0.99, -0.22);
  bossDesk.add(lampStem);
  const greenShadeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x15803d,
      emissive: 0xfef08a,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    }),
  );
  const lampShade = makeBox(0.28, 0.11, 0.16, greenShadeMat, -0.85, 1.17, -0.17, 0.04);
  bossDesk.add(lampShade);
  // Blueprint rolls & red ceramic coffee mug
  const rollMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe0f2fe, roughness: 0.7 }));
  for (let r = 0; r < 3; r += 1) {
    const roll = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.45, 10)), rollMat);
    roll.rotation.z = Math.PI / 2;
    roll.rotation.y = 0.2;
    roll.position.set(0.75, 0.84 + (r === 2 ? 0.07 : 0), -0.18 + (r % 2) * 0.09);
    bossDesk.add(roll);
  }
  const bossMug = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.055, 0.05, 0.11, 12)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.2 })),
  );
  bossMug.position.set(0.55, 0.855, 0.25);
  bossDesk.add(bossMug);
  // Desk Nameplate
  bossDesk.add(makeBox(0.36, 0.08, 0.07, brassMat, -0.45, 0.84, 0.44, 0.01));
  root.add(bossDesk);
  buildSwivelChair(-7.5, -4.1, 0x1e293b, Math.PI, true);

  const bossLampLight = new THREE.PointLight(0xfbbf24, dark ? 1.8 : 0.7, 5.5, 2);
  bossLampLight.position.set(-8.35, 1.25, -5.65);
  root.add(bossLampLight);

  // Large Whiteboard on Left Wall (-11.78, -5.0)
  const wbMesh = makeBox(0.08, 1.3, 2.5, trackMat(new THREE.MeshStandardMaterial({ map: textures.whiteboard, roughness: 0.35 })), -11.78, 1.55, -5.0);
  root.add(wbMesh);
  // Marker tray
  root.add(makeBox(0.12, 0.04, 1.6, darkMetalMat, -11.72, 0.89, -5.0));
  registerHit('whiteboard', -11.5, 1.4, -5.0, 0.7, 1.5, 2.6, 'boss');

  // Motivational "ZERO AI SLOP" Framed Poster on Boss Left Wall
  root.add(makeBox(0.07, 1.05, 0.82, trackMat(new THREE.MeshStandardMaterial({ map: textures.posterNoSlop, roughness: 0.4 })), -11.79, 1.62, -2.4));

  // Cozy Woven Cat Bed for Mochi at (-5.5, -2.0) + tiny red yarn ball!
  const catBedMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.88 }));
  const catPillowMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.92 }));
  const catBedRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.38, 0.09, 10, 22)), catBedMat);
  catBedRim.rotation.x = Math.PI / 2;
  catBedRim.position.set(-5.5, 0.09, -2.0);
  root.add(catBedRim);
  const catBedBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.36, 0.38, 0.06, 20)), catPillowMat);
  catBedBase.position.set(-5.5, 0.04, -2.0);
  catBedBase.receiveShadow = true;
  root.add(catBedBase);
  const yarnBall = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.08, 12, 10)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.85 })),
  );
  yarnBall.position.set(-4.95, 0.09, -1.7);
  root.add(yarnBall);

  buildPlant(-4.4, -6.5, 1.25, 0x9a3412);
  buildPlant(-11.1, -1.2, 0.95, 0x0f766e);

  // =========================================================================
  // ROOM 2: STUDIO DESAIN (-3.0..+4.0, -7.5..-0.5)
  // =========================================================================
  const designDesk = new THREE.Group();
  designDesk.position.set(0.5, 0, -5.5);
  const birchDeskMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe7d2b5, roughness: 0.48 }));
  designDesk.add(makeBox(2.7, 0.07, 1.2, birchDeskMat, 0, 0.75, 0, 0.02));
  // Hairpin angled studio legs
  for (const lx of [-1.18, 1.18]) {
    for (const lz of [-0.48, 0.48]) {
      designDesk.add(makeBox(0.06, 0.73, 0.06, darkMetalMat, lx, 0.365, lz));
    }
  }
  // Huge Ultra-Wide Color Monitor
  designDesk.add(makeBox(0.12, 0.28, 0.08, chromeMat, 0, 0.9, -0.34));
  designDesk.add(makeBox(1.18, 0.56, 0.05, darkMetalMat, 0, 1.18, -0.32, 0.015));
  designDesk.add(makeBox(1.12, 0.5, 0.01, monitorMats.design, 0, 1.18, -0.29, 0, false, false));
  // Angled Cintiq Drawing Tablet + Stylus on desk
  const cintiq = makeBox(0.68, 0.03, 0.44, darkMetalMat, 0, 0.84, 0.16, 0.01);
  cintiq.rotation.x = 0.22;
  designDesk.add(cintiq);
  const cintiqScr = makeBox(0.62, 0.01, 0.38, monitorMats.design, 0, 0.856, 0.16, 0, false, false);
  cintiqScr.rotation.x = 0.22;
  designDesk.add(cintiqScr);
  // Pen & Marker Cup with colorful pencils
  const cup = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.06, 0.055, 0.14, 12)), ceramicWhiteMat);
  cup.position.set(-0.92, 0.85, 0.1);
  designDesk.add(cup);
  [0xec4899, 0x38bdf8, 0xfacc15, 0x10b981].forEach((pc, idx) => {
    const pen = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 6)),
      trackMat(new THREE.MeshStandardMaterial({ color: pc, roughness: 0.4 })),
    );
    pen.position.set(-0.94 + idx * 0.015, 0.94, 0.09 + (idx % 2) * 0.02);
    pen.rotation.z = (idx - 1.5) * 0.14;
    designDesk.add(pen);
  });
  // Pantone Swatch Fan + Sculptural Bust Prototype
  [0xf43f5e, 0xa855f7, 0x0ea5e9, 0xf59e0b].forEach((sc, idx) => {
    const sw = makeBox(0.18, 0.012, 0.07, trackMat(new THREE.MeshStandardMaterial({ color: sc, roughness: 0.35 })), 0.84, 0.8 + idx * 0.012, 0.22);
    sw.rotation.y = idx * 0.28;
    designDesk.add(sw);
  });
  const miniBust = new THREE.Mesh(trackGeo(new THREE.TorusKnotGeometry(0.09, 0.03, 48, 8)), trackMat(new THREE.MeshStandardMaterial({ color: 0xec4899, metalness: 0.4, roughness: 0.25 })));
  miniBust.position.set(0.92, 0.92, -0.18);
  designDesk.add(miniBust);
  root.add(designDesk);
  buildSwivelChair(0.5, -4.1, 0xf43f5e, Math.PI);

  // Rolling Art Supply Cart (+3.3, -6.2) with rolled paper tubes & paint cans
  const artCart = new THREE.Group();
  artCart.position.set(3.3, 0, -6.2);
  artCart.add(makeBox(0.68, 0.04, 0.46, ceramicWhiteMat, 0, 0.14, 0, 0.01));
  artCart.add(makeBox(0.68, 0.04, 0.46, ceramicWhiteMat, 0, 0.46, 0, 0.01));
  artCart.add(makeBox(0.68, 0.04, 0.46, ceramicWhiteMat, 0, 0.78, 0, 0.01));
  for (const cx of [-0.3, 0.3]) {
    for (const cz of [-0.2, 0.2]) {
      artCart.add(makeBox(0.04, 0.78, 0.04, chromeMat, cx, 0.42, cz));
    }
  }
  [0xf43f5e, 0x38bdf8, 0xfacc15].forEach((c, idx) => {
    const tube = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.22, 10)),
      trackMat(new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 })),
    );
    tube.position.set(-0.18 + idx * 0.16, 0.91, 0);
    artCart.add(tube);
  });
  root.add(artCart);

  // Studio LED Ring Light on tripod stand at (-2.1, -5.8)
  const tripod = new THREE.Group();
  tripod.position.set(-2.1, 0, -5.8);
  const tripodPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.025, 0.035, 1.55, 10)), darkMetalMat);
  tripodPole.position.y = 0.78;
  tripod.add(tripodPole);
  const ringMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfef9c3, emissiveIntensity: 1.1, roughness: 0.2 }));
  const ring = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.24, 0.03, 10, 24)), ringMat);
  ring.position.y = 1.68;
  ring.rotation.y = 0.5;
  tripod.add(ring);
  root.add(tripod);

  // Moodboard corkboard on partition wall (-3.39, -5.2)
  root.add(makeBox(0.06, 1.0, 1.7, trackMat(new THREE.MeshStandardMaterial({ map: textures.moodboard, roughness: 0.75 })), -3.39, 1.4, -5.2));

  // Fluffy Pink Quilted Beanbag at (+2.5, -2.0) — Rara sleeps here!
  const beanbag = new THREE.Group();
  beanbag.position.set(2.5, 0, -2.0);
  const bbMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.88 }));
  const bbBody = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.56, 20, 16)), bbMat);
  bbBody.scale.set(1.1, 0.58, 1.05);
  bbBody.position.y = 0.28;
  bbBody.castShadow = true;
  bbBody.receiveShadow = true;
  beanbag.add(bbBody);
  const bbPillow = makeBox(0.36, 0.14, 0.3, trackMat(new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.85 })), 0.05, 0.48, -0.14, 0.06);
  bbPillow.rotation.x = 0.3;
  beanbag.add(bbPillow);
  root.add(beanbag);
  buildPlant(-2.5, -6.5, 1.0, 0xf8fafc);

  // =========================================================================
  // ROOM 3: RUANG DEV (+5.0..+11.5, -7.5..-0.5)
  // =========================================================================
  const devDesk = new THREE.Group();
  devDesk.position.set(7.5, 0, -5.5);
  const carbonMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.38, metalness: 0.35 }));
  devDesk.add(makeBox(2.9, 0.07, 1.25, carbonMat, 0, 0.75, 0, 0.02));
  devDesk.add(makeBox(0.1, 0.74, 1.05, darkMetalMat, -1.25, 0.37, 0));
  devDesk.add(makeBox(0.1, 0.74, 1.05, darkMetalMat, 1.25, 0.37, 0));
  // Oversized Stitched RGB Deskmat
  const matDark = trackMat(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 }));
  devDesk.add(makeBox(1.5, 0.012, 0.62, matDark, -0.1, 0.79, 0.18, 0.004));
  // TRIPLE CURVED-ANGLE MONITORS!
  const monConfigs = [
    { x: -0.78, z: -0.24, rotY: 0.36, mat: monitorMats.dev },
    { x: -0.02, z: -0.34, rotY: 0, mat: monitorMats.dev },
    { x: 0.74, z: -0.24, rotY: -0.36, mat: trackMat(new THREE.MeshStandardMaterial({ map: textures.devTermScreen, emissiveMap: textures.devTermScreen, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.2 })) },
  ];
  for (const mc of monConfigs) {
    const mg = new THREE.Group();
    mg.position.set(mc.x, 1.15, mc.z);
    mg.rotation.y = mc.rotY;
    mg.add(makeBox(0.7, 0.44, 0.04, darkMetalMat, 0, 0, 0, 0.01));
    mg.add(makeBox(0.65, 0.39, 0.01, mc.mat, 0, 0, 0.022, 0, false, false));
    devDesk.add(mg);
  }
  devDesk.add(makeBox(0.1, 0.38, 0.08, darkMetalMat, -0.02, 0.94, -0.38)); // monitor arm post
  // Mechanical Keyboard + Glowing Keycaps + Gaming Mouse
  devDesk.add(makeBox(0.56, 0.03, 0.2, darkMetalMat, -0.12, 0.81, 0.16, 0.008));
  devDesk.add(makeBox(0.52, 0.015, 0.16, trackMat(new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x0ea5e9, emissiveIntensity: 0.65 })), -0.12, 0.828, 0.16));
  devDesk.add(makeBox(0.08, 0.035, 0.13, darkMetalMat, 0.32, 0.81, 0.18, 0.015));
  // Glass-Side RGB PC Tower on right side of desk!
  const pcGroup = new THREE.Group();
  pcGroup.position.set(1.16, 1.02, -0.12);
  pcGroup.add(makeBox(0.32, 0.52, 0.5, darkMetalMat, 0, 0, 0, 0.015));
  const rgbCore = makeBox(0.03, 0.38, 0.36, trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x22d3ee, emissiveIntensity: 1.2 })), -0.15, 0, 0);
  pcGroup.add(rgbCore);
  devDesk.add(pcGroup);
  // Dual Studio Monitor Speakers + Energy Drink Can
  for (const sx of [-1.18, 0.92]) {
    devDesk.add(makeBox(0.16, 0.24, 0.16, darkMetalMat, sx, 0.91, -0.36, 0.01));
  }
  const can = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.13, 10)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x10b981, metalness: 0.7, roughness: 0.2 })),
  );
  can.position.set(-0.68, 0.85, 0.22);
  devDesk.add(can);
  root.add(devDesk);
  buildSwivelChair(7.5, -4.1, 0x0ea5e9, Math.PI, true);
  buildPlant(10.6, -6.5, 1.15, 0x334155);

  // Dev Room Side Hardware & Prototype Shelf (+10.9, -2.5)
  const devShelf = new THREE.Group();
  devShelf.position.set(11.1, 0, -2.5);
  devShelf.add(makeBox(0.65, 1.55, 1.6, darkMetalMat, 0, 0.78, 0, 0.01));
  for (const sy of [0.35, 0.85, 1.35]) {
    devShelf.add(makeBox(0.6, 0.04, 1.5, carbonMat, -0.02, sy, 0));
  }
  devShelf.add(makeBox(0.38, 0.24, 0.45, trackMat(new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.4 })), -0.05, 1.0, -0.35));
  devShelf.add(makeBox(0.36, 0.22, 0.42, trackMat(new THREE.MeshStandardMaterial({ color: 0xf59e0b })), -0.05, 0.48, 0.3));
  root.add(devShelf);

  // =========================================================================
  // ROOM 4: RUANG RISET (-11.5..-4.0, +0.5..+7.5)
  // =========================================================================
  const resDesk = new THREE.Group();
  resDesk.position.set(-7.5, 0, 2.5);
  resDesk.add(makeBox(2.5, 0.07, 1.2, oakWoodMat, 0, 0.75, 0, 0.02));
  resDesk.add(makeBox(0.48, 0.73, 1.05, oakWoodMat, -0.92, 0.365, 0));
  resDesk.add(makeBox(0.48, 0.73, 1.05, oakWoodMat, 0.92, 0.365, 0));
  // Research Monitor
  resDesk.add(makeBox(0.78, 0.48, 0.04, darkMetalMat, 0.1, 1.12, -0.25, 0.01));
  resDesk.add(makeBox(0.72, 0.42, 0.01, monitorMats.research, 0.1, 1.12, -0.225, 0, false, false));
  resDesk.add(makeBox(0.1, 0.26, 0.08, darkMetalMat, 0.1, 0.88, -0.27));
  // Colorful stacked reference books on desk
  [0xef4444, 0xf59e0b, 0x8b5cf6, 0x10b981].forEach((bc, i) => {
    const b = makeBox(0.32, 0.05, 0.24, trackMat(new THREE.MeshStandardMaterial({ color: bc, roughness: 0.6 })), -0.78, 0.81 + i * 0.05, -0.1, 0.005);
    b.rotation.y = (i - 1.5) * 0.09;
    resDesk.add(b);
  });
  // Miniature Globe on brass stand
  const globeStand = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 0.04, 12)), brassMat);
  globeStand.position.set(0.85, 0.81, -0.15);
  resDesk.add(globeStand);
  const globe = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.14, 16, 14)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35 })),
  );
  globe.position.set(0.85, 0.98, -0.15);
  resDesk.add(globe);
  root.add(resDesk);
  buildSwivelChair(-7.5, 3.9, 0x7c3aed, Math.PI);

  // Full Wall Bookshelf at (-11.35, 3.4) packed with 20+ colorful books!
  const shelf = new THREE.Group();
  shelf.position.set(-11.35, 0, 3.4);
  shelf.add(makeBox(0.62, 2.25, 2.6, walnutMat, 0, 1.125, 0, 0.01));
  const shelfBacking = makeBox(0.06, 2.15, 2.46, darkMetalMat, -0.27, 1.125, 0);
  shelf.add(shelfBacking);
  const bookColors = [0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b, 0xa855f7, 0xec4899, 0x0ea5e9];
  for (let row = 0; row < 4; row += 1) {
    const sy = 0.28 + row * 0.52;
    shelf.add(makeBox(0.56, 0.04, 2.48, oakWoodMat, 0.02, sy, 0));
    for (let b = 0; b < 11; b += 1) {
      const bh = 0.26 + ((b * 7 + row * 3) % 4) * 0.04;
      const bz = -1.05 + b * 0.19;
      if ((b + row) % 6 === 5) continue; // natural gap
      const book = makeBox(
        0.28,
        bh,
        0.075,
        trackMat(new THREE.MeshStandardMaterial({ color: bookColors[(b + row) % bookColors.length], roughness: 0.6 })),
        0.06,
        sy + 0.02 + bh / 2,
        bz,
        0.005,
      );
      shelf.add(book);
    }
  }
  root.add(shelf);
  buildPlant(-4.4, 6.4, 1.0, 0x7c3aed);

  // Research Corner Reading Lamp & Ottoman (-4.7, 2.2)
  const floorLamp = new THREE.Group();
  floorLamp.position.set(-4.6, 0, 1.8);
  const flBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 0.05, 14)), brassMat);
  flBase.position.y = 0.025;
  floorLamp.add(flBase);
  const flPole = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 1.7, 10)), brassMat);
  flPole.position.y = 0.88;
  floorLamp.add(flPole);
  const flShade = new THREE.Mesh(
    trackGeo(new THREE.ConeGeometry(0.22, 0.26, 16, 1, true)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xfef3c7, emissive: 0xfde68a, emissiveIntensity: 0.4, side: THREE.DoubleSide })),
  );
  flShade.position.y = 1.72;
  floorLamp.add(flShade);
  root.add(floorLamp);

  // Wall Fire Extinguisher near Server Room Corridor (+4.75, 1.0)
  const ext = new THREE.Group();
  ext.position.set(4.78, 0.9, 1.0);
  const extBody = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.44, 12)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.3 })),
  );
  ext.add(extBody);
  const extTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.08, 8)), darkMetalMat);
  extTop.position.y = 0.25;
  ext.add(extTop);
  root.add(ext);

  // =========================================================================
  // ROOM 5: PANTRY & TIDUR (-3.0..+4.0, +0.5..+7.5)
  // =========================================================================
  // Kitchenette Counter (-2.1, 1.65)
  const counter = new THREE.Group();
  counter.position.set(-2.0, 0, 1.65);
  counter.add(makeBox(2.2, 0.85, 0.85, trackMat(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55 })), 0, 0.425, 0, 0.01));
  counter.add(makeBox(2.26, 0.06, 0.9, oakWoodMat, 0, 0.88, 0, 0.015));
  // Detailed Stainless Espresso Machine!
  const esp = new THREE.Group();
  esp.position.set(-0.62, 0.91, 0);
  esp.add(makeBox(0.46, 0.48, 0.38, chromeMat, 0, 0.24, 0, 0.02));
  esp.add(makeBox(0.42, 0.2, 0.22, darkMetalMat, 0, 0.12, 0.12));
  esp.add(makeBox(0.12, 0.14, 0.12, ceramicWhiteMat, 0, 0.13, 0.15)); // mug on drip tray
  const spareCup = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 10)), ceramicWhiteMat);
  spareCup.position.set(-0.1, 0.52, 0);
  esp.add(spareCup); // spare cup on top warmer
  esp.add(makeBox(0.04, 0.04, 0.02, trackMat(new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 1.0 })), 0.16, 0.4, 0.19));
  counter.add(esp);
  // Water Cooler with translucent blue jug right next to counter
  const cooler = new THREE.Group();
  cooler.position.set(-0.02, 0.91, 0);
  cooler.add(makeBox(0.36, 0.42, 0.36, ceramicWhiteMat, 0, 0.21, 0, 0.015));
  const jug = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(0.15, 0.16, 0.38, 16)),
    trackMat(new THREE.MeshPhysicalMaterial({ color: 0x38bdf8, roughness: 0.12, transparent: true, opacity: 0.65, clearcoat: 1 })),
  );
  jug.position.y = 0.61;
  cooler.add(jug);
  counter.add(cooler);
  // Mini Fridge with colorful magnets
  counter.add(makeBox(0.62, 0.84, 0.68, ceramicWhiteMat, 0.72, 0.42, 0.08, 0.02));
  [0xef4444, 0x3b82f6, 0xfacc15].forEach((mc, i) => {
    counter.add(makeBox(0.07, 0.07, 0.02, trackMat(new THREE.MeshStandardMaterial({ color: mc })), 0.6 + i * 0.12, 0.62, 0.43));
  });
  root.add(counter);
  registerHit('coffee', -2.6, 0.9, 1.65, 1.2, 1.6, 1.1, 'lounge');

  // Glowing Glass Aquarium (+1.0, 1.65) with swimming Koi fish!
  const aqStand = new THREE.Group();
  aqStand.position.set(1.0, 0, 1.65);
  aqStand.add(makeBox(1.85, 0.78, 0.78, walnutMat, 0, 0.39, 0, 0.01));
  const aqGlass = makeBox(1.78, 0.72, 0.68, trackMat(new THREE.MeshPhysicalMaterial({ color: 0x0ea5e9, roughness: 0.06, transparent: true, opacity: 0.36, depthWrite: false, clearcoat: 1.0 })), 0, 1.14, 0, 0.01, false, false);
  aqGlass.renderOrder = 5;
  aqStand.add(aqGlass);
  // Sand bottom + rocks + seaweed
  aqStand.add(makeBox(1.7, 0.08, 0.6, trackMat(new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.9 })), 0, 0.83, 0));
  for (const sx of [-0.55, -0.1, 0.48]) {
    const weed = new THREE.Mesh(
      trackGeo(new THREE.ConeGeometry(0.06, 0.42, 7)),
      trackMat(new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.6 })),
    );
    weed.position.set(sx, 1.05, -0.12);
    aqStand.add(weed);
  }
  const koiFish: OfficeBuildingHandles['koiFish'] = [];
  const fishMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 0.25, roughness: 0.3 }));
  [
    { x: -0.3, y: 1.16, z: 0.05, phase: 0, speed: 1.3 },
    { x: 0.2, y: 1.28, z: -0.08, phase: 2.1, speed: 1.7 },
    { x: 0.4, y: 1.02, z: 0.12, phase: 4.0, speed: 1.1 },
  ].forEach((fd) => {
    const fish = new THREE.Group();
    fish.position.set(fd.x, fd.y, fd.z);
    const body = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.07, 10, 8)), fishMat);
    body.scale.set(1.8, 0.8, 0.7);
    fish.add(body);
    const tail = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.05, 0.09, 4)), fishMat);
    tail.rotation.z = Math.PI / 2;
    tail.position.x = -0.13;
    fish.add(tail);
    aqStand.add(fish);
    koiFish.push({ mesh: fish, baseX: fd.x, phase: fd.phase, speed: fd.speed });
  });
  root.add(aqStand);
  const aquariumLight = new THREE.PointLight(0x38bdf8, dark ? 2.0 : 0.9, 4.5, 2);
  aquariumLight.position.set(1.0, 1.25, 1.7);
  root.add(aquariumLight);
  registerHit('aquarium', 1.0, 1.1, 1.65, 1.9, 1.5, 0.9, 'lounge');

  // Retro Arcade Cabinet (+3.4, 2.0)
  const arcade = new THREE.Group();
  arcade.position.set(3.4, 0, 2.0);
  arcade.rotation.y = -0.4;
  const arcBodyMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x4c1d95, roughness: 0.42 }));
  arcade.add(makeBox(0.76, 1.05, 0.72, arcBodyMat, 0, 0.525, 0, 0.02));
  arcade.add(makeBox(0.76, 0.85, 0.48, arcBodyMat, 0, 1.45, -0.12, 0.02));
  arcade.add(makeBox(0.62, 0.52, 0.04, monitorMats.arcade, 0, 1.38, 0.12));
  arcade.add(makeBox(0.72, 0.22, 0.12, trackMat(new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf59e0b, emissiveIntensity: 0.6 })), 0, 1.82, 0.14));
  // Joystick & buttons
  const joy = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.04, 10, 8)), trackMat(new THREE.MeshStandardMaterial({ color: 0xef4444 })));
  joy.position.set(-0.16, 1.1, 0.25);
  arcade.add(joy);
  const arcBtn = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10)), trackMat(new THREE.MeshStandardMaterial({ color: 0x22d3ee })));
  arcBtn.position.set(0.12, 1.07, 0.25);
  arcade.add(arcBtn);
  root.add(arcade);
  registerHit('arcade', 3.4, 1.0, 2.0, 1.0, 2.0, 1.0, 'lounge');

  // Plush 3-Seater Lounge Sofa (+0.5, 5.0) + Coffee Table with snacks!
  const sofa = new THREE.Group();
  sofa.position.set(0.5, 0, 5.0);
  const sofaMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.82 }));
  sofa.add(makeBox(2.9, 0.28, 0.96, sofaMat, 0, 0.24, 0, 0.04)); // base frame
  sofa.add(makeBox(2.9, 0.56, 0.26, sofaMat, 0, 0.62, -0.35, 0.05)); // backrest
  sofa.add(makeBox(0.26, 0.45, 0.94, sofaMat, -1.32, 0.52, 0, 0.04)); // left arm
  sofa.add(makeBox(0.26, 0.45, 0.94, sofaMat, 1.32, 0.52, 0, 0.04)); // right arm
  // 3 Seat Cushions + 2 Throw Pillows
  for (const cx of [-0.78, 0, 0.78]) {
    sofa.add(makeBox(0.75, 0.14, 0.74, trackMat(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.85 })), cx, 0.42, 0.05, 0.03));
  }
  const throwP = makeBox(0.32, 0.28, 0.14, trackMat(new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.85 })), -0.95, 0.58, -0.14, 0.04);
  throwP.rotation.z = 0.22;
  sofa.add(throwP);
  // Wooden sofa legs
  for (const lx of [-1.3, 1.3]) {
    for (const lz of [-0.36, 0.36]) {
      const sLeg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.03, 0.02, 0.12, 8)), walnutMat);
      sLeg.position.set(lx, 0.06, lz);
      sofa.add(sLeg);
    }
  }
  root.add(sofa);

  // Coffee Table with donuts/croissants & magazine in front of sofa (+0.5, 3.65)
  const cTable = new THREE.Group();
  cTable.position.set(0.5, 0, 3.65);
  cTable.add(makeBox(1.5, 0.06, 0.74, oakWoodMat, 0, 0.36, 0, 0.015));
  for (const lx of [-0.62, 0.62]) {
    for (const lz of [-0.26, 0.26]) {
      cTable.add(makeBox(0.06, 0.34, 0.06, darkMetalMat, lx, 0.17, lz));
    }
  }
  // Plate + 2 Tiny Donuts
  const plate = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.18, 0.14, 0.025, 16)), ceramicWhiteMat);
  plate.position.set(-0.22, 0.4, 0);
  cTable.add(plate);
  const donut1 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.045, 0.02, 8, 14)), trackMat(new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.5 })));
  donut1.rotation.x = Math.PI / 2;
  donut1.position.set(-0.27, 0.43, 0.02);
  cTable.add(donut1);
  const donut2 = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.045, 0.02, 8, 14)), trackMat(new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.5 })));
  donut2.rotation.x = Math.PI / 2;
  donut2.position.set(-0.16, 0.43, -0.04);
  cTable.add(donut2);
  // Open magazine
  cTable.add(makeBox(0.32, 0.015, 0.24, trackMat(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.4 })), 0.32, 0.4, 0.04));
  root.add(cTable);

  // Wall-mounted Real-Time Analog Clock above Design/Boss junction!
  const clockGroup = new THREE.Group();
  clockGroup.position.set(-3.5, 2.38, -7.81);
  const clockRim = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 24)), darkMetalMat);
  clockRim.rotation.x = Math.PI / 2;
  clockGroup.add(clockRim);
  const clockDial = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.3, 24)),
    trackMat(new THREE.MeshStandardMaterial({ map: textures.clockFace, roughness: 0.3 })),
  );
  clockDial.position.z = 0.045;
  clockGroup.add(clockDial);
  const clockMinuteHand = new THREE.Group();
  clockMinuteHand.position.z = 0.055;
  clockMinuteHand.add(makeBox(0.02, 0.2, 0.01, darkMetalMat, 0, 0.09, 0));
  clockGroup.add(clockMinuteHand);
  const clockSecondHand = new THREE.Group();
  clockSecondHand.position.z = 0.065;
  clockSecondHand.add(makeBox(0.012, 0.24, 0.01, trackMat(new THREE.MeshStandardMaterial({ color: 0xef4444 })), 0, 0.1, 0));
  clockGroup.add(clockSecondHand);
  root.add(clockGroup);

  buildPlant(-2.8, 6.5, 1.15, 0xb45309);

  // =========================================================================
  // ROOM 6: RUANG SERVER & QA (+5.0..+11.5, +0.5..+7.5)
  // =========================================================================
  // 3 Tall Server Racks with dozens of blinking status LEDs + overhead cable conduits!
  const serverLeds: THREE.Mesh[] = [];
  const fanBlades: THREE.Object3D[] = [];
  for (let r = 0; r < 3; r += 1) {
    const rack = new THREE.Group();
    rack.position.set(8.6 + r * 1.12, 0, 2.0);
    rack.add(makeBox(0.92, 2.15, 0.96, darkMetalMat, 0, 1.075, 0, 0.015));
    // Tinted glass front door
    const sGlass = makeBox(0.84, 1.98, 0.03, partitionGlassMat, 0, 1.08, 0.48, 0, false, false);
    sGlass.renderOrder = 4;
    rack.add(sGlass);
    // Blade servers + blinking LEDs inside
    for (let u = 0; u < 6; u += 1) {
      const uy = 0.34 + u * 0.29;
      rack.add(makeBox(0.8, 0.2, 0.78, carbonMat, 0, uy, 0.04));
      const ledMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: u % 2 === 0 ? 0x10b981 : 0x38bdf8,
          emissive: u % 2 === 0 ? 0x10b981 : 0x38bdf8,
          emissiveIntensity: 1.2,
        }),
      );
      const led = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.06, 0.03, 0.02)), ledMat);
      led.position.set(-0.26, uy, 0.44);
      rack.add(led);
      serverLeds.push(led);
    }
    root.add(rack);
  }
  // Overhead curved fiber cable tubes linking the server racks!
  const cableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(8.6, 2.16, 2.0),
    new THREE.Vector3(9.7, 2.45, 2.0),
    new THREE.Vector3(10.84, 2.16, 2.0),
  ]);
  const cableTube = new THREE.Mesh(
    trackGeo(new THREE.TubeGeometry(cableCurve, 20, 0.04, 8, false)),
    trackMat(new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.4 })),
  );
  root.add(cableTube);
  registerHit('server', 9.7, 1.1, 2.0, 3.2, 2.2, 1.2, 'server');

  // QA Diagnostic Workbench (+6.5, 3.5) + Famous 3D Rubber Ducky!
  const qaDesk = new THREE.Group();
  qaDesk.position.set(6.5, 0, 3.5);
  qaDesk.add(makeBox(2.2, 0.07, 1.15, carbonMat, 0, 0.75, 0, 0.02));
  qaDesk.add(makeBox(0.1, 0.73, 0.96, darkMetalMat, -0.95, 0.365, 0));
  qaDesk.add(makeBox(0.1, 0.73, 0.96, darkMetalMat, 0.95, 0.365, 0));
  // Diagnostic Monitor
  qaDesk.add(makeBox(0.84, 0.5, 0.04, darkMetalMat, -0.35, 1.12, -0.25, 0.01));
  qaDesk.add(makeBox(0.78, 0.44, 0.01, monitorMats.qa, -0.35, 1.12, -0.225, 0, false, false));
  qaDesk.add(makeBox(0.1, 0.25, 0.08, darkMetalMat, -0.35, 0.88, -0.27));
  qaDesk.add(makeBox(0.45, 0.025, 0.16, darkMetalMat, -0.35, 0.8, 0.15));
  // Multi-part 3D Rubber Ducky on pedestal!
  const duckGroup = new THREE.Group();
  duckGroup.position.set(0.55, 0.785, 0.08);
  const duckYellow = trackMat(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.28 }));
  const duckOrange = trackMat(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.35 }));
  const dBody = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.11, 14, 12)), duckYellow);
  dBody.scale.set(1.25, 0.85, 0.95);
  dBody.position.y = 0.09;
  duckGroup.add(dBody);
  const dHead = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.075, 12, 10)), duckYellow);
  dHead.position.set(0.08, 0.2, 0);
  duckGroup.add(dHead);
  const dBeak = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.032, 0.06, 8)), duckOrange);
  dBeak.rotation.z = -Math.PI / 2;
  dBeak.position.set(0.16, 0.19, 0);
  duckGroup.add(dBeak);
  const dTail = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.04, 0.07, 6)), duckYellow);
  dTail.rotation.z = 0.7;
  dTail.position.set(-0.14, 0.14, 0);
  duckGroup.add(dTail);
  for (const ez of [-0.035, 0.035]) {
    const eye = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.012, 6, 6)), darkMetalMat);
    eye.position.set(0.135, 0.225, ez);
    duckGroup.add(eye);
  }
  qaDesk.add(duckGroup);
  // Toolbox on right corner
  qaDesk.add(makeBox(0.32, 0.16, 0.2, trackMat(new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.3, roughness: 0.4 })), 0.82, 0.86, -0.18, 0.01));
  root.add(qaDesk);
  buildSwivelChair(6.5, 4.9, 0x10b981, Math.PI);
  registerHit('duck', 7.05, 0.95, 3.58, 0.65, 0.65, 0.65, 'server');

  // Standing Cooling Tower Fan near servers (+11.0, 5.5)
  const acGroup = new THREE.Group();
  acGroup.position.set(11.0, 0, 5.6);
  acGroup.rotation.y = -0.6;
  const acBase = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 0.06, 14)), darkMetalMat);
  acBase.position.y = 0.03;
  acGroup.add(acBase);
  const acStem = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.05, 10)), chromeMat);
  acStem.position.y = 0.55;
  acGroup.add(acStem);
  const fanRim = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(0.28, 0.025, 8, 20)), darkMetalMat);
  fanRim.position.y = 1.15;
  acGroup.add(fanRim);
  const fanSpinner = new THREE.Group();
  fanSpinner.position.set(0, 1.15, 0.02);
  for (let b = 0; b < 3; b += 1) {
    const blade = makeBox(0.08, 0.24, 0.015, chromeMat, 0, 0.12, 0);
    const pivot = new THREE.Group();
    pivot.rotation.z = (b / 3) * Math.PI * 2;
    pivot.add(blade);
    fanSpinner.add(pivot);
  }
  acGroup.add(fanSpinner);
  fanBlades.push(fanSpinner);
  root.add(acGroup);

  return {
    root,
    hitProxies,
    clockSecondHand,
    clockMinuteHand,
    koiFish,
    serverLeds,
    duckGroup,
    fanBlades,
    monitorMats,
    roomLights: {
      bossLamp: bossLampLight,
      aquariumLight,
    },
    dispose: () => {
      disposableGeos.forEach((g) => g.dispose());
      disposableMats.forEach((m) => m.dispose());
      extraTex.forEach((t) => t.dispose());
    },
  };
}
