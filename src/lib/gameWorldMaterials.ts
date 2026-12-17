import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

type PbrKind =
  | 'grass'
  | 'desert'
  | 'snow'
  | 'asphalt'
  | 'sidewalk'
  | 'brick'
  | 'plaster'
  | 'roof_tile'
  | 'wood'
  | 'bark'
  | 'stone'
  | 'foliage';

const pbrCache = new Map<string, PbrTextureSet>();
let cachedWaterBump: THREE.CanvasTexture | null = null;

function makeDeterministicRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAniso: number,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, maxAniso);
  tex.needsUpdate = true;
  return tex;
}

export function getPbrTextures(
  kind: PbrKind,
  maxAniso = 4,
  repeatX = 1,
  repeatY = 1,
  tintHex?: string,
): PbrTextureSet {
  const key = `${kind}:${tintHex || 'def'}:${repeatX}x${repeatY}`;
  const existing = pbrCache.get(key);
  if (existing) return existing;

  const size = 512;
  const colCanvas = document.createElement('canvas');
  colCanvas.width = size;
  colCanvas.height = size;
  const ctx = colCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  const rand = makeDeterministicRand(kind.split('').reduce((a, c) => a + c.charCodeAt(0) * 31, 101));

  if (kind === 'grass') {
    ctx.fillStyle = '#d8e3cf';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    // Organic soil & lush meadow variation
    for (let i = 0; i < 420; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 10 + rand() * 34;
      const dark = rand() > 0.45;
      ctx.fillStyle = dark ? 'rgba(135, 165, 118, 0.16)' : 'rgba(235, 245, 222, 0.14)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      bctx.fillStyle = dark ? 'rgba(95,95,95,0.22)' : 'rgba(165,165,165,0.2)';
      bctx.beginPath();
      bctx.arc(x, y, r * 0.85, 0, Math.PI * 2);
      bctx.fill();
    }
    // Fine grass blades
    for (let i = 0; i < 9000; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const h = 3 + rand() * 8;
      const w = 1 + rand() * 1.4;
      const shade = Math.round(185 + (rand() - 0.5) * 65);
      ctx.fillStyle = `rgba(${shade - 18}, ${shade}, ${shade - 32}, 0.55)`;
      ctx.fillRect(x, y, w, h);
      const bv = Math.round(135 + rand() * 110);
      bctx.fillStyle = `rgba(${bv},${bv},${bv},0.55)`;
      bctx.fillRect(x, y, w, h);
    }
  } else if (kind === 'desert') {
    ctx.fillStyle = '#dfd0b0';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 2) {
      const wave = Math.sin((y / size) * Math.PI * 16) * 0.5 + 0.5;
      const l = Math.round(198 + wave * 34);
      ctx.fillStyle = `rgba(${l}, ${Math.round(l * 0.92)}, ${Math.round(l * 0.75)}, 0.42)`;
      ctx.fillRect(0, y, size, 2);
      const b = Math.round(90 + wave * 95);
      bctx.fillStyle = `rgb(${b},${b},${b})`;
      bctx.fillRect(0, y, size, 2);
    }
    for (let i = 0; i < 6000; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const v = Math.round(180 + rand() * 65);
      ctx.fillStyle = `rgba(${v},${v - 15},${v - 38},0.25)`;
      ctx.fillRect(x, y, 2, 2);
    }
  } else if (kind === 'snow') {
    ctx.fillStyle = '#eef4fa';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 4500; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1 + rand() * 3;
      const v = Math.round(220 + rand() * 35);
      ctx.fillStyle = `rgba(${v - 8},${v},${v + 5},0.35)`;
      ctx.fillRect(x, y, r, r);
      const bv = Math.round(115 + rand() * 75);
      bctx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
      bctx.fillRect(x, y, r + 1, r + 1);
    }
  } else if (kind === 'asphalt') {
    // Rich dark porous asphalt + edge lines + dashed center line (oriented along V)
    ctx.fillStyle = tintHex || '#272c34';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#787878';
    bctx.fillRect(0, 0, size, size);

    // Subtle wheel wear tracks
    ctx.fillStyle = 'rgba(15, 18, 24, 0.28)';
    ctx.fillRect(size * 0.2, 0, size * 0.16, size);
    ctx.fillRect(size * 0.64, 0, size * 0.16, size);

    // Aggregate gravel grain
    for (let i = 0; i < 16000; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const g = Math.round(25 + rand() * 55);
      ctx.fillStyle = `rgba(${g},${g + 2},${g + 6},0.42)`;
      ctx.fillRect(x, y, 1.8, 1.8);
      const bv = Math.round(70 + rand() * 140);
      bctx.fillStyle = `rgba(${bv},${bv},${bv},0.5)`;
      bctx.fillRect(x, y, 2, 2);
    }

    // Crisp white road edge lines
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(size * 0.045, 0, size * 0.022, size);
    ctx.fillRect(size * 0.933, 0, size * 0.022, size);

    // Center dashed yellow/amber road markings
    ctx.fillStyle = '#facc15';
    const dashCount = 4;
    const step = size / dashCount;
    for (let d = 0; d < dashCount; d += 1) {
      ctx.fillRect(size * 0.488, d * step + step * 0.18, size * 0.024, step * 0.56);
    }
  } else if (kind === 'sidewalk') {
    ctx.fillStyle = '#9ca3af';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#959595';
    bctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 6500; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const c = Math.round(132 + rand() * 48);
      ctx.fillStyle = `rgba(${c},${c},${c - 2},0.34)`;
      ctx.fillRect(x, y, 2.2, 2.2);
      const bv = Math.round(110 + rand() * 65);
      bctx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
      bctx.fillRect(x, y, 2, 2);
    }
    // Concrete slab joints
    ctx.strokeStyle = 'rgba(55, 65, 81, 0.55)';
    ctx.lineWidth = 3;
    bctx.strokeStyle = '#303030';
    bctx.lineWidth = 4;
    for (let g = 0; g <= size; g += size / 4) {
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(size, g);
      ctx.moveTo(g, 0);
      ctx.lineTo(g, size);
      ctx.stroke();

      bctx.beginPath();
      bctx.moveTo(0, g);
      bctx.lineTo(size, g);
      bctx.moveTo(g, 0);
      bctx.lineTo(g, size);
      bctx.stroke();
    }
  } else if (kind === 'brick' || kind === 'plaster') {
    const baseCol = new THREE.Color(tintHex || (kind === 'brick' ? '#b86b52' : '#ebe4d8'));
    const br = Math.round(baseCol.r * 255);
    const bg = Math.round(baseCol.g * 255);
    const bb = Math.round(baseCol.b * 255);
    ctx.fillStyle = `rgb(${br},${bg},${bb})`;
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#888888';
    bctx.fillRect(0, 0, size, size);

    if (kind === 'brick') {
      const rows = 12;
      const cols = 6;
      const rh = size / rows;
      const cw = size / cols;
      ctx.fillStyle = '#cbd5e1';
      bctx.fillStyle = '#303030';
      ctx.fillRect(0, 0, size, size);
      bctx.fillRect(0, 0, size, size);
      for (let r = 0; r < rows; r += 1) {
        const offset = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c += 1) {
          const shift = Math.round((rand() - 0.5) * 28);
          ctx.fillStyle = `rgb(${THREE.MathUtils.clamp(br + shift, 0, 255)},${THREE.MathUtils.clamp(
            bg + shift,
            0,
            255,
          )},${THREE.MathUtils.clamp(bb + shift, 0, 255)})`;
          ctx.fillRect(c * cw + offset + 3, r * rh + 3, cw - 6, rh - 6);

          const bv = Math.round(165 + rand() * 55);
          bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
          bctx.fillRect(c * cw + offset + 3, r * rh + 3, cw - 6, rh - 6);
        }
      }
    } else {
      for (let i = 0; i < 7000; i += 1) {
        const x = rand() * size;
        const y = rand() * size;
        const d = Math.round((rand() - 0.5) * 24);
        ctx.fillStyle = `rgba(${THREE.MathUtils.clamp(br + d, 0, 255)},${THREE.MathUtils.clamp(
          bg + d,
          0,
          255,
        )},${THREE.MathUtils.clamp(bb + d, 0, 255)},0.35)`;
        ctx.fillRect(x, y, 4, 4);
        const bv = Math.round(110 + rand() * 45);
        bctx.fillStyle = `rgba(${bv},${bv},${bv},0.35)`;
        bctx.fillRect(x, y, 4, 4);
      }
    }
  } else if (kind === 'roof_tile') {
    const baseCol = new THREE.Color(tintHex || '#8b3a24');
    const br = Math.round(baseCol.r * 255);
    const bg = Math.round(baseCol.g * 255);
    const bb = Math.round(baseCol.b * 255);
    ctx.fillStyle = `rgb(${br},${bg},${bb})`;
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#555555';
    bctx.fillRect(0, 0, size, size);

    const rows = 14;
    const cols = 10;
    const rh = size / rows;
    const cw = size / cols;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const shade = Math.round((rand() - 0.5) * 26);
        const grad = ctx.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
        grad.addColorStop(
          0,
          `rgb(${THREE.MathUtils.clamp(br + shade + 16, 0, 255)},${THREE.MathUtils.clamp(
            bg + shade + 12,
            0,
            255,
          )},${THREE.MathUtils.clamp(bb + shade + 10, 0, 255)})`,
        );
        grad.addColorStop(
          1,
          `rgb(${THREE.MathUtils.clamp(br + shade - 24, 0, 255)},${THREE.MathUtils.clamp(
            bg + shade - 20,
            0,
            255,
          )},${THREE.MathUtils.clamp(bb + shade - 18, 0, 255)})`,
        );
        ctx.fillStyle = grad;
        ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);

        const bgrad = bctx.createLinearGradient(0, r * rh, 0, (r + 1) * rh);
        bgrad.addColorStop(0, '#c8c8c8');
        bgrad.addColorStop(0.85, '#787878');
        bgrad.addColorStop(1, '#262626');
        bctx.fillStyle = bgrad;
        bctx.fillRect(c * cw + 1, r * rh, cw - 2, rh);
      }
    }
  } else if (kind === 'wood' || kind === 'bark') {
    const isBark = kind === 'bark';
    const baseCol = new THREE.Color(tintHex || (isBark ? '#5b402c' : '#8d6442'));
    const br = Math.round(baseCol.r * 255);
    const bg = Math.round(baseCol.g * 255);
    const bb = Math.round(baseCol.b * 255);
    ctx.fillStyle = `rgb(${br},${bg},${bb})`;
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    const strips = isBark ? 900 : 420;
    for (let i = 0; i < strips; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const w = isBark ? 2 + rand() * 5 : 2 + rand() * 4;
      const h = isBark ? 35 + rand() * 95 : 80 + rand() * 180;
      const d = Math.round((rand() - 0.5) * (isBark ? 48 : 34));
      ctx.fillStyle = `rgba(${THREE.MathUtils.clamp(br + d, 0, 255)},${THREE.MathUtils.clamp(
        bg + d,
        0,
        255,
      )},${THREE.MathUtils.clamp(bb + d, 0, 255)},0.45)`;
      ctx.fillRect(x, y, w, h);
      const bv = Math.round(70 + rand() * 145);
      bctx.fillStyle = `rgba(${bv},${bv},${bv},0.5)`;
      bctx.fillRect(x, y, w, h);
    }
  } else if (kind === 'stone') {
    ctx.fillStyle = tintHex || '#7b7f86';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 3600; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const s = 2 + rand() * 9;
      const v = Math.round(92 + rand() * 75);
      ctx.fillStyle = `rgba(${v},${v},${v + 4},0.3)`;
      ctx.fillRect(x, y, s, s * 0.8);
      const bv = Math.round(60 + rand() * 160);
      bctx.fillStyle = `rgba(${bv},${bv},${bv},0.4)`;
      bctx.fillRect(x, y, s, s * 0.8);
    }
  } else {
    // foliage
    ctx.fillStyle = tintHex || '#ffffff';
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#888888';
    bctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 3200; i += 1) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 3 + rand() * 7;
      const v = Math.round(185 + (rand() - 0.5) * 65);
      ctx.fillStyle = `rgba(${v - 18},${v},${v - 22},0.48)`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      const bv = Math.round(90 + rand() * 140);
      bctx.fillStyle = `rgba(${bv},${bv},${bv},0.45)`;
      bctx.beginPath();
      bctx.arc(x, y, r, 0, Math.PI * 2);
      bctx.fill();
    }
  }

  const set: PbrTextureSet = {
    map: finalizeTexture(colCanvas, true, maxAniso, repeatX, repeatY),
    bumpMap: finalizeTexture(bumpCanvas, false, maxAniso, repeatX, repeatY),
  };
  pbrCache.set(key, set);
  return set;
}

