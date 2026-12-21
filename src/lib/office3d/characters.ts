import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  CHARACTER_PROFILES,
  type AgentRoleId,
  type CharacterPose,
  type FacingDir,
} from '../pixelOffice/sprites';
import type { FloatingParticle } from '../pixelOffice/simulation';

export interface AgentRig {
  role: AgentRoleId;
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  eyelidL: THREE.Mesh;
  eyelidR: THREE.Mesh;
  armL: THREE.Group;
  forearmL: THREE.Group;
  armR: THREE.Group;
  forearmR: THREE.Group;
  legL: THREE.Group;
  shinL: THREE.Group;
  legR: THREE.Group;
  shinR: THREE.Group;
  sleepBubble: THREE.Mesh;
  heldMug: THREE.Group;
  statusRing: THREE.Mesh;
  badgeSprite: THREE.Sprite;
  badgeCanvas: HTMLCanvasElement;
  badgeTex: THREE.CanvasTexture;
  lastBadgeKey: string;
  hitProxy: THREE.Mesh;
  dispose: () => void;
}

export interface CatRig {
  root: THREE.Group;
  body: THREE.Group;
  head: THREE.Group;
  tailSegments: THREE.Group[];
  legPivots: THREE.Group[];
  hitProxy: THREE.Mesh;
  dispose: () => void;
}

interface RigPalette {
  skin: number;
  hair: number;
  shirt: number;
  shirtTrim: number;
  pants: number;
  shoes: number;
  glasses?: number;
  accent: number;
}

const RIG_PALETTES: Record<AgentRoleId, RigPalette> = {
  boss: {
    skin: 0xfad3b4,
    hair: 0x4b5563,
    shirt: 0x25283d,
    shirtTrim: 0xdc2626,
    pants: 0x1e2030,
    shoes: 0x111827,
    glasses: 0xfbbf24,
    accent: 0xf59e0b,
  },
  designer: {
    skin: 0xfce0c8,
    hair: 0x5c3329,
    shirt: 0xfb7185,
    shirtTrim: 0xfef3c7,
    pants: 0x334155,
    shoes: 0xf8fafc,
    accent: 0xec4899,
  },
  dev: {
    skin: 0xf3c9a5,
    hair: 0x1e293b,
    shirt: 0x2563eb,
    shirtTrim: 0x38bdf8,
    pants: 0x1e293b,
    shoes: 0xe2e8f0,
    glasses: 0x22d3ee,
    accent: 0x38bdf8,
  },
  research: {
    skin: 0xf8d4b8,
    hair: 0x78350f,
    shirt: 0xf59e0b,
    shirtTrim: 0xfef3c7,
    pants: 0x4c1d95,
    shoes: 0x312e81,
    glasses: 0xc4b5fd,
    accent: 0xa78bfa,
  },
  qa: {
    skin: 0xefc39e,
    hair: 0x292524,
    shirt: 0x10b981,
    shirtTrim: 0x064e3b,
    pants: 0x374151,
    shoes: 0x111827,
    accent: 0x10b981,
  },
};

function drawBadgeCanvas(
  canvas: HTMLCanvasElement,
  name: string,
  active: boolean,
  sleeping: boolean,
  isError: boolean,
  accentHex: string,
): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const label = sleeping ? `${name} · Zzz` : name;
  ctx.font = 'bold 28px ui-sans-serif, system-ui, sans-serif';
  const textW = ctx.measureText(label).width;
  const pillW = Math.min(w - 16, textW + 40);
  const pillX = (w - pillW) / 2;

  ctx.fillStyle = isError
    ? '#DC2626'
    : active
      ? accentHex
      : 'rgba(15, 23, 42, 0.82)';
  ctx.beginPath();
  ctx.roundRect(pillX, 10, pillW, h - 20, 22);
  ctx.fill();

  ctx.strokeStyle = active ? '#FFFFFF' : 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = active && !isError ? '#0F172A' : '#F8FAFC';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, w / 2, h / 2 + 1);
}

