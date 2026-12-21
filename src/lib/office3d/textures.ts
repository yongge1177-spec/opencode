import * as THREE from 'three';

export interface OfficeTexturePack {
  mahoganyFloor: THREE.CanvasTexture;
  birchFloor: THREE.CanvasTexture;
  oakFloor: THREE.CanvasTexture;
  slateTile: THREE.CanvasTexture;
  checkerTile: THREE.CanvasTexture;
  serverTile: THREE.CanvasTexture;
  persianRug: THREE.CanvasTexture;
  pastelRug: THREE.CanvasTexture;
  bossScreen: THREE.CanvasTexture;
  designScreen: THREE.CanvasTexture;
  devCodeScreen: THREE.CanvasTexture;
  devTermScreen: THREE.CanvasTexture;
  researchScreen: THREE.CanvasTexture;
  qaScreen: THREE.CanvasTexture;
  arcadeScreen: THREE.CanvasTexture;
  whiteboard: THREE.CanvasTexture;
  moodboard: THREE.CanvasTexture;
  posterNoSlop: THREE.CanvasTexture;
  clockFace: THREE.CanvasTexture;
  skyBackdrop: THREE.CanvasTexture;
  dispose: () => void;
}

function makeTex(
  w: number,
  h: number,
  anisotropy: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeat?: [number, number],
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat[0], repeat[1]);
  }
  tex.needsUpdate = true;
  return tex;
}

function drawWoodPlanks(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  tones: string[],
  grout: string,
): void {
  ctx.fillStyle = grout;
  ctx.fillRect(0, 0, w, h);
  const rows = 8;
  const rowH = h / rows;
  for (let r = 0; r < rows; r += 1) {
    const offset = (r % 2) * (w / 3);
    const cols = 3;
    const colW = w / cols;
    for (let c = -1; c <= cols; c += 1) {
      const x = c * colW + offset;
      const y = r * rowH;
      const tone = tones[(r * 3 + c + 10) % tones.length];
      ctx.fillStyle = tone;
      ctx.fillRect(x + 1, y + 1, colW - 2, rowH - 2);
      // Subtle wood grain streaks
      ctx.fillStyle = 'rgba(0,0,0,0.06)';
      for (let g = 0; g < 5; g += 1) {
        ctx.fillRect(x + 4 + ((g * 17) % 30), y + 4 + g * 5, colW - 14, 1);
      }
    }
  }
}

export function createRoomSignTexture(title: string, accent: string, anisotropy: number): THREE.CanvasTexture {
  return makeTex(256, 64, anisotropy, (ctx, w, h) => {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 12, h);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 24px ui-sans-serif, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(title.toUpperCase(), 24, h / 2 + 1);
  });
}