export function getWaterBumpTexture(maxAniso = 4): THREE.CanvasTexture {
  if (cachedWaterBump) return cachedWaterBump;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const h =
        Math.sin(u * 4 + Math.cos(v * 3)) * 0.4 +
        Math.cos(v * 5 - Math.sin(u * 2)) * 0.35 +
        Math.sin((u + v) * 7) * 0.25;
      const c = Math.round(128 + h * 90);
      const idx = (y * size + x) * 4;
      img.data[idx] = c;
      img.data[idx + 1] = c;
      img.data[idx + 2] = c;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  cachedWaterBump = finalizeTexture(canvas, false, maxAniso, 32, 32);
  return cachedWaterBump;
}

export function createCloudSkyTexture(
  topHex: string,
  midHex: string,
  horizonHex: string,
  isNight: boolean,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.36, midHex);
  grad.addColorStop(0.56, horizonHex);
  grad.addColorStop(1, horizonHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const rand = makeDeterministicRand(777);
  if (isNight) {
    for (let i = 0; i < 420; i += 1) {
      const x = rand() * w;
      const y = rand() * (h * 0.48);
      const r = 0.6 + rand() * 1.4;
      ctx.fillStyle = `rgba(255,255,255,${0.35 + rand() * 0.6})`;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Soft multi-puff atmospheric clouds
    for (let c = 0; c < 36; c += 1) {
      const cx = rand() * w;
      const cy = h * (0.14 + rand() * 0.3);
      const scale = 22 + rand() * 48;
      for (let p = 0; p < 7; p += 1) {
        const px = cx + (rand() - 0.5) * scale * 2.2;
        const py = cy + (rand() - 0.5) * scale * 0.42;
        const pr = scale * (0.4 + rand() * 0.5);
        const cgrad = ctx.createRadialGradient(px, py, pr * 0.1, px, py, pr);
        cgrad.addColorStop(0, 'rgba(255,255,255,0.42)');
        cgrad.addColorStop(0.6, 'rgba(248,250,252,0.16)');
        cgrad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = cgrad;
        ctx.beginPath();
        ctx.ellipse(px, py, pr * 1.45, pr * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}