export function createAgentRig(role: AgentRoleId): AgentRig {
  const pal = RIG_PALETTES[role];
  const profile = CHARACTER_PROFILES[role];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const gTrack = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mTrack = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const skinMat = mTrack(new THREE.MeshStandardMaterial({ color: pal.skin, roughness: 0.62 }));
  const hairMat = mTrack(new THREE.MeshStandardMaterial({ color: pal.hair, roughness: 0.72 }));
  const shirtMat = mTrack(new THREE.MeshStandardMaterial({ color: pal.shirt, roughness: 0.68 }));
  const trimMat = mTrack(new THREE.MeshStandardMaterial({ color: pal.shirtTrim, roughness: 0.52 }));
  const pantsMat = mTrack(new THREE.MeshStandardMaterial({ color: pal.pants, roughness: 0.75 }));
  const shoeMat = mTrack(new THREE.MeshStandardMaterial({ color: pal.shoes, roughness: 0.48 }));
  const whiteMat = mTrack(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 }));
  const darkEyeMat = mTrack(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15 }));
  const blushMat = mTrack(new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.8 }));

  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    cast = true,
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  const root = new THREE.Group();
  root.userData = { role };

  // Soft contact shadow disc
  const contactShadow = addMesh(
    root,
    gTrack(new THREE.CircleGeometry(0.32, 18)),
    mTrack(new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.25, depthWrite: false })),
    0,
    0.025,
    0,
    false,
  );
  contactShadow.rotation.x = -Math.PI / 2;

  // Selection / Active floor ring
  const statusRing = addMesh(
    root,
    gTrack(new THREE.RingGeometry(0.34, 0.42, 24)),
    mTrack(new THREE.MeshBasicMaterial({ color: pal.accent, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })),
    0,
    0.032,
    0,
    false,
  );
  statusRing.rotation.x = -Math.PI / 2;
  statusRing.visible = false;

  // Pelvis / Hip Root
  const pelvis = new THREE.Group();
  pelvis.position.set(0, 0.56, 0);
  root.add(pelvis);

  addMesh(pelvis, gTrack(new RoundedBoxGeometry(0.3, 0.12, 0.22, 2, 0.04)), pantsMat, 0, 0, 0);

  // Torso
  const torso = new THREE.Group();
  torso.position.set(0, 0.06, 0);
  pelvis.add(torso);

  addMesh(torso, gTrack(new RoundedBoxGeometry(0.36, 0.42, 0.24, 2, 0.06)), shirtMat, 0, 0.21, 0);

  // Outfit Accents
  if (role === 'boss') {
    // Crisp white collar + red tie + gold lapel pin
    addMesh(torso, gTrack(new THREE.BoxGeometry(0.14, 0.06, 0.25)), whiteMat, 0, 0.39, 0.01);
    addMesh(torso, gTrack(new THREE.BoxGeometry(0.06, 0.26, 0.03)), trimMat, 0, 0.25, 0.125);
    addMesh(
      torso,
      gTrack(new THREE.CylinderGeometry(0.02, 0.02, 0.015, 8)),
      mTrack(new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.9, roughness: 0.2 })),
      0.1,
      0.32,
      0.13,
    ).rotation.x = Math.PI / 2;
  } else if (role === 'designer') {
    // Cozy neck scarf + drape
    addMesh(torso, gTrack(new THREE.TorusGeometry(0.13, 0.045, 8, 16)), trimMat, 0, 0.42, 0.01).rotation.x = Math.PI / 2;
    addMesh(torso, gTrack(new RoundedBoxGeometry(0.08, 0.2, 0.04, 2, 0.015)), trimMat, 0.06, 0.28, 0.12);
  } else if (role === 'dev') {
    // Hoodie hood fold & cyan drawstrings
    addMesh(torso, gTrack(new THREE.TorusGeometry(0.14, 0.04, 8, 16)), shirtMat, 0, 0.41, -0.02).rotation.x = Math.PI / 2;
    addMesh(torso, gTrack(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 6)), trimMat, -0.06, 0.28, 0.125);
    addMesh(torso, gTrack(new THREE.CylinderGeometry(0.01, 0.01, 0.18, 6)), trimMat, 0.06, 0.28, 0.125);
  } else if (role === 'research') {
    // Cardigan pocket & notebook detail
    addMesh(torso, gTrack(new RoundedBoxGeometry(0.1, 0.11, 0.025, 1, 0.01)), trimMat, 0.09, 0.24, 0.12);
  } else if (role === 'qa') {
    // Utility vest stripes
    addMesh(torso, gTrack(new THREE.BoxGeometry(0.37, 0.05, 0.25)), trimMat, 0, 0.18, 0);
  }

  // Head + Facial Expressions + Hair + Hats/Glasses
  const head = new THREE.Group();
  head.position.set(0, 0.46, 0);
  torso.add(head);

  // Neck
  addMesh(head, gTrack(new THREE.CylinderGeometry(0.06, 0.07, 0.1, 10)), skinMat, 0, 0.03, 0);
  // Sculpted slightly-squashed stylized head
  const cranium = addMesh(head, gTrack(new THREE.SphereGeometry(0.22, 20, 16)), skinMat, 0, 0.22, 0);
  cranium.scale.set(1.04, 0.98, 0.98);

  // Ears
  addMesh(head, gTrack(new THREE.SphereGeometry(0.045, 10, 8)), skinMat, -0.22, 0.21, 0);
  addMesh(head, gTrack(new THREE.SphereGeometry(0.045, 10, 8)), skinMat, 0.22, 0.21, 0);

  // Eyes (glossy sclera + pupils + animated eyelids!)
  for (const side of [-1, 1]) {
    const ex = side * 0.082;
    addMesh(head, gTrack(new THREE.SphereGeometry(0.042, 10, 8)), whiteMat, ex, 0.23, 0.19, false);
    addMesh(head, gTrack(new THREE.SphereGeometry(0.024, 8, 8)), darkEyeMat, ex, 0.23, 0.218, false);
    addMesh(head, gTrack(new THREE.SphereGeometry(0.014, 8, 6)), blushMat, side * 0.13, 0.18, 0.185, false);
  }
  const eyelidGeo = gTrack(new THREE.BoxGeometry(0.085, 0.08, 0.04));
  const eyelidL = addMesh(head, eyelidGeo, skinMat, -0.082, 0.245, 0.205, false);
  const eyelidR = addMesh(head, eyelidGeo, skinMat, 0.082, 0.245, 0.205, false);
  eyelidL.scale.y = 0.05;
  eyelidR.scale.y = 0.05;

  // Tiny button nose
  addMesh(head, gTrack(new THREE.SphereGeometry(0.025, 8, 6)), skinMat, 0, 0.2, 0.225, false);

  // Glasses (Bos, Dev, Research)
  if (pal.glasses) {
    const glassFrameMat = mTrack(new THREE.MeshStandardMaterial({ color: pal.glasses, metalness: 0.75, roughness: 0.25 }));
    for (const side of [-1, 1]) {
      const rim = addMesh(head, gTrack(new THREE.TorusGeometry(0.054, 0.008, 6, 16)), glassFrameMat, side * 0.082, 0.23, 0.225, false);
      rim.rotation.y = side * 0.08;
    }
    addMesh(head, gTrack(new THREE.BoxGeometry(0.05, 0.01, 0.01)), glassFrameMat, 0, 0.235, 0.228, false);
  }

  // Hair & Headwear per specialist
  const hairCap = addMesh(head, gTrack(new THREE.SphereGeometry(0.23, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56)), hairMat, 0, 0.24, -0.01);
  hairCap.rotation.x = -0.18;
  // Back hair cover
  addMesh(head, gTrack(new RoundedBoxGeometry(0.36, 0.22, 0.14, 2, 0.05)), hairMat, 0, 0.18, -0.15);

  if (role === 'designer') {
    // Tilted sky-blue beret + bob side hair locks
    const beretMat = mTrack(new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.72 }));
    const beret = addMesh(head, gTrack(new THREE.CylinderGeometry(0.24, 0.2, 0.1, 18)), beretMat, 0.03, 0.43, -0.02);
    beret.rotation.z = -0.22;
    addMesh(head, gTrack(new THREE.CylinderGeometry(0.015, 0.015, 0.06, 6)), beretMat, 0.05, 0.49, -0.02);
    addMesh(head, gTrack(new RoundedBoxGeometry(0.08, 0.22, 0.12, 2, 0.02)), hairMat, -0.2, 0.15, 0.03);
    addMesh(head, gTrack(new RoundedBoxGeometry(0.08, 0.22, 0.12, 2, 0.02)), hairMat, 0.2, 0.15, 0.03);
  } else if (role === 'dev') {
    // Cyan Studio Headphones!
    const hpMat = mTrack(new THREE.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.25, metalness: 0.4 }));
    addMesh(head, gTrack(new THREE.TorusGeometry(0.25, 0.024, 8, 20, Math.PI)), hpMat, 0, 0.25, 0);
    for (const side of [-1, 1]) {
      const cup = addMesh(head, gTrack(new THREE.CylinderGeometry(0.075, 0.075, 0.055, 14)), hpMat, side * 0.25, 0.22, 0);
      cup.rotation.z = Math.PI / 2;
    }
  } else if (role === 'research') {
    // Cute top hair bun
    addMesh(head, gTrack(new THREE.SphereGeometry(0.11, 14, 12)), hairMat, 0, 0.45, -0.08);
  } else if (role === 'qa') {
    // Backwards emerald baseball cap!
    const capMat = mTrack(new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.7 }));
    addMesh(head, gTrack(new THREE.SphereGeometry(0.235, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)), capMat, 0, 0.25, 0);
    const brim = addMesh(head, gTrack(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 12, 1, false, 0, Math.PI)), capMat, 0, 0.29, -0.22);
    brim.rotation.y = Math.PI / 2;
    brim.rotation.x = 0.2;
  }

  // Animated translucent Snot Bubble for hilarious sleep expression!
  const sleepBubble = addMesh(
    head,
    gTrack(new THREE.SphereGeometry(0.065, 12, 10)),
    mTrack(new THREE.MeshPhysicalMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.78, roughness: 0.1, clearcoat: 1 })),
    0.04,
    0.17,
    0.26,
    false,
  );
  sleepBubble.visible = false;

  // Arms & Forearms
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.23, 0.37, 0);
    torso.add(shoulder);
    addMesh(shoulder, gTrack(new THREE.CapsuleGeometry(0.055, 0.14, 4, 8)), shirtMat, 0, -0.1, 0);
    const forearm = new THREE.Group();
    forearm.position.set(0, -0.2, 0);
    shoulder.add(forearm);
    addMesh(forearm, gTrack(new THREE.CapsuleGeometry(0.046, 0.13, 4, 8)), shirtMat, 0, -0.08, 0);
    addMesh(forearm, gTrack(new THREE.SphereGeometry(0.048, 8, 8)), skinMat, 0, -0.18, 0);
    return { shoulder, forearm };
  };
  const { shoulder: armL, forearm: forearmL } = buildArm(-1);
  const { shoulder: armR, forearm: forearmR } = buildArm(1);

  // Held Coffee Mug attached to right hand (visible only in 'coffee' pose)
  const heldMug = new THREE.Group();
  heldMug.position.set(0, -0.21, 0.05);
  addMesh(heldMug, gTrack(new THREE.CylinderGeometry(0.045, 0.04, 0.09, 10)), whiteMat, 0, 0, 0);
  heldMug.visible = false;
  forearmR.add(heldMug);

  // Articulated 2-segment Legs + Shoes
  const buildLeg = (side: -1 | 1) => {
    const hip = new THREE.Group();
    hip.position.set(side * 0.095, -0.02, 0);
    pelvis.add(hip);
    addMesh(hip, gTrack(new THREE.CapsuleGeometry(0.064, 0.18, 4, 8)), pantsMat, 0, -0.14, 0);
    const shin = new THREE.Group();
    shin.position.set(0, -0.26, 0);
    hip.add(shin);
    addMesh(shin, gTrack(new THREE.CapsuleGeometry(0.054, 0.16, 4, 8)), pantsMat, 0, -0.12, 0);
    addMesh(shin, gTrack(new RoundedBoxGeometry(0.11, 0.08, 0.19, 2, 0.025)), shoeMat, 0, -0.24, 0.035);
    return { hip, shin };
  };
  const { hip: legL, shin: shinL } = buildLeg(-1);
  const { hip: legR, shin: shinR } = buildLeg(1);

  // Floating Name/State Badge Sprite
  const badgeCanvas = document.createElement('canvas');
  badgeCanvas.width = 280;
  badgeCanvas.height = 68;
  drawBadgeCanvas(badgeCanvas, role === 'boss' ? 'Bos Horus' : profile.name, false, true, false, profile.accentHex);
  const badgeTex = new THREE.CanvasTexture(badgeCanvas);
  badgeTex.colorSpace = THREE.SRGBColorSpace;
  const badgeMat = mTrack(new THREE.SpriteMaterial({ map: badgeTex, transparent: true, depthTest: false }));
  const badgeSprite = new THREE.Sprite(badgeMat);
  badgeSprite.scale.set(1.55, 0.38, 1);
  badgeSprite.position.set(0, 1.72, 0);
  badgeSprite.renderOrder = 10;
  root.add(badgeSprite);

  // Invisible Hit Proxy for easy raycasting tap
  const hitProxy = addMesh(
    root,
    gTrack(new THREE.CylinderGeometry(0.55, 0.55, 1.65, 10)),
    mTrack(new THREE.MeshBasicMaterial({ visible: false })),
    0,
    0.82,
    0,
    false,
  );
  hitProxy.userData = { hitKind: 'agent', role };

  return {
    role,
    root,
    pelvis,
    torso,
    head,
    eyelidL,
    eyelidR,
    armL,
    forearmL,
    armR,
    forearmR,
    legL,
    shinL,
    legR,
    shinR,
    sleepBubble,
    heldMug,
    statusRing,
    badgeSprite,
    badgeCanvas,
    badgeTex,
    lastBadgeKey: '',
    hitProxy,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      badgeTex.dispose();
    },
  };
}

