import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowUp,
  Box,
  Check,
  ChevronDown,
  Cpu,
  Layers,
  Play,
  Pause,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import * as THREE from 'three';
import { HORUS_MODELS, getHorusModelSpec } from '../lib/horusRouter';
import type { ModelOption } from '../lib/opencode';
import { BrandLogo } from './BrandLogo';
import { HorusModelAvatar } from './HorusModelAvatar';
import {
  ProceduralRigCharacter,
  AnimationClipType,
  ModelShapeType,
} from './ThreeRigModel';

// AI-Generated Comic Icons
import comicMeshIcon from '../assets/images/comic_mesh_icon_1797013238562.jpg';
import comicBoneIcon from '../assets/images/comic_bone_icon_1797013239318.jpg';
import comicWeightIcon from '../assets/images/comic_weight_icon_1797013240434.jpg';
import comicMaterialIcon from '../assets/images/comic_material_icon_1797013241450.jpg';
import comicAnimIcon from '../assets/images/comic_anim_icon_1797013240649.jpg';

interface ThreeAssetLabProps {
  open: boolean;
  onClose: () => void;
  selectedModel?: string;
  onSelectModel?: (m: string) => void;
  modelOptions?: ModelOption[];
}

type StudioPanel = 'mesh' | 'bones' | 'weights' | 'materials' | 'animation' | null;

