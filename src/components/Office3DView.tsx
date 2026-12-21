import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Focus, Maximize2, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { ConnectedTimelineNode } from '../lib/thinkingTimeline';
import { OFFICE_ROOMS } from '../lib/pixelOffice/map';
import {
  ALL_AGENT_ROLES,
  createInitialOfficeState,
  mapNodesToAgentTasks,
  pokeAtWorldPos,
  stepOfficeSimulation,
  type OfficeSimState,
  type PokeSoundKind,
} from '../lib/pixelOffice/simulation';
import { CHARACTER_PROFILES, type AgentRoleId } from '../lib/pixelOffice/sprites';
import { createOfficeTexturePack } from '../lib/office3d/textures';
import { buildOfficeBuilding, simPixelTo3D } from '../lib/office3d/building';
import {
  animateAgentRig,
  animateCatRig,
  createAgentRig,
  createCatRig,
  facingToRotY,
  Particle3DPool,
  type AgentRig,
} from '../lib/office3d/characters';

interface Office3DViewProps {
  nodes: ConnectedTimelineNode[];
  isStreaming: boolean;
}

type CameraPreset = 'overview' | 'focus';

const _targetVec = new THREE.Vector3();
const _camPosVec = new THREE.Vector3();
const _ndc = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function playChipSound(kind: PokeSoundKind, ctxRef: { current: AudioContext | null }): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!ctxRef.current) ctxRef.current = new AudioCtx();
    const ctx = ctxRef.current;
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;

    const tone = (
      freqStart: number,
      freqEnd: number,
      start: number,
      dur: number,
      type: OscillatorType = 'triangle',
      vol = 0.05,
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now + start);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + start + dur);
      }
      gain.gain.setValueAtTime(vol, now + start);
      gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur);
    };

    switch (kind) {
      case 'cat':
        tone(520, 760, 0, 0.1, 'triangle', 0.055);
        tone(760, 560, 0.1, 0.14, 'triangle', 0.045);
        break;
      case 'coffee':
        tone(330, 440, 0, 0.07, 'sine', 0.045);
        tone(440, 620, 0.08, 0.09, 'sine', 0.045);
        break;
      case 'aquarium':
        tone(440, 660, 0, 0.07, 'sine', 0.045);
        tone(587, 880, 0.07, 0.08, 'sine', 0.045);
        tone(784, 1175, 0.15, 0.09, 'sine', 0.04);
        break;
      case 'arcade':
        tone(659, 659, 0, 0.06, 'square', 0.035);
        tone(784, 784, 0.06, 0.06, 'square', 0.035);
        tone(1319, 1319, 0.12, 0.06, 'square', 0.035);
        tone(1568, 1568, 0.18, 0.11, 'square', 0.035);
        break;
      case 'duck':
        tone(680, 920, 0, 0.07, 'sawtooth', 0.035);
        tone(900, 620, 0.08, 0.09, 'sawtooth', 0.035);
        break;
      case 'server':
        tone(880, 880, 0, 0.05, 'square', 0.03);
        tone(1174, 1174, 0.08, 0.07, 'square', 0.03);
        break;
      default:
        tone(523, 698, 0, 0.07, 'triangle', 0.045);
        break;
    }
  } catch {
    // Web Audio optional
  }
}