export function facingToRotY(facing: FacingDir): number {
  switch (facing) {
    case 'down':
      return 0;
    case 'up':
      return Math.PI;
    case 'right':
      return Math.PI / 2;
    case 'left':
      return -Math.PI / 2;
  }
}

export function animateAgentRig(
  rig: AgentRig,
  pose: CharacterPose,
  elapsedSec: number,
  options: {
    active: boolean;
    selected: boolean;
    isError: boolean;
    napType: 'chair' | 'couch';
  },
): void {
  const profile = CHARACTER_PROFILES[rig.role];
  const shortName = rig.role === 'boss' ? 'Bos' : profile.name;
  const sleeping = pose === 'sleep';
  const badgeKey = `${shortName}:${options.active}:${sleeping}:${options.isError}`;
  if (rig.lastBadgeKey !== badgeKey) {
    rig.lastBadgeKey = badgeKey;
    drawBadgeCanvas(
      rig.badgeCanvas,
      shortName,
      options.active,
      sleeping,
      options.isError,
      profile.accentHex,
    );
    rig.badgeTex.needsUpdate = true;
  }

  rig.statusRing.visible = options.active || options.selected;
  rig.heldMug.visible = pose === 'coffee';

  // Reset base transforms smoothly
  rig.pelvis.position.set(0, 0.56, 0);
  rig.pelvis.rotation.set(0, 0, 0);
  rig.torso.rotation.set(0, 0, 0);
  rig.head.rotation.set(0, 0, 0);
  rig.armL.rotation.set(0, 0, 0.08);
  rig.forearmL.rotation.set(0, 0, 0);
  rig.armR.rotation.set(0, 0, -0.08);
  rig.forearmR.rotation.set(0, 0, 0);
  rig.legL.rotation.set(0, 0, 0);
  rig.shinL.rotation.set(0, 0, 0);
  rig.legR.rotation.set(0, 0, 0);
  rig.shinR.rotation.set(0, 0, 0);
  rig.eyelidL.scale.y = 0.06;
  rig.eyelidR.scale.y = 0.06;
  rig.sleepBubble.visible = false;
  rig.badgeSprite.position.y = 1.72;

  if (pose === 'walk') {
    const stride = Math.sin(elapsedSec * 10);
    rig.pelvis.position.y = 0.56 + Math.abs(Math.cos(elapsedSec * 10)) * 0.04;
    rig.torso.rotation.x = 0.08;
    rig.legL.rotation.x = stride * 0.55;
    rig.shinL.rotation.x = Math.max(0, -stride * 0.45);
    rig.legR.rotation.x = -stride * 0.55;
    rig.shinR.rotation.x = Math.max(0, stride * 0.45);
    rig.armL.rotation.x = -stride * 0.45;
    rig.forearmL.rotation.x = -0.3;
    rig.armR.rotation.x = stride * 0.45;
    rig.forearmR.rotation.x = -0.3;
  } else if (pose === 'work') {
    // Seated at desk typing rapidly!
    rig.pelvis.position.set(0, 0.45, 0.06);
    rig.legL.rotation.x = -1.38;
    rig.shinL.rotation.x = 1.38;
    rig.legR.rotation.x = -1.38;
    rig.shinR.rotation.x = 1.38;
    rig.torso.rotation.x = 0.14;
    rig.head.rotation.x = -0.06 + Math.sin(elapsedSec * 2.1) * 0.06;
    rig.head.rotation.y = Math.sin(elapsedSec * 1.4) * 0.16;
    rig.armL.rotation.x = -0.95;
    rig.armR.rotation.x = -0.95;
    rig.forearmL.rotation.x = -0.5 + Math.sin(elapsedSec * 22) * 0.16;
    rig.forearmR.rotation.x = -0.5 - Math.sin(elapsedSec * 22) * 0.16;
    rig.badgeSprite.position.y = 1.62;
  } else if (pose === 'think') {
    rig.pelvis.position.set(0, 0.45, 0.06);
    rig.legL.rotation.x = -1.38;
    rig.shinL.rotation.x = 1.38;
    rig.legR.rotation.x = -1.38;
    rig.shinR.rotation.x = 1.38;
    rig.torso.rotation.x = -0.04;
    rig.head.rotation.z = Math.sin(elapsedSec * 1.6) * 0.1;
    rig.head.rotation.x = -0.08;
    rig.armR.rotation.x = -1.25;
    rig.armR.rotation.z = 0.28;
    rig.forearmR.rotation.x = -1.25;
    rig.armL.rotation.x = -0.5;
    rig.badgeSprite.position.y = 1.62;
  } else if (pose === 'sleep') {
    rig.eyelidL.scale.y = 1.05;
    rig.eyelidR.scale.y = 1.05;
    rig.sleepBubble.visible = true;
    const breath = Math.sin(elapsedSec * 2.2);
    const bubbleScale = 0.55 + (breath * 0.5 + 0.5) * 0.85;
    rig.sleepBubble.scale.setScalar(bubbleScale);

    if (options.napType === 'couch') {
      // Lying down curled up horizontally on sofa / beanbag!
      rig.pelvis.position.set(0, 0.46 + breath * 0.015, 0.02);
      rig.pelvis.rotation.set(0, 0, Math.PI / 2);
      rig.pelvis.rotation.y = 0.2;
      rig.torso.rotation.x = 0.14;
      rig.head.rotation.z = -0.2;
      rig.legL.rotation.x = -0.55;
      rig.shinL.rotation.x = 0.75;
      rig.legR.rotation.x = -0.4;
      rig.shinR.rotation.x = 0.65;
      rig.armL.rotation.x = -0.6;
      rig.armR.rotation.x = -0.9;
      rig.badgeSprite.position.y = 1.18;
    } else {
      // Slumped fast asleep at desk chair!
      rig.pelvis.position.set(0, 0.45, 0.06);
      rig.legL.rotation.x = -1.38;
      rig.shinL.rotation.x = 1.38;
      rig.legR.rotation.x = -1.38;
      rig.shinR.rotation.x = 1.38;
      rig.torso.rotation.x = 0.58 + breath * 0.035;
      rig.head.rotation.x = 0.42;
      rig.armL.rotation.x = -1.15;
      rig.forearmL.rotation.x = -0.9;
      rig.armR.rotation.x = -1.15;
      rig.forearmR.rotation.x = -0.9;
      rig.badgeSprite.position.y = 1.48;
    }
  } else if (pose === 'startled') {
    const hop = Math.abs(Math.sin(elapsedSec * 12)) * 0.2;
    rig.pelvis.position.y = 0.64 + hop;
    rig.armL.rotation.z = 1.45;
    rig.armR.rotation.z = -1.45;
    rig.head.rotation.x = -0.15;
    rig.eyelidL.scale.y = 0.02;
    rig.eyelidR.scale.y = 0.02;
    rig.badgeSprite.position.y = 1.88;
  } else if (pose === 'celebrate') {
    const hop = Math.abs(Math.sin(elapsedSec * 8)) * 0.22;
    rig.pelvis.position.y = 0.56 + hop;
    rig.armL.rotation.x = -2.6;
    rig.armR.rotation.x = -2.6;
    rig.armL.rotation.z = 0.35;
    rig.armR.rotation.z = -0.35;
    rig.badgeSprite.position.y = 1.85;
  } else if (pose === 'coffee') {
    rig.armR.rotation.x = -0.95 + Math.sin(elapsedSec * 2.5) * 0.12;
    rig.forearmR.rotation.x = -0.8;
    rig.head.rotation.x = Math.sin(elapsedSec * 2.5) * 0.08;
  } else {
    // idle standing breath
    rig.torso.rotation.x = Math.sin(elapsedSec * 2) * 0.02;
  }
}

