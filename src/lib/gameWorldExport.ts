import type { HorusGameWorld } from './gameWorldTypes';

export function buildExportableGameHtml(world: HorusGameWorld): string {
  const safeTitle = (world.meta.title || 'Horus 3D Game').replace(/[<>]/g, '');
  const serializedWorld = JSON.stringify(world).replace(/<\/script>/gi, '<\\/script>');

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>${safeTitle}</title>
  <style>
    * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #070b12; font-family: system-ui, sans-serif; color: #fff; }
    #canvas-root { position: fixed; inset: 0; }
    #hud { position: fixed; inset: 0; pointer-events: none; z-index: 10; }
    .hud-chip { background: rgba(0,0,0,0.6); border: 1px solid rgba(255,255,255,0.16); border-radius: 10px; padding: 6px 12px; font-size: 13px; font-weight: 600; }
    #top-left { position: absolute; top: 14px; left: 14px; display: flex; flex-direction: column; gap: 8px; }
    #menu { position: fixed; inset: 0; z-index: 20; display: flex; flex-direction: column; align-items: center; justify-content: center; background: rgba(0,0,0,0.62); text-align: center; padding: 24px; }
    #menu button { margin-top: 16px; height: 46px; padding: 0 28px; border: 0; border-radius: 12px; font-weight: 700; font-size: 15px; cursor: pointer; background: ${world.ui.mainMenu.accentColor || '#f59e0b'}; color: #090d16; }
    #joystick { position: fixed; bottom: 22px; left: 22px; width: 112px; height: 112px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.28); background: rgba(0,0,0,0.45); pointer-events: auto; touch-action: none; display: flex; align-items: center; justify-content: center; }
    #knob { width: 44px; height: 44px; border-radius: 999px; background: rgba(255,255,255,0.32); border: 1px solid rgba(255,255,255,0.5); }
    #btns { position: fixed; bottom: 22px; right: 22px; display: flex; flex-wrap: wrap; gap: 10px; pointer-events: auto; max-width: 52vw; justify-content: flex-end; }
    .act-btn { min-width: 64px; height: 54px; padding: 0 14px; border-radius: 14px; border: 1px solid rgba(255,255,255,0.25); background: rgba(0,0,0,0.6); color: #fff; font-weight: 600; font-size: 12px; touch-action: none; }
    #interact-btn { position: fixed; bottom: 110px; left: 50%; transform: translateX(-50%); pointer-events: auto; display: none; height: 40px; padding: 0 16px; border-radius: 12px; border: 1px solid rgba(255,255,255,0.3); background: rgba(0,0,0,0.78); color: #fff; font-weight: 600; }
  </style>
</head>
<body>
  <div id="canvas-root"></div>
  <div id="hud">
    <div id="top-left">
      <div id="score-chip" class="hud-chip" style="display:${world.ui.hud.showScore ? 'inline-block' : 'none'}">${world.ui.hud.scoreLabel}: <span id="score-val">0</span></div>
    </div>
    <button id="interact-btn" type="button"></button>
    <div id="joystick" style="display:${world.controls.joystick.enabled ? 'flex' : 'none'}"><div id="knob"></div></div>
    <div id="btns"></div>
  </div>
  ${
    world.ui.mainMenu.enabled
      ? `<div id="menu"><h1>${safeTitle}</h1><p>${(world.ui.mainMenu.subtitle || '').replace(/[<>]/g, '')}</p><button id="play-btn">${(world.ui.mainMenu.playLabel || 'Mulai Main').replace(/[<>]/g, '')}</button></div>`
      : ''
  }

  <script type="module">
    import * as THREE from 'https://esm.sh/three@0.187.0';
    const WORLD = ${serializedWorld};

    const menuEl = document.getElementById('menu');
    if (menuEl) {
      document.getElementById('play-btn').addEventListener('click', () => { menuEl.style.display = 'none'; });
    }

    function hash2D(ix, iz, seed) {
      const n = Math.sin(ix * 127.1 + iz * 311.7 + seed * 74.7) * 43758.5453123;
      return n - Math.floor(n);
    }
    function valueNoise(x, z, seed) {
      const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
      const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
      const a = hash2D(ix, iz, seed), b = hash2D(ix + 1, iz, seed);
      const c = hash2D(ix, iz + 1, seed), d = hash2D(ix + 1, iz + 1, seed);
      return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
    }
    function fbm(x, z, seed, oct = 4) {
      let v = 0, amp = 0.5, freq = 1, norm = 0;
      for (let i = 0; i < oct; i++) {
        v += amp * (valueNoise(x * freq, z * freq, seed + i * 31) * 2 - 1);
        norm += amp; amp *= 0.5; freq *= 2.05;
      }
      return v / (norm || 1);
    }
    function groundHeightAt(x, z) {
      const t = WORLD.terrain;
      let h = 0;
      if (t.preset !== 'flat' || t.river.enabled) {
        if (t.preset === 'hills' || t.preset === 'snow') h = fbm(x * t.frequency, z * t.frequency, t.seed) * t.amplitude;
        else if (t.preset === 'mountains') h = Math.pow(1 - Math.abs(fbm(x * t.frequency * 0.85, z * t.frequency * 0.85, t.seed)), 1.7) * t.amplitude * 2.1;
        else if (t.preset === 'island') {
          const falloff = Math.max(0, 1 - Math.pow(Math.hypot(x, z) / (t.sizeMeters * 0.44), 1.8));
          h = (fbm(x * t.frequency, z * t.frequency, t.seed) + 0.65) * 0.7 * t.amplitude * 1.45 * falloff - (1 - falloff) * 4.5;
        } else if (t.preset === 'desert') {
          h = Math.sin(x * t.frequency * 2.2 + fbm(x * t.frequency, z * t.frequency, t.seed, 2) * 3) * t.amplitude * 0.55;
        }
        if (t.river.enabled) {
          const rx = Math.sin(z * 0.012 + t.seed * 0.01) * 36 + t.river.curveOffset;
          const d = Math.abs(x - rx), hw = Math.max(4, t.river.width * 0.5);
          if (d < hw * 2.2) {
            const k = Math.max(0, 1 - d / (hw * 2.2));
            h = THREE.MathUtils.lerp(h, (t.waterLevel ?? -0.8) - 2.6, k * k * (3 - 2 * k));
          }
        }
      }
      if (Array.isArray(WORLD.flattenZones)) {
        for (const zZone of WORLD.flattenZones) {
          const dist = Math.hypot(x - zZone.x, z - zZone.z);
          const outer = zZone.radius + Math.max(6, zZone.blendRadius);
          if (dist < outer) {
            const elev = zZone.elevation ?? 0.5;
            if (dist <= zZone.radius) h = elev;
            else {
              const k = 1 - (dist - zZone.radius) / (outer - zZone.radius);
              h = THREE.MathUtils.lerp(h, elev, k * k * (3 - 2 * k));
            }
          }
        }
      }
      return h;
    }

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(innerWidth, innerHeight);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    document.getElementById('canvas-root').appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(WORLD.meta.skyPreset === 'night' ? '#0b1224' : WORLD.meta.skyPreset === 'sunset' ? '#fb923c' : '#bae6fd');
    scene.fog = new THREE.FogExp2(scene.background, WORLD.meta.fogDensity || 0.0022);
    const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.25, 4500);

    scene.add(new THREE.HemisphereLight('#93c5fd', '#3f5e36', 0.85));
    const sun = new THREE.DirectionalLight('#fff5dc', 2.2);
    sun.castShadow = true;
    scene.add(sun, sun.target);

    const size = WORLD.terrain.sizeMeters;
    if (size > 0) {
      const segs = Math.min(160, Math.max(48, Math.round(size / 5)));
      const tGeo = new THREE.PlaneGeometry(size, size, segs, segs);
      tGeo.rotateX(-Math.PI / 2);
      const pos = tGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setY(i, groundHeightAt(pos.getX(i), pos.getZ(i)));
      tGeo.computeVertexNormals();
      const ground = new THREE.Mesh(tGeo, new THREE.MeshStandardMaterial({ color: WORLD.terrain.groundColor || '#4c7c44', roughness: 0.9 }));
      ground.receiveShadow = true;
      scene.add(ground);
    }

    if (Array.isArray(WORLD.roads)) {
      const rMat = new THREE.MeshStandardMaterial({ color: '#272c34', roughness: 0.88 });
      const swMat = new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.85 });
      for (const road of WORLD.roads) {
        const w = road.width || 8.5;
        for (let i = 0; i < road.points.length - 1; i++) {
          const [ax, az] = road.points[i], [bx, bz] = road.points[i + 1];
          const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
          if (len < 1) continue;
          const yaw = Math.atan2(dx, dz), gy = groundHeightAt((ax + bx) * 0.5, (az + bz) * 0.5);
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, len + 0.2), rMat);
          m.position.set((ax + bx) * 0.5, gy + 0.05, (az + bz) * 0.5);
          m.rotation.y = yaw;
          m.receiveShadow = true;
          scene.add(m);
          if (road.sidewalks !== false) {
            const nx = -dz / len, nz = dx / len;
            for (const side of [-1, 1]) {
              const sw = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.24, len + 0.2), swMat);
              sw.position.set((ax + bx) * 0.5 + nx * (w * 0.5 + 0.9) * side, gy + 0.1, (az + bz) * 0.5 + nz * (w * 0.5 + 0.9) * side);
              sw.rotation.y = yaw;
              scene.add(sw);
            }
          }
        }
      }
    }

    const waterY = WORLD.terrain.waterLevel ?? (WORLD.terrain.river.enabled ? -0.8 : null);
    if (waterY !== null) {
      const water = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600), new THREE.MeshStandardMaterial({ color: '#0ea5e9', transparent: true, opacity: 0.78 }));
      water.rotation.x = -Math.PI / 2;
      water.position.y = waterY;
      scene.add(water);
    }

    function seeded(s) { return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
    for (const sg of WORLD.scatterGroups) {
      const rand = seeded(sg.seed || 100);
      const pts = [];
      for (let i = 0; i < sg.count * 3 && pts.length < sg.count; i++) {
        const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * sg.areaRadius;
        const x = sg.center[0] + Math.cos(a) * r, z = sg.center[1] + Math.sin(a) * r;
        if (Math.abs(x) > size * 0.48 || Math.abs(z) > size * 0.48) continue;
        const y = groundHeightAt(x, z);
        if (sg.avoidWater !== false && waterY !== null && y <= waterY + 0.35) continue;
        pts.push({ x, y, z, s: sg.minScale + rand() * (sg.maxScale - sg.minScale), ry: rand() * Math.PI * 2 });
      }
      if (!pts.length) continue;
      const geo = sg.kind === 'rock' ? new THREE.DodecahedronGeometry(1.1, 0) : new THREE.ConeGeometry(1.5, 4.5, 8);
      const mat = new THREE.MeshStandardMaterial({ color: sg.color || (sg.kind === 'rock' ? '#78716c' : '#2d5a36'), roughness: 0.8 });
      const im = new THREE.InstancedMesh(geo, mat, pts.length);
      const d = new THREE.Object3D();
      pts.forEach((p, idx) => {
        d.position.set(p.x, p.y + (sg.kind === 'rock' ? 0.5 : 2.2) * p.s, p.z);
        d.rotation.set(0, p.ry, 0);
        d.scale.setScalar(p.s);
        d.updateMatrix();
        im.setMatrixAt(idx, d.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      scene.add(im);
    }

    const entities = [];
    for (const ent of WORLD.entities) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(ent.kind === 'car' ? 2.2 : 2.5, ent.kind === 'tower' ? 12 : 2, ent.kind === 'car' ? 4.4 : 2.5),
        new THREE.MeshStandardMaterial({ color: ent.color || '#e2e8f0', roughness: 0.5 })
      );
      const gy = ent.snapToGround ? groundHeightAt(ent.pos[0], ent.pos[2]) : 0;
      m.position.set(ent.pos[0], gy + ent.pos[1] + 1, ent.pos[2]);
      m.castShadow = true;
      scene.add(m);
      entities.push({ ent, mesh: m });
    }

    const playerPos = new THREE.Vector3(WORLD.player.spawnPos[0], groundHeightAt(WORLD.player.spawnPos[0], WORLD.player.spawnPos[2]) + 1, WORLD.player.spawnPos[2]);
    let vy = 0, grounded = true, yaw = 0, pitch = -0.15, joyX = 0, joyY = 0, jumpHeld = false, sprintHeld = false, score = 0;
    const keys = {};
    addEventListener('keydown', e => keys[e.code] = true);
    addEventListener('keyup', e => keys[e.code] = false);

    let drag = false, lx = 0, ly = 0;
    renderer.domElement.addEventListener('pointerdown', e => { drag = true; lx = e.clientX; ly = e.clientY; });
    addEventListener('pointermove', e => { if (!drag) return; yaw -= (e.clientX - lx) * 0.004; pitch = Math.max(-1.4, Math.min(1.4, pitch - (e.clientY - ly) * 0.004)); lx = e.clientX; ly = e.clientY; });
    addEventListener('pointerup', () => drag = false);

    const joyEl = document.getElementById('joystick'), knobEl = document.getElementById('knob');
    if (joyEl) {
      let jid = null;
      const upd = (cx, cy) => {
        const r = joyEl.getBoundingClientRect(), dx = cx - (r.left + r.width / 2), dy = cy - (r.top + r.height / 2);
        const maxR = r.width * 0.36, d = Math.hypot(dx, dy);
        const nx = d > maxR ? (dx / d) * maxR : dx, ny = d > maxR ? (dy / d) * maxR : dy;
        knobEl.style.transform = \`translate(\${nx}px,\${ny}px)\`;
        joyX = nx / maxR; joyY = -ny / maxR;
      };
      joyEl.addEventListener('pointerdown', e => { jid = e.pointerId; joyEl.setPointerCapture(jid); upd(e.clientX, e.clientY); });
      joyEl.addEventListener('pointermove', e => { if (jid === e.pointerId) upd(e.clientX, e.clientY); });
      joyEl.addEventListener('pointerup', () => { jid = null; joyX = 0; joyY = 0; knobEl.style.transform = 'translate(0,0)'; });
    }

    const btnsEl = document.getElementById('btns');
    for (const b of WORLD.controls.buttons) {
      const btn = document.createElement('button');
      btn.className = 'act-btn';
      btn.textContent = b.label;
      btn.addEventListener('pointerdown', () => { if (b.action === 'jump') jumpHeld = true; if (b.action === 'sprint') sprintHeld = true; });
      btn.addEventListener('pointerup', () => { if (b.action === 'jump') jumpHeld = false; if (b.action === 'sprint') sprintHeld = false; });
      btnsEl.appendChild(btn);
    }

    const clock = new THREE.Clock();
    function tick() {
      const dt = Math.min(clock.getDelta(), 0.08);
      const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + joyY;
      const right = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + joyX;
      const spd = (keys.ShiftLeft || sprintHeld) ? WORLD.player.sprintSpeed : WORLD.player.walkSpeed;
      const sY = Math.sin(yaw), cY = Math.cos(yaw);
      playerPos.x += (-sY * fwd + cY * right) * spd * dt;
      playerPos.z += (-cY * fwd - sY * right) * spd * dt;
      if ((keys.Space || jumpHeld) && grounded) { vy = WORLD.player.jumpForce; grounded = false; }
      vy -= WORLD.player.gravity * dt;
      playerPos.y += vy * dt;
      const gy = groundHeightAt(playerPos.x, playerPos.z);
      if (playerPos.y <= gy) { playerPos.y = gy; vy = 0; grounded = true; }

      for (const item of entities) {
        if (item.mesh.visible && item.ent.kind === 'coin' && item.mesh.position.distanceTo(playerPos) < 2.1) {
          item.mesh.visible = false;
          score += item.ent.interactive?.points || 10;
          const sv = document.getElementById('score-val');
          if (sv) sv.textContent = String(score);
        }
      }

      camera.position.set(playerPos.x, playerPos.y + 1.75, playerPos.z);
      camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
      sun.position.set(playerPos.x + 60, playerPos.y + 90, playerPos.z + 50);
      sun.target.position.copy(playerPos);
      renderer.render(scene, camera);
      requestAnimationFrame(tick);
    }
    tick();
    addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  </script>
</body>
</html>`;
}
