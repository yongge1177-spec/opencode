export type AgentRoleId = 'boss' | 'designer' | 'dev' | 'research' | 'qa';

export type CharacterPose =
  | 'idle'
  | 'walk'
  | 'work'
  | 'think'
  | 'sleep'
  | 'coffee'
  | 'startled'
  | 'celebrate';

export type FacingDir = 'down' | 'up' | 'left' | 'right';

export interface CharacterProfile {
  id: AgentRoleId;
  name: string;
  roleTitle: string;
  roomId: string;
  accentHex: string;
  idleFlavor: string;
}

export const CHARACTER_PROFILES: Record<AgentRoleId, CharacterProfile> = {
  boss: {
    id: 'boss',
    name: 'Bos Horus',
    roleTitle: 'Arsitek & Koordinator',
    roomId: 'boss',
    accentHex: '#F59E0B',
    idleFlavor: 'Tidur pulas di kursi direktur sambil memimpikan deadline tepat waktu',
  },
  designer: {
    id: 'designer',
    name: 'Rara',
    roleTitle: 'Desainer UI/UX & 3D',
    roomId: 'design',
    accentHex: '#EC4899',
    idleFlavor: 'Ketiduran di beanbag studio setelah merapikan palet warna',
  },
  dev: {
    id: 'dev',
    name: 'Bima',
    roleTitle: 'Lead Engineer',
    roomId: 'dev',
    accentHex: '#38BDF8',
    idleFlavor: 'Tertidur di atas keyboard mekanik sambil mendengkur pelan',
  },
  research: {
    id: 'research',
    name: 'Mina',
    roleTitle: 'Riset & Analis Data',
    roomId: 'research',
    accentHex: '#A78BFA',
    idleFlavor: 'Tertidur manis dengan buku referensi menutupi wajahnya',
  },
  qa: {
    id: 'qa',
    name: 'Koko',
    roleTitle: 'QA, Debug & Server',
    roomId: 'server',
    accentHex: '#10B981',
    idleFlavor: 'Tidur siang di ruang santai sambil menjaga bebek karet keberuntungan',
  },
};

interface CharacterStyle {
  outline: string;
  skin: string;
  skinShade: string;
  hair: string;
  hairHi: string;
  shirt: string;
  shirtShade: string;
  pants: string;
  shoes: string;
  hat?: string;
  hatShade?: string;
  tie?: string;
  glasses?: string;
  headphones?: string;
}

const CHARACTER_STYLES: Record<AgentRoleId, CharacterStyle> = {
  boss: {
    outline: '#1B1928',
    skin: '#FAD3B4',
    skinShade: '#E0AC86',
    hair: '#4B5563',
    hairHi: '#9CA3AF',
    shirt: '#27293D',
    shirtShade: '#191A28',
    pants: '#1E2030',
    shoes: '#141520',
    tie: '#DC2626',
    glasses: '#FBBF24',
  },
  designer: {
    outline: '#1F182A',
    skin: '#FCE0C8',
    skinShade: '#E6B795',
    hair: '#583329',
    hairHi: '#7C4B3E',
    shirt: '#FB7185',
    shirtShade: '#E11D48',
    pants: '#334155',
    shoes: '#475569',
    hat: '#0EA5E9',
    hatShade: '#0284C7',
    tie: '#FEF3C7',
  },
  dev: {
    outline: '#151B28',
    skin: '#F3C9A5',
    skinShade: '#D6A17B',
    hair: '#1E293B',
    hairHi: '#475569',
    shirt: '#3B82F6',
    shirtShade: '#1D4ED8',
    pants: '#1E293B',
    shoes: '#E2E8F0',
    headphones: '#22D3EE',
    glasses: '#67E8F9',
  },
  research: {
    outline: '#221B2E',
    skin: '#F8D4B8',
    skinShade: '#DFAD8A',
    hair: '#78350F',
    hairHi: '#B45309',
    shirt: '#F59E0B',
    shirtShade: '#D97706',
    pants: '#4C1D95',
    shoes: '#312E81',
    glasses: '#DDD6FE',
  },
  qa: {
    outline: '#162420',
    skin: '#EFC39E',
    skinShade: '#CE9A72',
    hair: '#292524',
    hairHi: '#57534E',
    shirt: '#10B981',
    shirtShade: '#047857',
    pants: '#374151',
    shoes: '#111827',
    hat: '#059669',
    hatShade: '#065F46',
    headphones: '#FDE047',
  },
};