export function createCatRig(): CatRig {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const gTrack = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const mTrack = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const orangeMat = mTrack(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.72 }));
  const creamMat = mTrack(new THREE.MeshStandardMaterial({ color: 0xfff7ed, roughness: 0.78 }));
  const darkPatchMat = mTrack(new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.75 }));
  const pinkMat = mTrack(new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.5 }));
  const bellMat = mTrack(new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.85, roughness: 0.2 }));

  const root = new THREE.Group();
  const body = new THREE.Group();
  body.position.y = 0.18;
  root.add(body);

  const torso = new THREE.Mesh(gTrack(new RoundedBoxGeometry(0.24, 0.2, 0.4, 2, 0.08)), orangeMat);
  torso.castShadow = true;
  body.add(torso);
  // White chest belly & dark calico spot
  const belly = new THREE.Mesh(gTrack(new THREE.SphereGeometry(0.11, 10, 8)), creamMat);
  belly.position.set(0, -0.02, 0.06);
  body.add(belly);
  const spot = new THREE.Mesh(gTrack(new THREE.SphereGeometry(0.08, 8, 8)), darkPatchMat);
  spot.position.set(0.07, 0.06, -0.06);
  body.add(spot);

  // Tiny collar + gold bell
  const collar = new THREE.Mesh(gTrack(new THREE.TorusGeometry(0.1, 0.015, 6, 14)), pinkMat);
  collar.position.set(0, 0.03, 0.18);
  body.add(collar);
  const bell = new THREE.Mesh(gTrack(new THREE.SphereGeometry(0.024, 8, 8)), bellMat);
  bell.position.set(0, -0.06, 0.22);
  body.add(bell);

  // Head + pointed ears + eyes
  const head = new THREE.Group();
  head.position.set(0, 0.1, 0.22);
  body.add(head);
  const headMesh = new THREE.Mesh(gTrack(new THREE.SphereGeometry(0.13, 14, 12)), orangeMat);
  headMesh.castShadow = true;
  head.add(headMesh);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(gTrack(new THREE.ConeGeometry(0.045, 0.09, 4)), s === 1 ? darkPatchMat : orangeMat);
    ear.position.set(s * 0.08, 0.12, 0);
    ear.rotation.z = -s * 0.25;
    head.add(ear);
    const eye = new THREE.Mesh(gTrack(new THREE.SphereGeometry(0.018, 6, 6)), darkPatchMat);
    eye.position.set(s * 0.05, 0.02, 0.115);
    head.add(eye);
  }
  const nose = new THREE.Mesh(gTrack(new THREE.SphereGeometry(0.015, 6, 6)), pinkMat);
  nose.position.set(0, -0.01, 0.13);
  head.add(nose);

  // 4 little legs
  const legPivots: THREE.Group[] = [];
  for (const [lx, lz] of [[-0.08, 0.12], [0.08, 0.12], [-0.08, -0.12], [0.08, -0.12]]) {
    const lp = new THREE.Group();
    lp.position.set(lx, -0.06, lz);
    const paw = new THREE.Mesh(gTrack(new THREE.CapsuleGeometry(0.032, 0.08, 4, 6)), creamMat);
    paw.position.y = -0.06;
    lp.add(paw);
    body.add(lp);
    legPivots.push(lp);
  }

  // Multi-segment wagging tail
  const tailSegments: THREE.Group[] = [];
  let tailParent: THREE.Object3D = body;
  for (let i = 0; i < 3; i += 1) {
    const segPivot = new THREE.Group();
    segPivot.position.set(0, i === 0 ? 0.05 : 0.09, i === 0 ? -0.2 : 0);
    const seg = new THREE.Mesh(
      gTrack(new THREE.CapsuleGeometry(0.024, 0.08, 4, 6)),
      i === 2 ? creamMat : orangeMat,
    );
    seg.position.y = 0.05;
    segPivot.add(seg);
    tailParent.add(segPivot);
    tailSegments.push(segPivot);
    tailParent = segPivot;
  }

  const hitProxy = new THREE.Mesh(
    gTrack(new THREE.SphereGeometry(0.42, 8, 8)),
    mTrack(new THREE.MeshBasicMaterial({ visible: false })),
  );
  hitProxy.position.y = 0.22;
  hitProxy.userData = { hitKind: 'cat' };
  root.add(hitProxy);

  return {
    root,
    body,
    head,
    tailSegments,
    legPivots,
    hitProxy,
    dispose: () => {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
    },
  };
}

