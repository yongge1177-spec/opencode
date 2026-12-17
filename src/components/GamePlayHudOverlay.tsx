import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Car,
  Compass,
  Download,
  Gamepad2,
  Move,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Smartphone,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
  X,
} from 'lucide-react';
import type { GodCameraMode, HorusGameWorldEngine, StudioRunMode, WorldHudSnapshot } from '../lib/gameWorldEngine';
import type { HorusGameWorld, WorldEntity } from '../lib/gameWorldTypes';

interface VirtualJoystickProps {
  size: number;
  onChange: (x: number, y: number) => void;
}

function VirtualJoystick({ size, onChange }: VirtualJoystickProps) {
  const padRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const maxR = size * 0.36;

  const updateFromClient = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR && dist > 0) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnob({ x: dx, y: dy });
    onChange(dx / maxR, -dy / maxR);
  };

  return (
    <div
      ref={padRef}
      style={{ width: size, height: size }}
      onPointerDown={(e) => {
        e.stopPropagation();
        pointerIdRef.current = e.pointerId;
        (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        e.stopPropagation();
        updateFromClient(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        pointerIdRef.current = null;
        setKnob({ x: 0, y: 0 });
        onChange(0, 0);
      }}
      onPointerCancel={() => {
        pointerIdRef.current = null;
        setKnob({ x: 0, y: 0 });
        onChange(0, 0);
      }}
      className="relative rounded-full border border-white/25 bg-black/45 touch-none flex items-center justify-center shadow-lg"
    >
      <div className="h-3/5 w-3/5 rounded-full border border-white/10 pointer-events-none" />
      <div
        style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        className="absolute h-11 w-11 rounded-full border border-white/45 bg-white/30 shadow-md pointer-events-none"
      />
    </div>
  );
}

interface GamePlayHudOverlayProps {
  world: HorusGameWorld;
  engineRef: React.RefObject<HorusGameWorldEngine | null>;
  runMode: StudioRunMode;
  godCamMode: GodCameraMode;
  mobilePreview: boolean;
  isTouchDevice: boolean;
  mainMenuOpen: boolean;
  paused: boolean;
  selectedEntity: WorldEntity | null;
  hud: WorldHudSnapshot;
  onChangeRunMode: (mode: StudioRunMode) => void;
  onChangeGodCamMode: (mode: GodCameraMode) => void;
  onToggleMobilePreview: () => void;
  onStartGame: () => void;
  onTogglePause: () => void;
  onToggleAudio: () => void;
  onExportHtml: () => void;
  onResetWorld: () => void;
  onNudgeEntity: (entityId: string, axis: 'x' | 'y' | 'z' | 'ry' | 'scale', delta: number) => void;
  onDeleteEntity: (entityId: string) => void;
  onCloseStudio: () => void;
}

export function GamePlayHudOverlay({
  world,
  engineRef,
  runMode,
  godCamMode,
  mobilePreview,
  isTouchDevice,
  mainMenuOpen,
  paused,
  selectedEntity,
  hud,
  onChangeRunMode,
  onChangeGodCamMode,
  onToggleMobilePreview,
  onStartGame,
  onTogglePause,
  onToggleAudio,
  onExportHtml,
  onResetWorld,
  onNudgeEntity,
  onDeleteEntity,
  onCloseStudio,
}: GamePlayHudOverlayProps) {
  const showTouchControls =
    world.controls.mobileMode === 'always' ||
    (world.controls.mobileMode === 'auto' && (isTouchDevice || mobilePreview));

  const compassDir = (() => {
    const dirs = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'];
    return dirs[Math.round(hud.headingDeg / 45) % 8];
  })();

  const handleActionPress = (action: string, label: string, customMsg?: string, pressed?: boolean) => {
    const engine = engineRef.current;
    if (!engine) return;
    if (action === 'jump') {
      engine.setTouchAction('jump', Boolean(pressed));
    } else if (action === 'sprint') {
      engine.setTouchAction('sprint', Boolean(pressed));
    } else if (action === 'fly_up') {
      engine.setTouchAction('flyUp', Boolean(pressed));
    } else if (action === 'fly_down') {
      engine.setTouchAction('flyDown', Boolean(pressed));
    } else if (pressed) {
      engine.triggerCustomButton(action, label, customMsg);
    }
  };

  // PLAY MODE OVERLAY (Real game view, zero builder clutter)
  if (runMode === 'play') {
    if (mainMenuOpen && world.ui.mainMenu.enabled) {
      return (
        <div className="pointer-events-auto absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/55 px-6 text-center">
          <button
            type="button"
            onClick={() => onChangeRunMode('god')}
            className="absolute top-3.5 right-3.5 inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-black/60 px-3 text-xs font-medium text-white hover:bg-black/80"
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>God Mode</span>
          </button>

          <div className="max-w-md space-y-5">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
              {world.ui.mainMenu.title || world.meta.title}
            </h1>
            {world.ui.mainMenu.subtitle && (
              <p className="text-sm text-zinc-200/90">{world.ui.mainMenu.subtitle}</p>
            )}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={onStartGame}
                style={{ backgroundColor: world.ui.mainMenu.accentColor || '#f59e0b' }}
                className="inline-flex h-12 min-w-[180px] items-center justify-center gap-2 rounded-xl px-6 text-sm font-semibold text-zinc-950 shadow-lg hover:brightness-105 transition"
              >
                <Play className="h-4 w-4 fill-current" />
                <span>{world.ui.mainMenu.playLabel || 'Mulai Main'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleAudio}
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-white/20 bg-black/50 px-5 text-sm font-medium text-white hover:bg-black/70"
              >
                {world.ui.audioEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                <span>{world.ui.audioEnabled ? 'Suara Aktif' : 'Suara Mati'}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="pointer-events-none absolute inset-0 z-20 select-none">
        {/* Top-Left Game HUD (only enabled widgets) */}
        <div className="absolute top-3.5 left-3.5 flex flex-col gap-2">
          {world.ui.hud.showHealth && (
            <div className="w-44 rounded-lg border border-white/15 bg-black/55 px-3 py-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-white tabular-nums">
                <span>HP</span>
                <span>
                  {hud.health}/{world.ui.hud.maxHealth}
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  style={{ width: `${Math.max(0, Math.min(100, (hud.health / (world.ui.hud.maxHealth || 100)) * 100))}%` }}
                  className="h-full bg-rose-500 transition-all"
                />
              </div>
            </div>
          )}

          {world.ui.hud.showStamina && (
            <div className="w-36 rounded-lg border border-white/15 bg-black/55 px-2.5 py-1">
              <div className="flex items-center justify-between text-[10px] font-medium text-zinc-200 tabular-nums">
                <span>Stamina</span>
                <span>{hud.stamina}%</span>
              </div>
              <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-white/15">
                <div
                  style={{ width: `${hud.stamina}%` }}
                  className="h-full bg-sky-400 transition-all"
                />
              </div>
            </div>
          )}

          {(world.ui.hud.showScore || world.ui.hud.showTimer || world.ui.hud.showCompass) && (
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-white tabular-nums">
              {world.ui.hud.showScore && (
                <div className="rounded-lg border border-white/15 bg-black/55 px-3 py-1.5">
                  {world.ui.hud.scoreLabel}: {hud.score}
                </div>
              )}
              {world.ui.hud.showTimer && (
                <div className="rounded-lg border border-white/15 bg-black/55 px-3 py-1.5">
                  {Math.floor(hud.elapsedSec / 60)}:{String(hud.elapsedSec % 60).padStart(2, '0')}
                </div>
              )}
              {world.ui.hud.showCompass && (
                <div className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-black/55 px-2.5 py-1.5">
                  <Compass className="h-3.5 w-3.5 text-amber-400" />
                  <span>{compassDir}</span>
                </div>
              )}
            </div>
          )}

          {world.ui.hud.customWidgets
            .filter((w) => w.position === 'top-left')
            .map((w) => (
              <div key={w.id} className="rounded-lg border border-white/15 bg-black/55 px-3 py-1.5 text-xs text-white">
                <span className="text-zinc-300">{w.label}: </span>
                <span className="font-semibold tabular-nums">{w.value}</span>
              </div>
            ))}
        </div>

        {/* Top-Right Controls: Pause + Return to God Mode */}
        <div className="pointer-events-auto absolute top-3.5 right-3.5 flex items-center gap-2">
          {world.ui.hud.customWidgets
            .filter((w) => w.position === 'top-right')
            .map((w) => (
              <div key={w.id} className="rounded-lg border border-white/15 bg-black/55 px-3 py-1.5 text-xs text-white">
                <span className="text-zinc-300">{w.label}: </span>
                <span className="font-semibold tabular-nums">{w.value}</span>
              </div>
            ))}
          {world.ui.pauseMenu.enabled && (
            <button
              type="button"
              onClick={onTogglePause}
              aria-label="Pause"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-white/15 bg-black/55 text-white hover:bg-black/75"
            >
              <Pause className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onChangeRunMode('god')}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-black/55 px-3 text-xs font-medium text-white hover:bg-black/75"
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>God Mode</span>
          </button>
        </div>

        {/* Optional Crosshair */}
        {world.ui.hud.showCrosshair && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="h-2 w-2 rounded-full border border-white/85 bg-white/35" />
          </div>
        )}

        {/* Vehicle Speedometer */}
        {hud.drivingEntity && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 flex items-center gap-2.5 rounded-lg border border-white/15 bg-black/60 px-3.5 py-1.5 text-xs text-white">
            <Car className="h-4 w-4 text-amber-400" />
            <span className="font-medium">{hud.drivingEntity.name}</span>
            <span className="font-mono font-semibold tabular-nums text-amber-300">
              {hud.drivingEntity.speedKmh} km/h
            </span>
          </div>
        )}

        {/* Gameplay Toast */}
        {hud.toastText && (
          <div className="absolute top-20 left-1/2 -translate-x-1/2 rounded-lg border border-amber-400/35 bg-black/70 px-4 py-1.5 text-xs font-semibold text-amber-200">
            {hud.toastText}
          </div>
        )}

        {/* Nearby Interact Prompt */}
        {(hud.nearbyInteract || hud.drivingEntity) && (
          <div className="pointer-events-auto absolute bottom-28 left-1/2 -translate-x-1/2">
            <button
              type="button"
              onClick={() => engineRef.current?.triggerInteract()}
              className="rounded-xl border border-white/25 bg-black/75 px-4 py-2 text-xs font-semibold text-white shadow-lg hover:bg-black/90"
            >
              {hud.drivingEntity ? '[E] Keluar Kendaraan' : `[E] ${hud.nearbyInteract?.label}`}
            </button>
          </div>
        )}

        {/* NPC / Entity Dialog */}
        {hud.dialogText && (
          <div className="pointer-events-auto absolute bottom-24 left-1/2 -translate-x-1/2 w-[min(90vw,460px)] rounded-2xl border border-white/20 bg-black/85 p-4 text-sm text-white shadow-2xl">
            <p className="leading-relaxed">{hud.dialogText}</p>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => engineRef.current?.dismissDialog()}
                className="rounded-lg bg-white px-3.5 py-1.5 text-xs font-semibold text-zinc-950"
              >
                Tutup
              </button>
            </div>
          </div>
        )}

        {/* Mobile Touch Controls (Joystick + Custom Game Buttons) */}
        {showTouchControls && !paused && (
          <>
            {world.controls.joystick.enabled && (
              <div
                className={`pointer-events-auto fixed bottom-6 z-30 ${
                  world.controls.joystick.side === 'right' ? 'right-5' : 'left-5'
                }`}
              >
                <VirtualJoystick
                  size={world.controls.joystick.size || 112}
                  onChange={(x, y) => engineRef.current?.setJoystickVector(x, y)}
                />
              </div>
            )}

            <div
              className={`pointer-events-auto fixed bottom-6 z-30 flex flex-wrap justify-end gap-2.5 max-w-[54vw] ${
                world.controls.joystick.side === 'right' ? 'left-5 justify-start' : 'right-5'
              }`}
            >
              {world.controls.buttons.map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    handleActionPress(btn.action, btn.label, btn.customMessage, true);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    handleActionPress(btn.action, btn.label, btn.customMessage, false);
                  }}
                  onPointerCancel={() => handleActionPress(btn.action, btn.label, btn.customMessage, false)}
                  onPointerLeave={() => handleActionPress(btn.action, btn.label, btn.customMessage, false)}
                  style={{ borderColor: btn.color ? `${btn.color}88` : undefined }}
                  className="flex h-14 min-w-[64px] items-center justify-center rounded-2xl border border-white/25 bg-black/55 px-3.5 text-xs font-semibold text-white touch-none active:scale-95 shadow-lg"
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </>
        )}

        {/* Pause Modal */}
        {paused && (
          <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-black/65 px-4">
            <div className="w-full max-w-xs rounded-2xl border border-zinc-800 bg-[#0B0F17] p-5 text-white shadow-2xl space-y-3">
              <h2 className="text-lg font-semibold text-center">Jeda Game</h2>
              <button
                type="button"
                onClick={onTogglePause}
                className="w-full h-11 rounded-xl bg-white text-zinc-950 text-sm font-semibold"
              >
                Lanjut Main
              </button>
              <button
                type="button"
                onClick={() => {
                  engineRef.current?.resetPlaySession();
                  onTogglePause();
                }}
                className="w-full h-11 rounded-xl border border-zinc-700 bg-zinc-900 text-sm font-medium text-zinc-100"
              >
                Ulang dari Awal
              </button>
              <button
                type="button"
                onClick={onToggleAudio}
                className="w-full h-11 rounded-xl border border-zinc-700 bg-zinc-900 text-sm font-medium text-zinc-100"
              >
                {world.ui.audioEnabled ? 'Matikan Suara' : 'Nyalakan Suara'}
              </button>
              <button
                type="button"
                onClick={() => {
                  onTogglePause();
                  onChangeRunMode('god');
                }}
                className="w-full h-11 rounded-xl border border-amber-500/40 bg-amber-500/15 text-sm font-medium text-amber-200"
              >
                Kembali ke God Mode
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // GOD MODE OVERLAY (Clean, unobstructed 3D viewport)
  return (
    <div className="pointer-events-none absolute inset-0 z-20 select-none">
      {/* Top-Left Compact Bar: God/Play switch, Camera Mode, Mobile Preview, Export, Reset */}
      <div className="pointer-events-auto absolute top-3.5 left-3.5 right-16 flex flex-wrap items-center gap-1.5">
        <div className="inline-flex items-center rounded-xl border border-zinc-800 bg-[#0B0F17]/90 p-1 shadow-lg">
          <button
            type="button"
            onClick={() => onChangeRunMode('god')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-amber-400 px-2.5 text-xs font-semibold text-zinc-950 whitespace-nowrap"
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>God</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeRunMode('play')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800 whitespace-nowrap"
          >
            <Gamepad2 className="h-3.5 w-3.5 text-emerald-400" />
            <span>Play</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onChangeGodCamMode(godCamMode === 'fly' ? 'orbit' : 'fly')}
          title="Ganti kamera Fly / Orbit"
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-800 bg-[#0B0F17]/90 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-800 shadow-lg whitespace-nowrap"
        >
          <Move className="h-3.5 w-3.5 text-sky-400" />
          <span>{godCamMode === 'fly' ? 'Fly' : 'Orbit'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleMobilePreview}
          title="Tampilkan kontroler HP"
          className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border shadow-lg transition-colors ${
            mobilePreview
              ? 'border-sky-400/60 bg-sky-500/20 text-sky-300'
              : 'border-zinc-800 bg-[#0B0F17]/90 text-zinc-300 hover:bg-zinc-800'
          }`}
        >
          <Smartphone className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onExportHtml}
          title="Export Game HTML"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-[#0B0F17]/90 text-zinc-300 hover:bg-zinc-800 hover:text-white shadow-lg"
        >
          <Download className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onResetWorld}
          title="Reset Dunia"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-[#0B0F17]/90 text-zinc-300 hover:bg-zinc-800 hover:text-white shadow-lg"
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </div>

      {/* Top-Right Close Button */}
      <div className="pointer-events-auto absolute top-3.5 right-3.5">
        <button
          type="button"
          onClick={onCloseStudio}
          aria-label="Tutup"
          className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-800 bg-[#0B0F17]/90 text-zinc-300 hover:bg-zinc-800 hover:text-white shadow-lg"
        >
          <X className="h-4.5 w-4.5" />
        </button>
      </div>

      {/* Selected Entity Contextual Bar (only appears when user taps an object) */}
      {selectedEntity && (
        <div className="pointer-events-auto fixed bottom-20 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 rounded-2xl border border-zinc-700 bg-[#0B0F17]/95 px-3 py-2 text-xs text-white shadow-2xl">
          <span className="max-w-[110px] truncate font-semibold text-amber-300 mr-1">
            {selectedEntity.name}
          </span>
          <button
            type="button"
            onClick={() => onNudgeEntity(selectedEntity.id, 'x', -2)}
            className="h-8 px-2 rounded-lg bg-zinc-800 hover:bg-zinc-700"
          >
            -X
          </button>
          <button
            type="button"
            onClick={() => onNudgeEntity(selectedEntity.id, 'x', 2)}
            className="h-8 px-2 rounded-lg bg-zinc-800 hover:bg-zinc-700"
          >
            +X
          </button>
          <button
            type="button"
            onClick={() => onNudgeEntity(selectedEntity.id, 'z', -2)}
            className="h-8 px-2 rounded-lg bg-zinc-800 hover:bg-zinc-700"
          >
            -Z
          </button>
          <button
            type="button"
            onClick={() => onNudgeEntity(selectedEntity.id, 'z', 2)}
            className="h-8 px-2 rounded-lg bg-zinc-800 hover:bg-zinc-700"
          >
            +Z
          </button>
          <button
            type="button"
            onClick={() => onNudgeEntity(selectedEntity.id, 'ry', Math.PI / 4)}
            title="Putar"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-zinc-800 hover:bg-zinc-700"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteEntity(selectedEntity.id)}
            title="Hapus"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-950/90 text-rose-300 hover:bg-rose-900"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Touch Fly Pad for God Mode on Mobile / Touch Preview */}
      {showTouchControls && godCamMode === 'fly' && (
        <>
          <div className="pointer-events-auto fixed bottom-4 left-3.5 z-20">
            <VirtualJoystick
              size={92}
              onChange={(x, y) => engineRef.current?.setJoystickVector(x, y)}
            />
          </div>
          <div className="pointer-events-auto fixed bottom-4 right-3.5 z-20 flex flex-col gap-2">
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                engineRef.current?.setTouchAction('flyUp', true);
              }}
              onPointerUp={() => engineRef.current?.setTouchAction('flyUp', false)}
              onPointerCancel={() => engineRef.current?.setTouchAction('flyUp', false)}
              onPointerLeave={() => engineRef.current?.setTouchAction('flyUp', false)}
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/20 bg-black/60 text-white touch-none"
            >
              <ArrowUp className="h-5 w-5" />
            </button>
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                engineRef.current?.setTouchAction('flyDown', true);
              }}
              onPointerUp={() => engineRef.current?.setTouchAction('flyDown', false)}
              onPointerCancel={() => engineRef.current?.setTouchAction('flyDown', false)}
              onPointerLeave={() => engineRef.current?.setTouchAction('flyDown', false)}
              className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/20 bg-black/60 text-white touch-none"
            >
              <ArrowDown className="h-5 w-5" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