export function ThreeAssetLab({
  open,
  onClose,
  selectedModel = 'horus/auto',
  onSelectModel,
  modelOptions = [],
}: ThreeAssetLabProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const characterRef = useRef<ProceduralRigCharacter | null>(null);

  // App & Input State
  const [currentModel, setCurrentModel] = useState<string>(selectedModel);
  const [inputText, setInputText] = useState('');
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  // Active Studio Control Panel
  const [activePanel, setActivePanel] = useState<StudioPanel>(null);

  // 3D Features State
  const [currentShape, setCurrentShape] = useState<ModelShapeType>('mecha');
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [showSkeleton, setShowSkeleton] = useState<boolean>(true);
  const [activeBone, setActiveBone] = useState<string>('spine');
  const [boneRotX, setBoneRotX] = useState<number>(0);
  const [boneRotY, setBoneRotY] = useState<number>(0);

  // Weight Painting State
  const [weightPaintActive, setWeightPaintActive] = useState<boolean>(false);
  const [brushRadius, setBrushRadius] = useState<number>(45);
  const [brushIntensity, setBrushIntensity] = useState<number>(0.85);

  // Material & Shader State
  const [matColor, setMatColor] = useState<string>('#e11d48');
  const [metalness, setMetalness] = useState<number>(0.75);
  const [roughness, setRoughness] = useState<number>(0.25);
  const [emissiveColor, setEmissiveColor] = useState<string>('#22050b');
  const [emissiveIntensity, setEmissiveIntensity] = useState<number>(0.2);

  // Animation State
  const [activeClip, setActiveClip] = useState<AnimationClipType>('idle');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [animSpeed, setAnimSpeed] = useState<number>(1.0);

  useEffect(() => {
    setCurrentModel(selectedModel);
  }, [selectedModel]);

  const activeSpec = getHorusModelSpec(currentModel) || HORUS_MODELS[0];
  const directModel = modelOptions.find((m) => `${m.providerID}/${m.modelID}` === currentModel);
  const activeLabel = activeSpec ? activeSpec.name : directModel ? directModel.modelName : currentModel;

  // 3D Scene Initialization
  useEffect(() => {
    if (!open || !mountRef.current) return;
    const container = mountRef.current;
    const width = container.clientWidth;
    const height = container.clientHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#05070B');

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Ambient & Directional Lighting Rig
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.25);
    scene.add(ambientLight);

    const redSpot = new THREE.DirectionalLight(0xe11d48, 3.2);
    redSpot.position.set(5, 8, 5);
    scene.add(redSpot);

    const cyanRim = new THREE.DirectionalLight(0x38bdf8, 2.4);
    cyanRim.position.set(-5, 4, -5);
    scene.add(cyanRim);

    // Primary Cyberpunk Grid Floor
    const gridHelper = new THREE.GridHelper(30, 30, 0xe11d48, 0x27272a);
    gridHelper.position.y = 0;
    scene.add(gridHelper);

    // Secondary Fine Grid
    const subGridHelper = new THREE.GridHelper(30, 60, 0x3f3f46, 0x18181b);
    subGridHelper.position.y = -0.005;
    scene.add(subGridHelper);

    // Instantiate Rigged 3D Character
    const character = new ProceduralRigCharacter();
    characterRef.current = character;
    scene.add(character.rootGroup);

    // Initial state sync
    character.setModelShape(currentShape);
    character.setSkeletonVisible(showSkeleton);
    character.setWeightPaintMode(weightPaintActive, activeBone);
    character.currentClip = activeClip;
    character.isPlaying = isPlaying;
    character.playbackSpeed = animSpeed;
    character.updateMaterialSettings({
      color: matColor,
      metalness,
      roughness,
      emissive: emissiveColor,
      emissiveIntensity,
      wireframe,
    });

    // Mobile Touch & Mouse Orbit Controls
    let isDragging = false;
    let isPanning = false;
    let previousMouseX = 0;
    let previousMouseY = 0;

    let touchStartX = 0;
    let touchStartY = 0;
    let initialPinchDistance = 0;

    let radius = 7.2;
    let theta = Math.PI / 4;
    let phi = Math.PI / 3.2;
    const target = new THREE.Vector3(0, 1.25, 0);

    const updateCamera = () => {
      camera.position.x = target.x + radius * Math.sin(phi) * Math.sin(theta);
      camera.position.y = target.y + radius * Math.cos(phi);
      camera.position.z = target.z + radius * Math.sin(phi) * Math.cos(theta);
      camera.lookAt(target);
    };
    updateCamera();

    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 2 || e.shiftKey) {
        isPanning = true;
      } else {
        isDragging = true;
      }
      previousMouseX = e.clientX;
      previousMouseY = e.clientY;
    };

    const onMouseMove = (e: MouseEvent) => {
      const deltaX = e.clientX - previousMouseX;
      const deltaY = e.clientY - previousMouseY;

      if (isDragging) {
        theta -= deltaX * 0.008;
        phi = Math.max(0.1, Math.min(Math.PI - 0.1, phi - deltaY * 0.008));
        updateCamera();
      } else if (isPanning) {
        const panSpeed = 0.005 * radius;
        const panX = new THREE.Vector3();
        const panY = new THREE.Vector3();
        panX.setFromMatrixColumn(camera.matrix, 0);
        panY.setFromMatrixColumn(camera.matrix, 1);
        target.addScaledVector(panX, -deltaX * panSpeed);
        target.addScaledVector(panY, deltaY * panSpeed);
        updateCamera();
      }
      previousMouseX = e.clientX;
      previousMouseY = e.clientY;
    };

    const onMouseUp = () => {
      isDragging = false;
      isPanning = false;
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      radius = Math.max(2.5, Math.min(16, radius + e.deltaY * 0.005));
      updateCamera();
    };

    // Mobile touch events
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        isDragging = true;
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      } else if (e.touches.length === 2) {
        isDragging = false;
        initialPinchDistance = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (isDragging && e.touches.length === 1) {
        const deltaX = e.touches[0].clientX - touchStartX;
        const deltaY = e.touches[0].clientY - touchStartY;
        theta -= deltaX * 0.01;
        phi = Math.max(0.1, Math.min(Math.PI - 0.1, phi - deltaY * 0.01));
        updateCamera();
        touchStartX = e.touches[0].clientX;
        touchStartY = e.touches[0].clientY;
      } else if (e.touches.length === 2) {
        const dist = Math.hypot(
          e.touches[0].clientX - e.touches[1].clientX,
          e.touches[0].clientY - e.touches[1].clientY,
        );
        const pinchDelta = initialPinchDistance - dist;
        radius = Math.max(2.5, Math.min(16, radius + pinchDelta * 0.03));
        updateCamera();
        initialPinchDistance = dist;
      }
    };

    const onTouchEnd = () => {
      isDragging = false;
    };

    const domElem = renderer.domElement;
    domElem.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    domElem.addEventListener('wheel', onWheel, { passive: false });
    domElem.addEventListener('touchstart', onTouchStart, { passive: true });
    domElem.addEventListener('touchmove', onTouchMove, { passive: true });
    domElem.addEventListener('touchend', onTouchEnd);

    let animationFrameId: number;
    let lastTime = performance.now();

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);
      const now = performance.now();
      const delta = Math.min((now - lastTime) / 1000, 0.1);
      lastTime = now;

      character.updateAnimation(delta);
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelAnimationFrame(animationFrameId);
      window.removeEventListener('resize', handleResize);
      domElem.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      domElem.removeEventListener('wheel', onWheel);
      domElem.removeEventListener('touchstart', onTouchStart);
      domElem.removeEventListener('touchmove', onTouchMove);
      domElem.removeEventListener('touchend', onTouchEnd);
      renderer.dispose();
    };
  }, [open]);

  // Sync controls to 3D character instance
  const handleShapeChange = (shape: ModelShapeType) => {
    setCurrentShape(shape);
    characterRef.current?.setModelShape(shape);
  };

  const handleWireframeToggle = (val: boolean) => {
    setWireframe(val);
    characterRef.current?.updateMaterialSettings({ wireframe: val });
  };

  const handleSkeletonToggle = (val: boolean) => {
    setShowSkeleton(val);
    characterRef.current?.setSkeletonVisible(val);
  };

  const handleWeightPaintToggle = (val: boolean) => {
    setWeightPaintActive(val);
    characterRef.current?.setWeightPaintMode(val, activeBone);
  };

  const handleBoneSelect = (bName: string) => {
    setActiveBone(bName);
    characterRef.current?.setWeightPaintMode(weightPaintActive, bName);
  };

  const handleBoneRotation = (axis: 'x' | 'y', val: number) => {
    if (axis === 'x') setBoneRotX(val);
    if (axis === 'y') setBoneRotY(val);

    const joint = characterRef.current?.joints.get(activeBone);
    if (joint) {
      if (axis === 'x') joint.mesh.rotation.x = joint.initialRotation.x + val;
      if (axis === 'y') joint.mesh.rotation.y = joint.initialRotation.y + val;
      characterRef.current?.updateSkeletonVisualizer();
    }
  };

  const handleResetPose = () => {
    setBoneRotX(0);
    setBoneRotY(0);
    characterRef.current?.resetPose();
  };

  const handleMaterialColorChange = (hex: string) => {
    setMatColor(hex);
    characterRef.current?.updateMaterialSettings({ color: hex });
  };

  const handleMetalnessChange = (val: number) => {
    setMetalness(val);
    characterRef.current?.updateMaterialSettings({ metalness: val });
  };

  const handleRoughnessChange = (val: number) => {
    setRoughness(val);
    characterRef.current?.updateMaterialSettings({ roughness: val });
  };

  const handleEmissiveChange = (hex: string, intensity: number) => {
    setEmissiveColor(hex);
    setEmissiveIntensity(intensity);
    characterRef.current?.updateMaterialSettings({
      emissive: hex,
      emissiveIntensity: intensity,
    });
  };

  const handleClipChange = (clip: AnimationClipType) => {
    setActiveClip(clip);
    if (characterRef.current) {
      characterRef.current.currentClip = clip;
    }
  };

  const handlePlayPause = () => {
    const next = !isPlaying;
    setIsPlaying(next);
    if (characterRef.current) {
      characterRef.current.isPlaying = next;
    }
  };

  const handleSpeedChange = (spd: number) => {
    setAnimSpeed(spd);
    if (characterRef.current) {
      characterRef.current.playbackSpeed = spd;
    }
  };

  const handleSelectModelItem = (modelId: string) => {
    setCurrentModel(modelId);
    if (onSelectModel) {
      onSelectModel(modelId);
    }
    setModelMenuOpen(false);
  };

  const handleSendPrompt = () => {
    const raw = inputText.trim().toLowerCase();
    if (!raw) return;

    // Smart prompt handling for 3D modeling
    if (raw.includes('tulang') || raw.includes('rig') || raw.includes('skeleton')) {
      setActivePanel('bones');
      handleSkeletonToggle(true);
    } else if (raw.includes('weight') || raw.includes('skin') || raw.includes('cat')) {
      setActivePanel('weights');
      handleWeightPaintToggle(true);
    } else if (raw.includes('jalan') || raw.includes('walk')) {
      setActivePanel('animation');
      handleClipChange('walk');
    } else if (raw.includes('tarung') || raw.includes('combat') || raw.includes('pose')) {
      setActivePanel('animation');
      handleClipChange('combat');
    } else if (raw.includes('warna') || raw.includes('material') || raw.includes('emas') || raw.includes('cyan')) {
      setActivePanel('materials');
      if (raw.includes('emas') || raw.includes('gold')) handleMaterialColorChange('#f59e0b');
      if (raw.includes('cyan') || raw.includes('biru')) handleMaterialColorChange('#38bdf8');
    } else if (raw.includes('wireframe') || raw.includes('mesh')) {
      setActivePanel('mesh');
      handleWireframeToggle(true);
    }

    setInputText('');
  };

  // Right vertical dock buttons list
  const dockButtons = [
    {
      id: 'mesh' as StudioPanel,
      label: 'Mesh & Geometri',
      sub: 'Topologi & Poligon',
      image: comicMeshIcon,
      color: '#38bdf8',
    },
    {
      id: 'bones' as StudioPanel,
      label: 'Rangka & Tulang',
      sub: 'Armature & Joints',
      image: comicBoneIcon,
      color: '#e11d48',
    },
    {
      id: 'weights' as StudioPanel,
      label: 'Weight Painting',
      sub: 'Heatmap Skinning',
      image: comicWeightIcon,
      color: '#10b981',
    },
    {
      id: 'materials' as StudioPanel,
      label: 'Material PBR',
      sub: 'Shader & Glow',
      image: comicMaterialIcon,
      color: '#f59e0b',
    },
    {
      id: 'animation' as StudioPanel,
      label: 'Animasi 3D',
      sub: 'Clips & Motion',
      image: comicAnimIcon,
      color: '#ec4899',
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex flex-col bg-[#05070B] text-zinc-100 overflow-hidden select-none"
        >
          {/* Top Bar - Clean & Minimal Studio Header */}
          <div className="absolute top-4 left-4 z-20 flex items-center gap-3 pointer-events-auto">
            <div className="flex items-center gap-2 rounded-2xl border border-zinc-800/80 bg-[#0B0F17]/85 backdrop-blur-xl px-3.5 py-2 shadow-lg">
              <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
              <span className="text-xs font-bold tracking-wider uppercase text-zinc-200">
                Horus 3D Studio Lab
              </span>
              <span className="text-[10px] text-zinc-500 font-mono">v2.5 PBR</span>
            </div>
          </div>

          <div className="absolute top-4 right-4 z-20 pointer-events-auto">
            <button
              type="button"
              onClick={onClose}
              className="flex h-11 w-11 items-center justify-center rounded-2xl border border-zinc-800/80 bg-[#0B0F17]/85 backdrop-blur-xl text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors shadow-lg"
              title="Tutup Studio"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Fullscreen 3D Viewport with Touch & Mouse Controls */}
          <div
            ref={mountRef}
            className="flex-1 w-full h-full cursor-grab active:cursor-grabbing touch-none"
          />

          {/* RIGHT SIDE VERTICAL TOOLBAR - Arranged Vertically with Comic Art Badges */}
          <div className="fixed right-3.5 top-1/2 -translate-y-1/2 z-40 flex flex-col items-center gap-3 pointer-events-auto">
            {dockButtons.map((btn) => {
              const isActive = activePanel === btn.id;
              return (
                <div key={btn.id} className="relative group flex items-center justify-end">
                  {/* Tooltip on left */}
                  <div className="pointer-events-none absolute right-16 hidden md:block opacity-0 group-hover:opacity-100 transition-opacity bg-zinc-950/90 border border-zinc-800 px-2.5 py-1 rounded-xl text-right whitespace-nowrap shadow-xl">
                    <div className="text-xs font-semibold text-zinc-100">{btn.label}</div>
                    <div className="text-[10px] text-zinc-400">{btn.sub}</div>
                  </div>

                  {/* Comic Art Badge Button */}
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.08 }}
                    whileTap={{ scale: 0.92 }}
                    onClick={() => setActivePanel(isActive ? null : btn.id)}
                    className={`relative flex h-13 w-13 md:h-14 md:w-14 items-center justify-center rounded-full p-0.5 transition-all duration-200 shadow-2xl ${
                      isActive
                        ? 'ring-2 ring-red-500 ring-offset-2 ring-offset-[#05070B] scale-105'
                        : 'border border-zinc-700/80 hover:border-zinc-500'
                    }`}
                    style={{
                      boxShadow: isActive ? `0 0 20px ${btn.color}77` : 'none',
                    }}
                    aria-label={btn.label}
                  >
                    <img
                      src={btn.image}
                      alt={btn.label}
                      className="h-full w-full rounded-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />

                    {/* Active Corner Dot */}
                    {isActive && (
                      <span
                        className="absolute bottom-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-[#05070B]"
                        style={{ backgroundColor: btn.color }}
                      />
                    )}
                  </motion.button>
                </div>
              );
            })}
          </div>

          {/* ACTIVE STUDIO DRAWER / CONTROL PANEL (High-Tech 3D Inspector) */}
          <AnimatePresence>
            {activePanel && (
              <motion.div
                initial={{ opacity: 0, x: 40, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: 40, scale: 0.96 }}
                transition={{ duration: 0.18 }}
                className="fixed right-20 top-18 bottom-28 z-40 w-80 md:w-92 overflow-y-auto rounded-3xl border border-zinc-800/90 bg-[#0B0F17]/95 p-4.5 backdrop-blur-2xl shadow-2xl space-y-4 no-scrollbar"
              >
                {/* Panel Header */}
                <div className="flex items-center justify-between pb-3 border-b border-zinc-800/80">
                  <div className="flex items-center gap-3">
                    <img
                      src={dockButtons.find((b) => b.id === activePanel)?.image}
                      alt="Icon"
                      className="h-10 w-10 rounded-full border border-zinc-700 object-cover shadow-md"
                    />
                    <div>
                      <h3 className="text-sm font-bold text-white tracking-wide">
                        {dockButtons.find((b) => b.id === activePanel)?.label}
                      </h3>
                      <p className="text-[11px] text-zinc-400">
                        {dockButtons.find((b) => b.id === activePanel)?.sub}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActivePanel(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-900 text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* --- 1. MESH & GEOMETRI PANEL --- */}
                {activePanel === 'mesh' && (
                  <div className="space-y-4">
                    {/* Model Switcher */}
                    <div>
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 block mb-2">
                        Pilih Objek 3D
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { id: 'mecha', label: 'Cyber Mecha', icon: Cpu },
                          { id: 'sphere', label: 'Poly Sphere', icon: Box },
                          { id: 'torus', label: 'Torus Knot', icon: Layers },
                          { id: 'cube', label: 'Cyber Cube', icon: Box },
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleShapeChange(m.id as ModelShapeType)}
                            className={`flex items-center gap-2 rounded-xl p-2.5 text-xs font-medium border transition-colors ${
                              currentShape === m.id
                                ? 'border-red-500/80 bg-red-950/30 text-white font-semibold'
                                : 'border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800'
                            }`}
                          >
                            <m.icon className="h-4 w-4 text-red-500 shrink-0" />
                            <span className="truncate">{m.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Wireframe & Topology Toggle */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs font-semibold text-zinc-200">Mode Wireframe</div>
                          <div className="text-[10px] text-zinc-400">Tampilkan garis poligon edge</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleWireframeToggle(!wireframe)}
                          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                            wireframe ? 'bg-red-600' : 'bg-zinc-800'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                              wireframe ? 'translate-x-6' : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* Mesh Stats */}
                    <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-3 space-y-2 text-xs">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Statistik Topologi
                      </div>
                      <div className="flex justify-between text-zinc-300">
                        <span>Vertices</span>
                        <span className="font-mono text-cyan-400">2,480</span>
                      </div>
                      <div className="flex justify-between text-zinc-300">
                        <span>Polygons (Tris)</span>
                        <span className="font-mono text-cyan-400">4,960</span>
                      </div>
                      <div className="flex justify-between text-zinc-300">
                        <span>Bones Artikulasi</span>
                        <span className="font-mono text-red-400">14 Rangka</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* --- 2. RANGKA & TULANG (ARMATURE & RIG) PANEL --- */}
                {activePanel === 'bones' && (
                  <div className="space-y-4">
                    {/* Skeleton Toggle */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-zinc-200">Tampilkan Rangka Tulang</div>
                        <div className="text-[10px] text-zinc-400">Visualizer node dan garis sendi 3D</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSkeletonToggle(!showSkeleton)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                          showSkeleton ? 'bg-red-600' : 'bg-zinc-800'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            showSkeleton ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Joint Bone Selector */}
                    <div>
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 block mb-2">
                        Pilih Sendi / Tulang
                      </label>
                      <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto no-scrollbar p-1">
                        {[
                          { id: 'spine', label: 'Tulang Belakang' },
                          { id: 'chest', label: 'Dada Core' },
                          { id: 'head', label: 'Kepala & Leher' },
                          { id: 'shoulder_R', label: 'Bahu Kanan' },
                          { id: 'upperArm_R', label: 'Lengan Atas Kanan' },
                          { id: 'forearm_R', label: 'Lengan Bawah Kanan' },
                          { id: 'shoulder_L', label: 'Bahu Kiri' },
                          { id: 'upperArm_L', label: 'Lengan Atas Kiri' },
                          { id: 'forearm_L', label: 'Lengan Bawah Kiri' },
                          { id: 'thigh_R', label: 'Paha Kanan' },
                          { id: 'calf_R', label: 'Lutut Kanan' },
                          { id: 'thigh_L', label: 'Paha Kiri' },
                          { id: 'calf_L', label: 'Lutut Kiri' },
                        ].map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => handleBoneSelect(b.id)}
                            className={`rounded-xl px-2.5 py-2 text-left text-xs transition-colors truncate ${
                              activeBone === b.id
                                ? 'bg-red-600/90 text-white font-semibold'
                                : 'bg-zinc-900/80 text-zinc-300 hover:bg-zinc-800'
                            }`}
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Manual Joint Rotation */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-200">Rotasi Sendi (Pitch X)</span>
                        <span className="text-xs font-mono text-red-400">{boneRotX.toFixed(2)} rad</span>
                      </div>
                      <input
                        type="range"
                        min="-1.5"
                        max="1.5"
                        step="0.05"
                        value={boneRotX}
                        onChange={(e) => handleBoneRotation('x', parseFloat(e.target.value))}
                        className="w-full accent-red-500 cursor-pointer"
                      />

                      <div className="flex items-center justify-between pt-1">
                        <span className="text-xs font-semibold text-zinc-200">Rotasi Sendi (Yaw Y)</span>
                        <span className="text-xs font-mono text-cyan-400">{boneRotY.toFixed(2)} rad</span>
                      </div>
                      <input
                        type="range"
                        min="-1.5"
                        max="1.5"
                        step="0.05"
                        value={boneRotY}
                        onChange={(e) => handleBoneRotation('y', parseFloat(e.target.value))}
                        className="w-full accent-cyan-500 cursor-pointer"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={handleResetPose}
                      className="w-full flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 py-2.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
                    >
                      <RotateCcw className="h-4 w-4" />
                      <span>Reset Posisi Rangka</span>
                    </button>
                  </div>
                )}

                {/* --- 3. WEIGHT PAINTING (SKINNING) PANEL --- */}
                {activePanel === 'weights' && (
                  <div className="space-y-4">
                    {/* Heatmap Toggle */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3 flex items-center justify-between">
                      <div>
                        <div className="text-xs font-semibold text-zinc-200">Heatmap Mode Skinning</div>
                        <div className="text-[10px] text-zinc-400">Gradien pengaruh vertex ke tulang</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleWeightPaintToggle(!weightPaintActive)}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                          weightPaintActive ? 'bg-emerald-500' : 'bg-zinc-800'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            weightPaintActive ? 'translate-x-6' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    {/* Gradient Legend Bar */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        Skala Pengaruh Bobot (Weight)
                      </div>
                      <div className="h-4 w-full rounded-lg bg-gradient-to-r from-blue-600 via-cyan-400 via-emerald-400 via-yellow-400 to-red-600" />
                      <div className="flex justify-between text-[10px] text-zinc-400 font-mono">
                        <span>0.0 (Bebas)</span>
                        <span>0.5 (Sedang)</span>
                        <span>1.0 (Penuh)</span>
                      </div>
                    </div>

                    {/* Brush Sliders */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-200">Radius Brush</span>
                        <span className="text-xs font-mono text-emerald-400">{brushRadius}px</span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="100"
                        value={brushRadius}
                        onChange={(e) => setBrushRadius(parseInt(e.target.value))}
                        className="w-full accent-emerald-500 cursor-pointer"
                      />

                      <div className="flex items-center justify-between pt-1">
                        <span className="text-xs font-semibold text-zinc-200">Intensitas Bobot</span>
                        <span className="text-xs font-mono text-emerald-400">
                          {Math.round(brushIntensity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={brushIntensity}
                        onChange={(e) => setBrushIntensity(parseFloat(e.target.value))}
                        className="w-full accent-emerald-500 cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                {/* --- 4. MATERIAL & TEKSTUR PBR PANEL --- */}
                {activePanel === 'materials' && (
                  <div className="space-y-4">
                    {/* Color Presets */}
                    <div>
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 block mb-2">
                        Warna Utama PBR
                      </label>
                      <div className="flex items-center gap-2">
                        {[
                          { hex: '#e11d48', name: 'Cyber Crimson' },
                          { hex: '#38bdf8', name: 'Neon Cyan' },
                          { hex: '#f59e0b', name: 'Gold Chrome' },
                          { hex: '#10b981', name: 'Emerald' },
                          { hex: '#a855f7', name: 'Violet' },
                          { hex: '#18181b', name: 'Obsidian' },
                        ].map((c) => (
                          <button
                            key={c.hex}
                            type="button"
                            onClick={() => handleMaterialColorChange(c.hex)}
                            className={`h-8 w-8 rounded-full border-2 transition-transform ${
                              matColor.toLowerCase() === c.hex.toLowerCase()
                                ? 'border-white scale-110 shadow-lg'
                                : 'border-zinc-700 hover:scale-105'
                            }`}
                            style={{ backgroundColor: c.hex }}
                            title={c.name}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Metallic & Roughness */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-200">Metallic (Kilau Logam)</span>
                        <span className="text-xs font-mono text-amber-400">
                          {Math.round(metalness * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={metalness}
                        onChange={(e) => handleMetalnessChange(parseFloat(e.target.value))}
                        className="w-full accent-amber-500 cursor-pointer"
                      />

                      <div className="flex items-center justify-between pt-1">
                        <span className="text-xs font-semibold text-zinc-200">Roughness (Kekasaran)</span>
                        <span className="text-xs font-mono text-zinc-400">
                          {Math.round(roughness * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={roughness}
                        onChange={(e) => handleRoughnessChange(parseFloat(e.target.value))}
                        className="w-full accent-zinc-400 cursor-pointer"
                      />
                    </div>

                    {/* Emissive Glow */}
                    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-200">Emissive Cyber Glow</span>
                        <span className="text-xs font-mono text-red-400">
                          {emissiveIntensity.toFixed(1)}x
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="3"
                        step="0.1"
                        value={emissiveIntensity}
                        onChange={(e) => handleEmissiveChange(emissiveColor, parseFloat(e.target.value))}
                        className="w-full accent-red-500 cursor-pointer"
                      />
                    </div>
                  </div>
                )}

                {/* --- 5. ANIMASI 3D CLIPS PANEL --- */}
                {activePanel === 'animation' && (
                  <div className="space-y-4">
                    {/* Play / Pause & Speed */}
                    <div className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3">
                      <button
                        type="button"
                        onClick={handlePlayPause}
                        className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
                          isPlaying
                            ? 'bg-red-600 text-white'
                            : 'bg-zinc-800 text-zinc-300 hover:text-white'
                        }`}
                      >
                        {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                        <span>{isPlaying ? 'Pause Motion' : 'Play Motion'}</span>
                      </button>

                      <div className="flex items-center gap-1.5">
                        {[0.5, 1.0, 1.5].map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => handleSpeedChange(spd)}
                            className={`rounded-lg px-2 py-1 text-xs font-mono transition-colors ${
                              animSpeed === spd
                                ? 'bg-zinc-700 text-white font-bold'
                                : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'
                            }`}
                          >
                            {spd}x
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Clip Presets */}
                    <div>
                      <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 block mb-2">
                        Pilihan Gerakan (Clips)
                      </label>
                      <div className="space-y-1.5">
                        {[
                          { id: 'idle', label: 'Idle Breathing', desc: 'Gerak napas halus & siaga' },
                          { id: 'walk', label: 'Cyber Walk', desc: 'Langkah bipedal mekanik' },
                          { id: 'combat', label: 'Combat Stance', desc: 'Pose siaga bertarung mecha' },
                          { id: 'wave', label: 'Hero Wave', desc: 'Lambaian tangan ramah' },
                          { id: 'zen', label: 'Zero-G Float', desc: 'Melayang tanpa gravitasi' },
                        ].map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handleClipChange(c.id as AnimationClipType)}
                            className={`flex w-full items-center justify-between rounded-xl p-2.5 text-left border transition-colors ${
                              activeClip === c.id
                                ? 'border-pink-500/80 bg-pink-950/30 text-white font-semibold'
                                : 'border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:bg-zinc-800'
                            }`}
                          >
                            <div>
                              <div className="text-xs">{c.label}</div>
                              <div className="text-[10px] text-zinc-400">{c.desc}</div>
                            </div>
                            {activeClip === c.id && (
                              <Check className="h-4 w-4 text-pink-500 shrink-0" />
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Chat Bar - Exact layout from user screenshot */}
          <div className="absolute bottom-4 left-0 right-0 z-30 px-3.5 md:px-6 pointer-events-none flex justify-center pb-safe">
            <div className="pointer-events-auto w-full max-w-2xl">
              {/* Plus Menu Popover */}
              <AnimatePresence>
                {plusMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.95 }}
                    transition={{ duration: 0.14 }}
                    className="mb-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-2xl border border-zinc-800/90 bg-[#0B0F17]/95 backdrop-blur-2xl p-2 shadow-2xl"
                  >
                    {[
                      { label: 'Glow Merah', color: '#E11D48' },
                      { label: 'Glow Emas', color: '#F59E0B' },
                      { label: 'Cyber Cyan', color: '#38BDF8' },
                      { label: 'Emerald Hijau', color: '#10B981' },
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => {
                          handleMaterialColorChange(item.color);
                          setPlusMenuOpen(false);
                        }}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
                      >
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* AI Models List Popover */}
              <AnimatePresence>
                {modelMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.95 }}
                    transition={{ duration: 0.14 }}
                    className="mb-2 max-h-72 w-72 overflow-y-auto rounded-2xl border border-zinc-800/90 bg-[#0B0F17]/95 backdrop-blur-2xl p-2 shadow-2xl space-y-1"
                  >
                    <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Pilih Model AI Horus
                    </div>

                    {HORUS_MODELS.map((spec) => {
                      const isSelected = currentModel === spec.id;
                      return (
                        <button
                          key={spec.id}
                          type="button"
                          onClick={() => handleSelectModelItem(spec.id)}
                          className={`flex w-full items-center justify-between rounded-xl p-2 text-left transition-colors ${
                            isSelected
                              ? 'bg-zinc-800/90 text-white font-medium'
                              : 'text-zinc-300 hover:bg-zinc-800/50 hover:text-white'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <HorusModelAvatar modelId={spec.id} size="sm" />
                            <div className="min-w-0">
                              <div className="truncate text-xs font-semibold">{spec.name}</div>
                              <div className="truncate text-[10px] text-zinc-400">{spec.subtitle}</div>
                            </div>
                          </div>
                          {isSelected && <Check className="h-3.5 w-3.5 text-red-500 shrink-0" />}
                        </button>
                      );
                    })}

                    {modelOptions.length > 0 && (
                      <>
                        <div className="pt-2 px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 border-t border-zinc-800/80">
                          Model Terhubung
                        </div>
                        {modelOptions.slice(0, 15).map((opt) => {
                          const key = `${opt.providerID}/${opt.modelID}`;
                          const isSelected = currentModel === key;
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() => handleSelectModelItem(key)}
                              className={`flex w-full items-center justify-between rounded-xl p-2 text-left transition-colors ${
                                isSelected
                                  ? 'bg-zinc-800/90 text-white font-medium'
                                  : 'text-zinc-300 hover:bg-zinc-800/50 hover:text-white'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <BrandLogo brand={opt.brand} className="h-3.5 w-3.5 shrink-0" />
                                <span className="truncate text-xs">{opt.modelName}</span>
                              </div>
                              {isSelected && <Check className="h-3.5 w-3.5 text-red-500 shrink-0" />}
                            </button>
                          );
                        })}
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Floating Chat Input Card */}
              <div className="rounded-[32px] border border-zinc-800/90 bg-[#0B0F17]/90 backdrop-blur-2xl px-4 pt-3.5 pb-3 shadow-[0_12px_45px_rgba(0,0,0,0.65)]">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendPrompt();
                    }
                  }}
                  placeholder="Type to Build or Control 3D..."
                  className="max-h-32 w-full resize-none bg-transparent px-1.5 pb-2 text-[16px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      onClick={() => {
                        setModelMenuOpen(false);
                        setPlusMenuOpen((p) => !p);
                      }}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#182030] hover:bg-[#202a3f] text-zinc-200 transition-colors"
                      aria-label="Menu warna cepat"
                    >
                      <Plus className="h-5 w-5" />
                    </motion.button>

                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      onClick={() => {
                        setPlusMenuOpen(false);
                        setModelMenuOpen((p) => !p);
                      }}
                      className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-[#182030] hover:bg-[#202a3f] px-3.5 text-[14px] font-medium text-zinc-200 transition-colors"
                    >
                      {activeSpec ? (
                        <HorusModelAvatar modelId={activeSpec.id} size="xs" />
                      ) : (
                        <Cpu className="h-4 w-4 text-zinc-300" />
                      )}
                      <span className="truncate max-w-[130px]">{activeLabel}</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 text-zinc-400 transition-transform duration-200 shrink-0 ${
                          modelMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </motion.button>
                  </div>

                  <div className="flex shrink-0 items-center">
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.9 }}
                      disabled={!inputText.trim()}
                      onClick={handleSendPrompt}
                      aria-label="Kirim perintah"
                      className={`flex h-11 w-11 items-center justify-center rounded-full transition-colors ${
                        inputText.trim()
                          ? 'bg-red-600 text-white shadow-[0_0_16px_rgba(225,29,72,0.6)]'
                          : 'bg-[#182030] text-zinc-500 hover:text-zinc-400'
                      }`}
                    >
                      <ArrowUp className="h-5 w-5" />
                    </motion.button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