export function animateCatRig(cat: CatRig, sleeping: boolean, elapsedSec: number): void {
  if (sleeping) {
    cat.body.position.y = 0.1 + Math.sin(elapsedSec * 2) * 0.01;
    cat.body.scale.set(1.12, 0.85, 0.92);
    cat.head.rotation.set(0.25, 0.45, 0.15);
    cat.legPivots.forEach((lp) => {
      lp.rotation.x = 1.1;
    });
    cat.tailSegments.forEach((seg, idx) => {
      seg.rotation.x = -0.9;
      seg.rotation.z = Math.sin(elapsedSec * 2.5 + idx) * 0.18;
    });
  } else {
    cat.body.scale.set(1, 1, 1);
    cat.body.position.y = 0.18 + Math.abs(Math.sin(elapsedSec * 9)) * 0.03;
    cat.head.rotation.set(0, Math.sin(elapsedSec * 3) * 0.1, 0);
    cat.legPivots.forEach((lp, idx) => {
      const sign = idx === 0 || idx === 3 ? 1 : -1;
      lp.rotation.x = Math.sin(elapsedSec * 9) * 0.45 * sign;
    });
    cat.tailSegments.forEach((seg, idx) => {
      seg.rotation.x = idx === 0 ? -0.35 : 0.12;
      seg.rotation.z = Math.sin(elapsedSec * 6 + idx * 0.5) * 0.25;
    });
  }
}