export function Office3DView({ nodes, isStreaming }: Office3DViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const simRef = useRef<OfficeSimState | null>(null);
  const nodesRef = useRef(nodes);
  const streamingRef = useRef(isStreaming);
  const audioCtxRef = useRef<AudioContext | null>(null);

  nodesRef.current = nodes;
  streamingRef.current = isStreaming;

  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('overview');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [selectedRole, setSelectedRole] = useState<AgentRoleId | null>(null);
  const [caption, setCaption] = useState<{ title: string; subtitle: string } | null>(null);

  const presetRef = useRef<CameraPreset>(cameraPreset);
  const selectedRoleRef = useRef<AgentRoleId | null>(selectedRole);
  const soundRef = useRef(soundEnabled);
  const cameraAnimatingRef = useRef(true);

  presetRef.current = cameraPreset;
  selectedRoleRef.current = selectedRole;
  soundRef.current = soundEnabled;

  const tasks = useMemo(() => mapNodesToAgentTasks(nodes, isStreaming), [nodes, isStreaming]);

  const activeRoles = useMemo(
    () => ALL_AGENT_ROLES.filter((r) => tasks[r].active),
    [tasks],
  );

  const fallbackCaption = useMemo(() => {
    const focusRole: AgentRoleId =
      selectedRole ||
      activeRoles[0] ||
      ALL_AGENT_ROLES.find((r) => tasks[r].workedThisTurn) ||
      'boss';
    const profile = CHARACTER_PROFILES[focusRole];
    const room = OFFICE_ROOMS.find((r) => r.id === profile.roomId);
    const task = tasks[focusRole];
    const stateLabel = task.active
      ? 'Sedang bekerja'
      : task.workedThisTurn
        ? 'Selesai bertugas'
        : 'Sedang tidur (Zzz)';
    return {
      title: `${profile.name} · ${room?.title || profile.roleTitle} · ${stateLabel}`,
      subtitle: task.actionText,
    };
  }, [selectedRole, activeRoles, tasks]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    if (!simRef.current) {
      simRef.current = createInitialOfficeState(nodesRef.current, streamingRef.current);
    }

    const isDark = document.documentElement.classList.contains('dark');
    const isSoftwareGl = detectSoftwareWebGL();
    const bgColorHex = isDark ? 0x0b101d : 0xdde7f3;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDark ? 1.12 : 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(300, container.clientWidth);
    const initH = Math.max(260, container.clientHeight);
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(bgColorHex);
    scene.fog = new THREE.Fog(bgColorHex, 28, 56);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    envScene.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.2, 120);
    camera.position.set(0, 17.5, 20.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 4.5;
    controls.maxDistance = 36;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.target.set(0, 0.4, 0.2);
    controls.update();

    const onControlStart = () => {
      cameraAnimatingRef.current = false;
    };
    controls.addEventListener('start', onControlStart);

    // 3-Point Warm/Cool Architectural Lighting Rig
    const hemiLight = new THREE.HemisphereLight(
      isDark ? 0x64748b : 0xe0f2fe,
      isDark ? 0x1e1b2e : 0x8b6f47,
      isDark ? 0.75 : 0.95,
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(isDark ? 0xfff3d6 : 0xfff7e8, isDark ? 1.5 : 2.1);
    keyLight.position.set(12, 20, 14);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 2048;
      keyLight.shadow.mapSize.height = 2048;
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 48;
      keyLight.shadow.camera.left = -15;
      keyLight.shadow.camera.right = 15;
      keyLight.shadow.camera.top = 15;
      keyLight.shadow.camera.bottom = -15;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, isDark ? 0.7 : 0.5);
    rimLight.position.set(-14, 10, -12);
    scene.add(rimLight);

    // Build Procedural Textures, 1-Building Architecture & Props
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = createOfficeTexturePack(maxAniso, isDark);
    const building = buildOfficeBuilding(textures, {
      dark: isDark,
      isSoftwareGl,
      maxAnisotropy: maxAniso,
    });
    scene.add(building.root);

    // Build Articulated 3D Characters + Mochi Cat + 3D Particle Pool
    const agentRigs = {} as Record<AgentRoleId, AgentRig>;
    const pickTargets: THREE.Object3D[] = [...building.hitProxies];

    for (const role of ALL_AGENT_ROLES) {
      const rig = createAgentRig(role);
      scene.add(rig.root);
      agentRigs[role] = rig;
      pickTargets.push(rig.hitProxy);
    }

    const catRig = createCatRig();
    scene.add(catRig.root);
    pickTargets.push(catRig.hitProxy);

    const particlePool = new Particle3DPool();
    scene.add(particlePool.group);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting Tap Interaction (ignores drags > 8px)
    const raycaster = new THREE.Raycaster();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 8) return;
      const rect = renderer.domElement.getBoundingClientRect();
      _ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

      raycaster.setFromCamera(_ndc, camera);
      const hits = raycaster.intersectObjects(pickTargets, false);
      if (hits.length === 0) return;

      const hit = hits[0].object;
      const data = hit.userData || {};
      const state = simRef.current;
      if (!state) return;

      let wx = 0;
      let wy = 0;
      if (data.hitKind === 'agent' && data.role) {
        const actor = state.agents[data.role as AgentRoleId];
        wx = actor.x;
        wy = actor.y;
      } else if (data.hitKind === 'cat') {
        wx = state.cat.x;
        wy = state.cat.y;
      } else if (typeof data.worldX === 'number' && typeof data.worldZ === 'number') {
        wx = (data.worldX + 12.0) * 16;
        wy = (data.worldZ + 8.5) * 16;
      } else {
        return;
      }

      const poke = pokeAtWorldPos(state, wx, wy);
      if (poke) {
        if (poke.selectedRole !== undefined) {
          setSelectedRole(poke.selectedRole);
        }
        setCaption({ title: poke.title, subtitle: poke.subtitle });
        if (soundRef.current) {
          playChipSound(poke.sound, audioCtxRef);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver for crisp layout adaptation
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.round(entry.contentRect.width));
        const h = Math.max(220, Math.round(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    // Animation & Simulation Loop with Software WebGL afterDraw Pacing
    const mediaQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let disposed = false;
    let frameId = 0;
    let lastTs = performance.now();
    let captionPoll = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      const state = simRef.current!;
      const reducedMotion = Boolean(mediaQuery?.matches);
      stepOfficeSimulation(state, dt, nodesRef.current, streamingRef.current, reducedMotion);

      const elapsedSec = state.elapsedMs / 1000;

      // Sync 3D Agents
      for (const role of ALL_AGENT_ROLES) {
        const actor = state.agents[role];
        const rig = agentRigs[role];
        const pos3D = simPixelTo3D(actor.x, actor.y);
        rig.root.position.set(pos3D.x, 0, pos3D.z);

        const targetRot = facingToRotY(actor.facing);
        // Shortest angular step
        let diff = targetRot - rig.root.rotation.y;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        rig.root.rotation.y += diff * Math.min(1, dt * 12);

        const napType: 'chair' | 'couch' =
          role === 'boss' || role === 'dev' ? 'chair' : 'couch';

        animateAgentRig(rig, actor.pose, elapsedSec, {
          active: actor.isActive,
          selected: selectedRoleRef.current === role,
          isError: actor.isError,
          napType,
        });
      }

      // Sync Mochi 3D Cat
      const catPos3D = simPixelTo3D(state.cat.x, state.cat.y);
      catRig.root.position.set(catPos3D.x, 0, catPos3D.z);
      catRig.root.rotation.y = facingToRotY(state.cat.facing);
      animateCatRig(catRig, state.cat.sleeping, elapsedSec);

      // Sync 3D Particles
      particlePool.sync(state.particles);

      // Live Building Props Animations (clock hands, koi swimming, server LEDs, rubber duck hop, fan)
      const nowDate = new Date();
      building.clockSecondHand.rotation.z = -(nowDate.getSeconds() / 60) * Math.PI * 2;
      building.clockMinuteHand.rotation.z = -(nowDate.getMinutes() / 60) * Math.PI * 2;

      const splashMult = state.props.aquariumSplashTimer > 0 ? 3.2 : 1.0;
      for (const koi of building.koiFish) {
        const s = Math.sin(elapsedSec * koi.speed * splashMult + koi.phase);
        koi.mesh.position.x = koi.baseX + s * 0.35;
        koi.mesh.rotation.y = Math.cos(elapsedSec * koi.speed * splashMult + koi.phase) >= 0 ? 0 : Math.PI;
      }

      const turboServer = state.props.serverBoostTimer > 0 || state.agents.qa.isActive;
      building.serverLeds.forEach((led, idx) => {
        const m = led.material as THREE.MeshStandardMaterial;
        const on = Math.sin(elapsedSec * (turboServer ? 14 : 3.5) + idx * 1.3) > 0;
        m.emissiveIntensity = on ? 1.5 : 0.15;
      });

      if (state.props.duckQuackTimer > 0) {
        building.duckGroup.position.y = 0.785 + Math.abs(Math.sin(elapsedSec * 14)) * 0.16;
        building.duckGroup.rotation.y = Math.sin(elapsedSec * 16) * 0.35;
      } else {
        building.duckGroup.position.y = 0.785;
        building.duckGroup.rotation.y = 0;
      }

      for (const blade of building.fanBlades) {
        blade.rotation.z += dt * (turboServer ? 14 : 6);
      }

      // Modulate monitor screen glow based on whether worker is awake
      building.monitorMats.boss.emissiveIntensity = state.agents.boss.isActive ? 1.0 : 0.3;
      building.monitorMats.design.emissiveIntensity = state.agents.designer.isActive ? 1.05 : 0.3;
      building.monitorMats.dev.emissiveIntensity = state.agents.dev.isActive ? 1.05 : 0.32;
      building.monitorMats.research.emissiveIntensity = state.agents.research.isActive ? 0.95 : 0.28;
      building.monitorMats.qa.emissiveIntensity = state.agents.qa.isActive ? 1.0 : 0.3;

      // Smooth Exponential Camera Damping for Preset Transitions
      if (cameraAnimatingRef.current) {
        if (presetRef.current === 'focus') {
          const targetRole =
            selectedRoleRef.current ||
            ALL_AGENT_ROLES.find((r) => state.agents[r].isActive) ||
            'boss';
          const focusActor = state.agents[targetRole];
          const f3D = simPixelTo3D(focusActor.x, focusActor.y);
          _targetVec.set(f3D.x, 0.85, f3D.z);
          _camPosVec.set(f3D.x + 2.6, 4.2, f3D.z + 5.2);
        } else {
          _targetVec.set(0, 0.4, 0.2);
          _camPosVec.set(0, 17.5, 20.5);
        }
        const lambda = reducedMotion ? 30 : 4.5;
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetVec.x, lambda, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetVec.y, lambda, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetVec.z, lambda, dt);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camPosVec.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camPosVec.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camPosVec.z, lambda, dt);
      }

      controls.update();
      renderer.render(scene, camera);

      captionPoll += dt;
      if (captionPoll >= 0.25) {
        captionPoll = 0;
        if (state.customCaption && state.elapsedMs <= state.customCaption.expiresAt) {
          setCaption({
            title: state.customCaption.title,
            subtitle: state.customCaption.subtitle,
          });
        } else {
          setCaption(null);
        }
      }

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    if (isSoftwareGl) {
      renderer.render(scene, camera);
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      building.dispose();
      textures.dispose();
      ALL_AGENT_ROLES.forEach((r) => agentRigs[r].dispose());
      catRig.dispose();
      particlePool.dispose();
      envRT.dispose();
      renderer.dispose();
    };
  }, []);

  const handleSelectCameraPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    cameraAnimatingRef.current = true;
  };

  const handleSelectRoleFromBar = (role: AgentRoleId) => {
    setSelectedRole(role);
    setCameraPreset('focus');
    cameraAnimatingRef.current = true;
    const state = simRef.current;
    if (state) {
      const actor = state.agents[role];
      state.selectedRole = role;
      const poke = pokeAtWorldPos(state, actor.x, actor.y - 2);
      if (poke) {
        setCaption({ title: poke.title, subtitle: poke.subtitle });
        if (soundEnabled) playChipSound(poke.sound, audioCtxRef);
      }
    }
  };

  const shownCaption = caption || fallbackCaption;

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* Compact Top Bar: Camera Controls & Audio Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="inline-flex items-center rounded-xl border border-zinc-200 dark:border-zinc-700/80 bg-zinc-100/80 dark:bg-zinc-800/70 p-0.5"
          role="group"
          aria-label="Kamera kantor 3D"
        >
          <button
            type="button"
            onClick={() => handleSelectCameraPreset('overview')}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              cameraPreset === 'overview'
                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>1 Gedung</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectCameraPreset('focus')}
            className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 text-xs font-medium transition-colors ${
              cameraPreset === 'focus'
                ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            <Focus className="h-3.5 w-3.5" />
            <span>Fokus 3D</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedRole(null);
              handleSelectCameraPreset('overview');
            }}
            aria-label="Reset sudut kamera"
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-800/70 px-2.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? 'Matikan suara efek' : 'Nyalakan suara efek'}
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-800/70 px-2.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-zinc-400" />}
            <span className="hidden sm:inline">{soundEnabled ? 'Suara' : 'Bisukan'}</span>
          </button>
        </div>
      </div>

      {/* Unobstructed 3D WebGL Viewport (Zero backdrop-blur overlays) */}
      <div className="relative h-[44dvh] min-h-[300px] max-h-[460px] w-full overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-700/80 bg-slate-950 shadow-sm">
        <div ref={mountRef} className="h-full w-full" />
      </div>

      {/* Unified Bottom Roster Controls */}
      <div className="grid grid-cols-5 gap-1.5">
        {ALL_AGENT_ROLES.map((role) => {
          const profile = CHARACTER_PROFILES[role];
          const task = tasks[role];
          const isSelected = selectedRole === role;
          const isWorking = task.active;
          return (
            <button
              key={role}
              type="button"
              onClick={() => handleSelectRoleFromBar(role)}
              className={`flex min-h-[44px] flex-col items-start justify-center rounded-xl border px-2 py-1.5 text-left transition-colors ${
                isSelected
                  ? 'border-zinc-900 dark:border-white bg-zinc-100 dark:bg-zinc-800'
                  : 'border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/70'
              }`}
            >
              <div className="flex w-full items-center gap-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-[2px]"
                  style={{ backgroundColor: profile.accentHex }}
                  aria-hidden="true"
                />
                <span className="truncate text-[11px] font-semibold text-zinc-900 dark:text-zinc-100">
                  {role === 'boss' ? 'Bos' : profile.name}
                </span>
              </div>
              <span className="mt-0.5 w-full truncate font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                {isWorking ? 'Kerja' : task.workedThisTurn ? 'Selesai' : 'Tidur'}
              </span>
            </button>
          );
        })}
      </div>

      {/* Unboxed Live Caption */}
      <div className="min-w-0 px-0.5 pt-0.5">
        <p className="text-[12.5px] font-semibold text-zinc-900 dark:text-zinc-100 break-words">
          {shownCaption.title}
        </p>
        <p className="mt-0.5 text-[13px] leading-snug text-zinc-600 dark:text-zinc-400 break-words">
          {shownCaption.subtitle}
        </p>
      </div>
    </div>
  );
}