const spriteCache = new Map<string, HTMLCanvasElement>();

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  w = 1,
  h = 1,
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [c, ctx];
}

export function getCharacterSprite(
  role: AgentRoleId,
  pose: CharacterPose,
  facing: FacingDir,
  frame: number,
): HTMLCanvasElement {
  const f = frame % 2;
  const key = `${role}:${pose}:${facing}:${f}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const s = CHARACTER_STYLES[role];
  const [canvas, ctx] = makeCanvas(16, 22);

  // Subtle ground shadow (drawn beneath feet)
  px(ctx, 4, 20, 'rgba(15, 23, 42, 0.22)', 8, 2);

  const bobY =
    pose === 'walk'
      ? f === 1
        ? -1
        : 0
      : pose === 'celebrate'
        ? f === 1
          ? -2
          : 0
        : pose === 'startled'
          ? -2
          : pose === 'sleep'
            ? f === 1
              ? 1
              : 0
            : pose === 'work'
              ? f === 1
                ? 1
                : 0
              : 0;

  const yOff = (pose === 'sleep' ? 2 : 0) + bobY;

  // Head & Hair (centered around x=4..11, y=2..10)
  // Top hair / hat
  if (role === 'designer') {
    // Cute tilted teal beret
    px(ctx, 4, 2 + yOff, s.outline, 7, 1);
    px(ctx, 3, 3 + yOff, s.hat!, 9, 2);
    px(ctx, 5, 2 + yOff, s.hat!, 5, 1);
    px(ctx, 4, 4 + yOff, s.hatShade!, 7, 1);
    px(ctx, 7, 1 + yOff, s.hatShade!, 2, 1);
  } else if (role === 'qa') {
    // Backwards cap
    px(ctx, 4, 2 + yOff, s.outline, 8, 1);
    px(ctx, 4, 3 + yOff, s.hat!, 8, 2);
    px(ctx, 11, 4 + yOff, s.hatShade!, 3, 1);
    px(ctx, 5, 3 + yOff, s.hatShade!, 2, 1);
  } else if (role === 'research') {
    // Cute top bun
    px(ctx, 6, 1 + yOff, s.outline, 4, 1);
    px(ctx, 6, 2 + yOff, s.hair, 4, 2);
    px(ctx, 7, 2 + yOff, s.hairHi, 2, 1);
    px(ctx, 4, 3 + yOff, s.hair, 8, 2);
  } else {
    px(ctx, 4, 2 + yOff, s.outline, 8, 1);
    px(ctx, 4, 3 + yOff, s.hair, 8, 2);
    px(ctx, 5, 3 + yOff, s.hairHi, 3, 1);
  }

  // Face / Head sides
  px(ctx, 3, 4 + yOff, s.outline, 1, 6);
  px(ctx, 12, 4 + yOff, s.outline, 1, 6);
  px(ctx, 4, 5 + yOff, s.skin, 8, 5);
  px(ctx, 4, 9 + yOff, s.skinShade, 8, 1);

  if (facing === 'up') {
    // Back of head covered in hair
    px(ctx, 4, 4 + yOff, s.hair, 8, 6);
    px(ctx, 5, 5 + yOff, s.hairHi, 4, 2);
  } else {
    // Side hair tufts
    px(ctx, 4, 4 + yOff, s.hair, 2, 2);
    px(ctx, 10, 4 + yOff, s.hair, 2, 2);
    if (role === 'designer') {
      px(ctx, 3, 5 + yOff, s.hair, 1, 4);
      px(ctx, 12, 5 + yOff, s.hair, 1, 4);
    }

    // Eyes & expressions
    const eyeShift = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
    if (pose === 'sleep') {
      px(ctx, 5 + eyeShift, 7 + yOff, s.outline, 2, 1);
      px(ctx, 9 + eyeShift, 7 + yOff, s.outline, 2, 1);
      // Peaceful blush
      px(ctx, 4, 8 + yOff, '#F472B6', 1, 1);
      px(ctx, 11, 8 + yOff, '#F472B6', 1, 1);
    } else if (pose === 'startled') {
      px(ctx, 5 + eyeShift, 6 + yOff, '#FFFFFF', 2, 2);
      px(ctx, 9 + eyeShift, 6 + yOff, '#FFFFFF', 2, 2);
      px(ctx, 5 + eyeShift, 7 + yOff, s.outline, 1, 1);
      px(ctx, 10 + eyeShift, 7 + yOff, s.outline, 1, 1);
      // Tiny O mouth
      px(ctx, 7 + eyeShift, 9 + yOff, s.outline, 2, 1);
    } else {
      // Normal crisp eyes with white shine
      px(ctx, 5 + eyeShift, 6 + yOff, s.outline, 2, 2);
      px(ctx, 9 + eyeShift, 6 + yOff, s.outline, 2, 2);
      px(ctx, 5 + eyeShift, 6 + yOff, '#FFFFFF', 1, 1);
      px(ctx, 9 + eyeShift, 6 + yOff, '#FFFFFF', 1, 1);
      if (pose === 'celebrate') {
        px(ctx, 7, 9 + yOff, '#EF4444', 2, 1);
      }
    }

    // Glasses / Specs
    if (s.glasses && pose !== 'sleep') {
      px(ctx, 4 + eyeShift, 6 + yOff, s.glasses, 1, 2);
      px(ctx, 7 + eyeShift, 7 + yOff, s.glasses, 2, 1);
      px(ctx, 11 + eyeShift, 6 + yOff, s.glasses, 1, 2);
    }
  }

  // Headphones (dev / qa)
  if (s.headphones) {
    px(ctx, 2, 5 + yOff, s.headphones, 1, 4);
    px(ctx, 13, 5 + yOff, s.headphones, 1, 4);
    if (role === 'dev') {
      px(ctx, 4, 2 + yOff, s.headphones, 8, 1);
    }
    if (role === 'qa') {
      px(ctx, 10, 8 + yOff, s.headphones, 3, 1);
    }
  }

  // Neck outline
  px(ctx, 4, 10 + yOff, s.outline, 8, 1);

  // Torso (y=11..16)
  px(ctx, 3, 11 + yOff, s.outline, 1, 6);
  px(ctx, 12, 11 + yOff, s.outline, 1, 6);
  px(ctx, 4, 11 + yOff, s.shirt, 8, 5);
  px(ctx, 4, 15 + yOff, s.shirtShade, 8, 1);

  // Outfit accents
  if (role === 'boss') {
    // Crisp white collar + red tie + gold badge
    px(ctx, 7, 11 + yOff, '#FFFFFF', 2, 1);
    px(ctx, 7, 12 + yOff, s.tie!, 2, 3);
    px(ctx, 10, 12 + yOff, '#FBBF24', 1, 1);
  } else if (role === 'designer') {
    // Cozy scarf
    px(ctx, 5, 11 + yOff, s.tie!, 6, 2);
    px(ctx, 9, 13 + yOff, s.tie!, 2, 2);
  } else if (role === 'dev') {
    // Hoodie strings
    px(ctx, 6, 11 + yOff, '#E0F2FE', 1, 3);
    px(ctx, 9, 11 + yOff, '#E0F2FE', 1, 3);
  } else if (role === 'research') {
    // Pocket detail
    px(ctx, 9, 13 + yOff, '#FEF3C7', 2, 2);
  }

  // Arms based on pose
  if (pose === 'work') {
    const handY = f === 0 ? 12 : 13;
    px(ctx, 2, handY + yOff, s.shirtShade, 2, 2);
    px(ctx, 12, (f === 0 ? 13 : 12) + yOff, s.shirtShade, 2, 2);
    px(ctx, 2, handY + 2 + yOff, s.skin, 2, 1);
    px(ctx, 12, (f === 0 ? 15 : 14) + yOff, s.skin, 2, 1);
  } else if (pose === 'celebrate') {
    px(ctx, 2, 8 + yOff, s.shirt, 2, 3);
    px(ctx, 12, 8 + yOff, s.shirt, 2, 3);
    px(ctx, 2, 7 + yOff, s.skin, 2, 1);
    px(ctx, 12, 7 + yOff, s.skin, 2, 1);
  } else if (pose === 'coffee') {
    px(ctx, 2, 12 + yOff, s.shirtShade, 2, 3);
    px(ctx, 12, 11 + yOff, s.shirtShade, 2, 3);
    // Tiny steaming mug
    px(ctx, 12, 13 + yOff, '#FFFFFF', 3, 3);
    px(ctx, 13, 13 + yOff, '#78350F', 1, 1);
  } else if (pose === 'think') {
    px(ctx, 2, 12 + yOff, s.shirtShade, 2, 3);
    px(ctx, 11, 10 + yOff, s.skin, 2, 2);
    px(ctx, 12, 12 + yOff, s.shirtShade, 2, 3);
  } else if (pose === 'walk') {
    const armShift = f === 0 ? 1 : -1;
    px(ctx, 2, 12 + armShift + yOff, s.shirtShade, 2, 3);
    px(ctx, 12, 12 - armShift + yOff, s.shirtShade, 2, 3);
    px(ctx, 2, 15 + armShift + yOff, s.skin, 2, 1);
    px(ctx, 12, 15 - armShift + yOff, s.skin, 2, 1);
  } else {
    px(ctx, 2, 12 + yOff, s.shirtShade, 2, 3);
    px(ctx, 12, 12 + yOff, s.shirtShade, 2, 3);
    px(ctx, 2, 15 + yOff, s.skin, 2, 1);
    px(ctx, 12, 15 + yOff, s.skin, 2, 1);
  }

  // Pants & Shoes (y=16..20)
  if (pose === 'walk') {
    const leftY = f === 0 ? 16 : 17;
    const rightY = f === 0 ? 17 : 16;
    px(ctx, 4, leftY + yOff, s.pants, 3, 3);
    px(ctx, 9, rightY + yOff, s.pants, 3, 3);
    px(ctx, 4, leftY + 3 + yOff, s.shoes, 3, 1);
    px(ctx, 9, rightY + 3 + yOff, s.shoes, 3, 1);
  } else {
    px(ctx, 4, 16 + yOff, s.pants, 3, 3);
    px(ctx, 9, 16 + yOff, s.pants, 3, 3);
    px(ctx, 4, 19 + yOff, s.shoes, 3, 2);
    px(ctx, 9, 19 + yOff, s.shoes, 3, 2);
  }

  spriteCache.set(key, canvas);
  return canvas;
}

export function getCatSprite(sleeping: boolean, frame: number): HTMLCanvasElement {
  const f = frame % 2;
  const key = `mochi:${sleeping ? 'sleep' : 'walk'}:${f}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const [canvas, ctx] = makeCanvas(14, 12);
  px(ctx, 2, 10, 'rgba(15, 23, 42, 0.2)', 10, 2);

  if (sleeping) {
    // Curled orange calico cat
    px(ctx, 3, 5, '#F97316', 8, 5);
    px(ctx, 4, 4, '#FB923C', 5, 2);
    px(ctx, 3, 3, '#EA580C', 2, 2); // ear
    px(ctx, 7, 3, '#EA580C', 2, 2); // ear
    px(ctx, 4, 7, '#FFF7ED', 5, 2); // white belly
    px(ctx, 4, 6, '#1E1B2E', 1, 1); // shut eye
    px(ctx, 6, 6, '#1E1B2E', 1, 1);
    // Tail wag
    px(ctx, 10, f === 0 ? 7 : 6, '#EA580C', 3, 2);
  } else {
    // Little trotting office cat
    const bob = f === 1 ? -1 : 0;
    px(ctx, 3, 5 + bob, '#F97316', 7, 4);
    px(ctx, 8, 3 + bob, '#FB923C', 4, 4);
    px(ctx, 8, 2 + bob, '#EA580C', 1, 1);
    px(ctx, 11, 2 + bob, '#EA580C', 1, 1);
    px(ctx, 9, 4 + bob, '#1E1B2E', 1, 1);
    px(ctx, 11, 4 + bob, '#1E1B2E', 1, 1);
    px(ctx, 2, 3 + bob, '#EA580C', 2, 3); // tail up
    px(ctx, 4, 9, '#FFF7ED', 2, f === 0 ? 2 : 1);
    px(ctx, 8, 9, '#FFF7ED', 2, f === 0 ? 1 : 2);
  }

  spriteCache.set(key, canvas);
  return canvas;
}

export function clearSpriteCache(): void {
  spriteCache.clear();
}