export function createOfficeTexturePack(maxAnisotropy: number, dark: boolean): OfficeTexturePack {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  const mahoganyFloor = makeTex(
    256,
    256,
    aniso,
    (ctx, w, h) =>
      drawWoodPlanks(ctx, w, h, ['#6D3B22', '#7A4327', '#61331C', '#723E24'], '#3D1E10'),
    [3, 3],
  );

  const birchFloor = makeTex(
    256,
    256,
    aniso,
    (ctx, w, h) =>
      drawWoodPlanks(ctx, w, h, ['#E5CFAF', '#DFC6A3', '#ECD7B9', '#D8BD97'], '#B99C76'),
    [3, 3],
  );

  const oakFloor = makeTex(
    256,
    256,
    aniso,
    (ctx, w, h) =>
      drawWoodPlanks(ctx, w, h, ['#C79F70', '#BD9363', '#CFA87B', '#B58B5B'], '#8D673D'),
    [3, 3],
  );

  const slateTile = makeTex(
    256,
    256,
    aniso,
    (ctx, w, h) => {
      ctx.fillStyle = '#1E2530';
      ctx.fillRect(0, 0, w, h);
      const step = w / 4;
      for (let y = 0; y < 4; y += 1) {
        for (let x = 0; x < 4; x += 1) {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#2C3444' : '#262E3C';
          ctx.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
        }
      }
    },
    [3, 3],
  );

  const checkerTile = makeTex(
    256,
    256,
    aniso,
    (ctx, w, h) => {
      const step = w / 4;
      for (let y = 0; y < 4; y += 1) {
        for (let x = 0; x < 4; x += 1) {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#F3F4F6' : '#CBD5E1';
          ctx.fillRect(x * step, y * step, step, step);
          ctx.strokeStyle = 'rgba(100,116,139,0.22)';
          ctx.strokeRect(x * step, y * step, step, step);
        }
      }
    },
    [3, 3],
  );

  const serverTile = makeTex(
    256,
    256,
    aniso,
    (ctx, w, h) => {
      ctx.fillStyle = '#17212B';
      ctx.fillRect(0, 0, w, h);
      const step = w / 4;
      for (let y = 0; y < 4; y += 1) {
        for (let x = 0; x < 4; x += 1) {
          ctx.fillStyle = '#1F2C39';
          ctx.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
          // Perforated cooling dot pattern
          ctx.fillStyle = '#0F172A';
          for (let dy = 10; dy < step - 8; dy += 8) {
            for (let dx = 10; dx < step - 8; dx += 8) {
              ctx.fillRect(x * step + dx, y * step + dy, 3, 3);
            }
          }
        }
      }
    },
    [3, 3],
  );

  const persianRug = makeTex(512, 384, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#7F1D1D';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 14;
    ctx.strokeRect(18, 18, w - 36, h - 36);
    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 36, w - 72, h - 72);
    // Center medallion
    ctx.fillStyle = '#991B1B';
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, 110, 68, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#450A0A';
    ctx.beginPath();
    ctx.ellipse(w / 2, h / 2, 52, 32, 0, 0, Math.PI * 2);
    ctx.fill();
  });

  const pastelRug = makeTex(256, 256, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#FDF2F8';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#F472B6';
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.fillStyle = '#FCE7F3';
    for (let y = 32; y < h - 32; y += 28) {
      ctx.fillRect(28, y, w - 56, 10);
    }
  });

  const bossScreen = makeTex(256, 160, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, 0, w, 24);
    ctx.fillStyle = '#F59E0B';
    ctx.font = 'bold 12px ui-monospace, monospace';
    ctx.fillText('HORUS ORCHESTRATOR v3', 12, 16);
    // Architecture nodes
    const boxes = [
      { x: 20, y: 44, c: '#F59E0B', t: 'PLAN' },
      { x: 96, y: 44, c: '#EC4899', t: 'DESIGN' },
      { x: 172, y: 44, c: '#38BDF8', t: 'DEV' },
      { x: 96, y: 102, c: '#10B981', t: 'QA' },
    ];
    boxes.forEach((b) => {
      ctx.fillStyle = b.c;
      ctx.fillRect(b.x, b.y, 64, 34);
      ctx.fillStyle = '#0F172A';
      ctx.font = 'bold 11px ui-sans-serif, sans-serif';
      ctx.fillText(b.t, b.x + 12, b.y + 21);
    });
  });

  const designScreen = makeTex(256, 160, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#18181B';
    ctx.fillRect(0, 0, w, h);
    // Canvas artboard
    ctx.fillStyle = '#FAFAFA';
    ctx.fillRect(54, 18, 134, 124);
    ctx.fillStyle = '#EC4899';
    ctx.fillRect(66, 30, 110, 42);
    // Color wheel
    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.arc(92, 102, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FBBF24';
    ctx.beginPath();
    ctx.arc(146, 102, 18, 0, Math.PI * 2);
    ctx.fill();
    // Swatch sidebar
    ['#F43F5E', '#A855F7', '#0EA5E9', '#10B981', '#F59E0B'].forEach((c, idx) => {
      ctx.fillStyle = c;
      ctx.fillRect(198, 22 + idx * 24, 42, 16);
    });
  });

  const devCodeScreen = makeTex(256, 160, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#0B1120';
    ctx.fillRect(0, 0, w, h);
    // Sidebar
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, 46, h);
    // Code lines
    const colors = ['#38BDF8', '#A78BFA', '#34D399', '#FBBF24', '#E2E8F0'];
    for (let y = 16; y < h - 14; y += 11) {
      const indent = ((y * 7) % 3) * 14;
      ctx.fillStyle = colors[(y / 11) % colors.length | 0];
      ctx.fillRect(56 + indent, y, 42 + ((y * 13) % 110), 5);
    }
  });

  const devTermScreen = makeTex(256, 160, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#050811';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#10B981';
    ctx.font = 'bold 12px ui-monospace, monospace';
    ctx.fillText('$ npm run build', 12, 24);
    ctx.fillStyle = '#38BDF8';
    ctx.fillText('✓ 3D Rig Compiled', 12, 48);
    ctx.fillText('✓ Zero Errors', 12, 70);
    ctx.fillStyle = '#A7F3D0';
    for (let i = 0; i < 4; i += 1) {
      ctx.fillRect(12, 92 + i * 14, 180 - i * 24, 6);
    }
  });

  const researchScreen = makeTex(256, 160, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#FFFBEB';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#7C3AED';
    ctx.fillRect(0, 0, w, 24);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 11px ui-sans-serif, sans-serif';
    ctx.fillText('KNOWLEDGE & WEB GRAPH', 12, 16);
    // Graph lines
    ctx.strokeStyle = '#8B5CF6';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(46, 56);
    ctx.lineTo(126, 98);
    ctx.lineTo(206, 52);
    ctx.stroke();
    [
      [46, 56, '#A78BFA'],
      [126, 98, '#F59E0B'],
      [206, 52, '#10B981'],
    ].forEach(([cx, cy, c]) => {
      ctx.fillStyle = c as string;
      ctx.beginPath();
      ctx.arc(cx as number, cy as number, 16, 0, Math.PI * 2);
      ctx.fill();
    });
  });

  const qaScreen = makeTex(256, 160, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#071410';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let x = 0; x < w; x += 6) {
      const y = 86 + Math.sin(x * 0.08) * 24 + Math.cos(x * 0.19) * 10;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#10B981';
    ctx.font = 'bold 14px ui-monospace, monospace';
    ctx.fillText('TESTS: PASS 100%', 14, 28);
  });

  const arcadeScreen = makeTex(128, 128, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#090617';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#FACC15';
    ctx.font = 'bold 11px ui-monospace, monospace';
    ctx.fillText('1UP 99420', 18, 18);
    const alienColors = ['#F43F5E', '#A855F7', '#22D3EE'];
    for (let r = 0; r < 3; r += 1) {
      ctx.fillStyle = alienColors[r];
      for (let c = 0; c < 5; c += 1) {
        ctx.fillRect(16 + c * 22, 32 + r * 18, 12, 8);
      }
    }
    ctx.fillStyle = '#34D399';
    ctx.fillRect(54, 104, 20, 8);
    ctx.fillRect(62, 96, 4, 8);
  });

  const whiteboard = makeTex(512, 256, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 20px ui-sans-serif, sans-serif';
    ctx.fillText('ARSITEKTUR SISTEM HORUS', 24, 38);
    // Flowchart boxes
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = 4;
    ctx.strokeRect(32, 68, 110, 56);
    ctx.strokeStyle = '#EC4899';
    ctx.strokeRect(190, 68, 110, 56);
    ctx.strokeStyle = '#10B981';
    ctx.strokeRect(348, 68, 120, 56);
    // Sticky notes!
    const stickies = [
      { x: 40, y: 158, c: '#FEF08A' },
      { x: 118, y: 162, c: '#FBCFE8' },
      { x: 204, y: 154, c: '#BAE6FD' },
    ];
    stickies.forEach((s) => {
      ctx.fillStyle = s.c;
      ctx.fillRect(s.x, s.y, 56, 56);
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.fillRect(s.x + 8, s.y + 18, 38, 4);
      ctx.fillRect(s.x + 8, s.y + 30, 28, 4);
    });
  });

  const moodboard = makeTex(384, 256, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#B48356';
    ctx.fillRect(0, 0, w, h);
    const cards = [
      { x: 24, y: 24, cw: 96, ch: 96, c: '#EC4899' },
      { x: 140, y: 32, cw: 100, ch: 82, c: '#38BDF8' },
      { x: 260, y: 22, cw: 96, ch: 104, c: '#FDE047' },
      { x: 44, y: 140, cw: 132, ch: 88, c: '#F8FAFC' },
      { x: 200, y: 142, cw: 148, ch: 88, c: '#A78BFA' },
    ];
    cards.forEach((k) => {
      ctx.fillStyle = k.c;
      ctx.fillRect(k.x, k.y, k.cw, k.ch);
      ctx.fillStyle = '#DC2626';
      ctx.beginPath();
      ctx.arc(k.x + k.cw / 2, k.y + 8, 5, 0, Math.PI * 2);
      ctx.fill();
    });
  });

  const posterNoSlop = makeTex(192, 256, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#18181B';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = 'bold 28px ui-sans-serif, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ZERO', w / 2, 72);
    ctx.fillStyle = '#F59E0B';
    ctx.fillText('AI SLOP', w / 2, 112);
    ctx.fillStyle = '#94A3B8';
    ctx.font = 'bold 14px ui-monospace, monospace';
    ctx.fillText('CRAFT WITH DETAIL', w / 2, 166);
    ctx.fillStyle = '#10B981';
    ctx.fillRect(46, 192, 100, 10);
  });

  const clockFace = makeTex(128, 128, aniso, (ctx, w, h) => {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(64, 64, 56, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 12; i += 1) {
      const ang = (i / 12) * Math.PI * 2;
      const x1 = 64 + Math.cos(ang) * 42;
      const y1 = 64 + Math.sin(ang) * 42;
      const x2 = 64 + Math.cos(ang) * 50;
      const y2 = 64 + Math.sin(ang) * 50;
      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = i % 3 === 0 ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  });

  const skyBackdrop = makeTex(512, 256, aniso, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (dark) {
      grad.addColorStop(0, '#050816');
      grad.addColorStop(1, '#1E293B');
    } else {
      grad.addColorStop(0, '#38BDF8');
      grad.addColorStop(1, '#E0F2FE');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (dark) {
      ctx.fillStyle = '#FEF08A';
      for (let i = 0; i < 65; i += 1) {
        const sx = (i * 97) % w;
        const sy = (i * 53) % (h - 60);
        ctx.fillRect(sx, sy, (i % 3) + 1, (i % 3) + 1);
      }
      ctx.fillStyle = '#FDE047';
      ctx.beginPath();
      ctx.arc(410, 56, 22, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      [70, 210, 380].forEach((cx, i) => {
        ctx.beginPath();
        ctx.arc(cx, 58 + i * 12, 22, 0, Math.PI * 2);
        ctx.arc(cx + 22, 54 + i * 12, 26, 0, Math.PI * 2);
        ctx.arc(cx + 46, 60 + i * 12, 20, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // City skyline silhouettes
    const buildings = [38, 66, 48, 86, 54, 96, 44, 72, 60, 88, 50];
    const bw = w / buildings.length;
    buildings.forEach((bh, idx) => {
      const bx = idx * bw;
      const by = h - bh;
      ctx.fillStyle = dark ? '#0B1120' : '#64748B';
      ctx.fillRect(bx, by, bw - 3, bh);
      if (dark) {
        ctx.fillStyle = '#FBBF24';
        for (let wy = by + 8; wy < h - 10; wy += 12) {
          for (let wx = bx + 6; wx < bx + bw - 10; wx += 10) {
            if ((wx + wy + idx) % 3 !== 0) ctx.fillRect(wx, wy, 4, 5);
          }
        }
      }
    });
  });

  const all = [
    mahoganyFloor,
    birchFloor,
    oakFloor,
    slateTile,
    checkerTile,
    serverTile,
    persianRug,
    pastelRug,
    bossScreen,
    designScreen,
    devCodeScreen,
    devTermScreen,
    researchScreen,
    qaScreen,
    arcadeScreen,
    whiteboard,
    moodboard,
    posterNoSlop,
    clockFace,
    skyBackdrop,
  ];

  return {
    mahoganyFloor,
    birchFloor,
    oakFloor,
    slateTile,
    checkerTile,
    serverTile,
    persianRug,
    pastelRug,
    bossScreen,
    designScreen,
    devCodeScreen,
    devTermScreen,
    researchScreen,
    qaScreen,
    arcadeScreen,
    whiteboard,
    moodboard,
    posterNoSlop,
    clockFace,
    skyBackdrop,
    dispose: () => {
      all.forEach((t) => t.dispose());
    },
  };
}