export class Particle3DPool {
  public readonly group = new THREE.Group();
  private spritePool: THREE.Sprite[] = [];
  private textTextures = new Map<string, THREE.CanvasTexture>();

  private getSymbolTexture(text: string, color: string): THREE.CanvasTexture {
    const key = `${text}|${color}`;
    const existing = this.textTextures.get(key);
    if (existing) return existing;

    const canvas = document.createElement('canvas');
    canvas.width = 96;
    canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 96, 96);

    if (text === 'steam' || text === 'bubble') {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(48, 48, 28, 0, Math.PI * 2);
      ctx.fill();
      if (text === 'bubble') {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    } else {
      ctx.font = 'bold 52px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 8;
      ctx.strokeText(text, 48, 48);
      ctx.fillStyle = color;
      ctx.fillText(text, 48, 48);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.textTextures.set(key, tex);
    return tex;
  }

  public sync(particles: FloatingParticle[]): void {
    while (this.spritePool.length < particles.length) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
      sp.renderOrder = 12;
      this.group.add(sp);
      this.spritePool.push(sp);
    }

    for (let i = 0; i < this.spritePool.length; i += 1) {
      const sp = this.spritePool[i];
      if (i >= particles.length) {
        sp.visible = false;
        continue;
      }
      const p = particles[i];
      sp.visible = true;
      const x3d = p.x / 16 - 12.0;
      const z3d = p.y / 16 - 8.5;
      const lifeRatio = Math.max(0, Math.min(1, p.life / p.maxLife));
      const rise = (1 - lifeRatio) * 1.15;
      sp.position.set(x3d, 1.35 + rise, z3d);
      const scale = p.kind === 'steam' || p.kind === 'bubble' ? 0.24 : 0.42;
      sp.scale.setScalar(scale * (0.75 + (1 - lifeRatio) * 0.35));

      const sym = p.text || (p.kind === 'steam' ? 'steam' : p.kind === 'bubble' ? 'bubble' : '✦');
      const mat = sp.material as THREE.SpriteMaterial;
      const tex = this.getSymbolTexture(sym, p.color);
      if (mat.map !== tex) {
        mat.map = tex;
        mat.needsUpdate = true;
      }
      mat.opacity = lifeRatio;
    }
  }

  public dispose(): void {
    this.spritePool.forEach((sp) => (sp.material as THREE.Material).dispose());
    this.textTextures.forEach((t) => t.dispose());
    this.textTextures.clear();
  }
}
