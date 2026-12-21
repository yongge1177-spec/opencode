import type { ConnectedTimelineNode } from '../thinkingTimeline';
import {
  AQUARIUM_STAND_POINT,
  ARCADE_STAND_POINT,
  CAT_PATROL_POINTS,
  CAT_SLEEP_POINT,
  COFFEE_STAND_POINT,
  findTilePath,
  OFFICE_FURNITURE,
  OFFICE_ROOMS,
  ROLE_DESK_SEATS,
  ROLE_NAP_SPOTS,
  TILE_SIZE,
  type FurnitureDef,
  type GridPoint,
} from './map';
import {
  CHARACTER_PROFILES,
  type AgentRoleId,
  type CharacterPose,
  type FacingDir,
} from './sprites';

export const ALL_AGENT_ROLES: AgentRoleId[] = ['boss', 'designer', 'dev', 'research', 'qa'];

export interface AgentTaskInfo {
  role: AgentRoleId;
  active: boolean;
  workedThisTurn: boolean;
  isError: boolean;
  mode: 'think' | 'work' | 'sleep';
  actionText: string;
  badgeText?: string;
}

export interface AgentActor {
  role: AgentRoleId;
  x: number;
  y: number;
  tx: number;
  ty: number;
  path: GridPoint[];
  pose: CharacterPose;
  facing: FacingDir;
  frame: number;
  animTimer: number;
  statusText: string;
  badgeText: string;
  workedThisTurn: boolean;
  isActive: boolean;
  isError: boolean;
  startledTimer: number;
  celebrateTimer: number;
  coffeeTimer: number;
  coffeeCooldown: number;
  particleTimer: number;
}

export interface CatActor {
  x: number;
  y: number;
  tx: number;
  ty: number;
  path: GridPoint[];
  sleeping: boolean;
  sleepTimer: number;
  patrolIdx: number;
  frame: number;
  animTimer: number;
  purrTimer: number;
  facing: FacingDir;
}

export type ParticleKind =
  | 'zzz'
  | 'heart'
  | 'spark'
  | 'steam'
  | 'bubble'
  | 'bang'
  | 'code'
  | 'confetti';

export interface FloatingParticle {
  id: number;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  text?: string;
  color: string;
}

export interface InteractivePropState {
  coffeeBrewTimer: number;
  aquariumSplashTimer: number;
  arcadePlayTimer: number;
  duckQuackTimer: number;
  serverBoostTimer: number;
}

export interface OfficeSimState {
  agents: Record<AgentRoleId, AgentActor>;
  cat: CatActor;
  particles: FloatingParticle[];
  props: InteractivePropState;
  wasStreaming: boolean;
  selectedRole: AgentRoleId | null;
  customCaption: {
    title: string;
    subtitle: string;
    expiresAt: number;
  } | null;
  nextParticleId: number;
  elapsedMs: number;
}

export type PokeSoundKind = 'poke' | 'cat' | 'coffee' | 'aquarium' | 'arcade' | 'duck' | 'server';

export interface PokeResult {
  sound: PokeSoundKind;
  selectedRole?: AgentRoleId;
  title: string;
  subtitle: string;
}

function tileCenter(p: GridPoint): { x: number; y: number } {
  return {
    x: p.tx * TILE_SIZE + TILE_SIZE / 2,
    y: p.ty * TILE_SIZE + TILE_SIZE / 2,
  };
}

function classifyNodeRole(node: ConnectedTimelineNode): AgentRoleId {
  const combined = `${node.agentName || ''} ${node.fileName || ''} ${node.label || ''} ${node.commandText || ''}`.toLowerCase();

  if (node.kind === '3d') return 'designer';
  if (node.kind === 'web') return 'research';

  if (node.kind === 'agent' || node.kind === 'taskDone') {
    if (/design|ui|ux|visual|3d|css|palette|ikon|asset/.test(combined)) return 'designer';
    if (/riset|research|explore|web|search|analis|baca/.test(combined)) return 'research';
    if (/qa|test|debug|server|audit|check|lint|verify/.test(combined)) return 'qa';
    if (/dev|code|build|edit|create|impl|frontend|backend/.test(combined)) return 'dev';
    return 'boss';
  }

  if (node.kind === 'create' || node.kind === 'edit') {
    if (
      /\.(css|scss|svg|png|jpe?g|webp|glb|gltf|blend)\b/i.test(combined) ||
      /style|theme|palette|design|ui|pixel|sprite|canvas|icon/.test(combined)
    ) {
      return 'designer';
    }
    if (/test|spec|vitest|playwright|lint|eslint/.test(combined)) return 'qa';
    return 'dev';
  }

  if (node.kind === 'command') {
    if (
      /\b(npm|yarn|pnpm|bun|tsc|vite|eslint|vitest|jest|playwright|pytest)\b|check|test|build|lint|server|preview/.test(
        combined,
      )
    ) {
      return 'qa';
    }
    return 'dev';
  }

  if (node.kind === 'read') {
    if (node.isImageFile || /\.(css|svg|png|jpe?g|webp|glb)\b/i.test(combined)) return 'designer';
    if (/check_web_project|diagnos|error|lint/.test(combined)) return 'qa';
    return 'research';
  }

  if (node.kind === 'thought') {
    if (/desain|warna|palet|layout|tipografi|pixel|visual|animasi|tampilan/.test(combined)) {
      return 'designer';
    }
    if (/uji|error|bug|cek|validasi|lint|compile|server|port/.test(combined)) {
      return 'qa';
    }
    return 'boss';
  }

  if (node.phase === 'Error') return 'qa';
  return 'boss';
}

function badgeForRoleAndNode(role: AgentRoleId, node: ConnectedTimelineNode): string {
  if (node.phase === 'Error') return '!';
  switch (role) {
    case 'boss':
      return '💡';
    case 'designer':
      return node.kind === '3d' ? '3D' : '🎨';
    case 'dev':
      return '</>';
    case 'research':
      return '🔍';
    case 'qa':
      return node.kind === 'command' ? '$_' : '✓';
  }
}

export function mapNodesToAgentTasks(
  nodes: ConnectedTimelineNode[],
  isStreaming: boolean,
): Record<AgentRoleId, AgentTaskInfo> {
  const result: Record<AgentRoleId, AgentTaskInfo> = {
    boss: {
      role: 'boss',
      active: false,
      workedThisTurn: false,
      isError: false,
      mode: 'sleep',
      actionText: CHARACTER_PROFILES.boss.idleFlavor,
    },
    designer: {
      role: 'designer',
      active: false,
      workedThisTurn: false,
      isError: false,
      mode: 'sleep',
      actionText: CHARACTER_PROFILES.designer.idleFlavor,
    },
    dev: {
      role: 'dev',
      active: false,
      workedThisTurn: false,
      isError: false,
      mode: 'sleep',
      actionText: CHARACTER_PROFILES.dev.idleFlavor,
    },
    research: {
      role: 'research',
      active: false,
      workedThisTurn: false,
      isError: false,
      mode: 'sleep',
      actionText: CHARACTER_PROFILES.research.idleFlavor,
    },
    qa: {
      role: 'qa',
      active: false,
      workedThisTurn: false,
      isError: false,
      mode: 'sleep',
      actionText: CHARACTER_PROFILES.qa.idleFlavor,
    },
  };

  for (const node of nodes) {
    const role = classifyNodeRole(node);
    const entry = result[role];
    entry.workedThisTurn = true;
    entry.actionText = node.label;
    entry.badgeText = badgeForRoleAndNode(role, node);
    if (node.phase === 'Error') {
      entry.isError = true;
    }
    if (isStreaming && node.running) {
      entry.active = true;
      entry.mode = node.kind === 'thought' ? 'think' : 'work';
    }
  }

  // If streaming with no explicit running node yet, keep Boss Horus thinking at desk
  if (isStreaming && !ALL_AGENT_ROLES.some((r) => result[r].active)) {
    const lastThought = [...nodes].reverse().find((n) => n.kind === 'thought');
    result.boss.active = true;
    result.boss.workedThisTurn = true;
    result.boss.mode = 'think';
    result.boss.actionText = lastThought?.label || 'Merancang alur kerja & membagi tugas tim...';
    result.boss.badgeText = '💡';
  }

  // Ensure boss shows real summary if boss worked when finished
  if (!isStreaming && !result.boss.workedThisTurn && nodes.length > 0) {
    const anyThought = [...nodes].reverse().find((n) => n.kind === 'thought');
    if (anyThought) {
      result.boss.workedThisTurn = true;
      result.boss.actionText = anyThought.label;
      result.boss.badgeText = '💡';
    }
  }

  return result;
}

export function createInitialOfficeState(
  nodes: ConnectedTimelineNode[],
  isStreaming: boolean,
): OfficeSimState {
  const tasks = mapNodesToAgentTasks(nodes, isStreaming);
  const agents = {} as Record<AgentRoleId, AgentActor>;

  ALL_AGENT_ROLES.forEach((role, idx) => {
    const t = tasks[role];
    const startPoint = t.active ? ROLE_DESK_SEATS[role] : ROLE_NAP_SPOTS[role];
    const pos = tileCenter(startPoint);
    agents[role] = {
      role,
      x: pos.x,
      y: pos.y,
      tx: startPoint.tx,
      ty: startPoint.ty,
      path: [],
      pose: t.active ? (t.mode === 'think' ? 'think' : 'work') : 'sleep',
      facing: t.active ? 'up' : 'down',
      frame: idx % 2,
      animTimer: idx * 0.25,
      statusText: t.actionText,
      badgeText: t.badgeText || '',
      workedThisTurn: t.workedThisTurn,
      isActive: t.active,
      isError: t.isError,
      startledTimer: 0,
      celebrateTimer: 0,
      coffeeTimer: 0,
      coffeeCooldown: 6 + idx * 4.5,
      particleTimer: 0.4 + idx * 0.35,
    };
  });

  const catPos = tileCenter(CAT_SLEEP_POINT);
  return {
    agents,
    cat: {
      x: catPos.x,
      y: catPos.y,
      tx: CAT_SLEEP_POINT.tx,
      ty: CAT_SLEEP_POINT.ty,
      path: [],
      sleeping: true,
      sleepTimer: 7,
      patrolIdx: 0,
      frame: 0,
      animTimer: 0,
      purrTimer: 0,
      facing: 'right',
    },
    particles: [],
    props: {
      coffeeBrewTimer: 0,
      aquariumSplashTimer: 0,
      arcadePlayTimer: 0,
      duckQuackTimer: 0,
      serverBoostTimer: 0,
    },
    wasStreaming: isStreaming,
    selectedRole: null,
    customCaption: null,
    nextParticleId: 1,
    elapsedMs: 0,
  };
}

function spawnParticle(
  state: OfficeSimState,
  p: Omit<FloatingParticle, 'id'>,
): void {
  if (state.particles.length >= 64) {
    state.particles.shift();
  }
  state.particles.push({ ...p, id: state.nextParticleId++ });
}

function moveAlongPath(
  actor: { x: number; y: number; tx: number; ty: number; path: GridPoint[]; facing: FacingDir },
  speedPxPerSec: number,
  dt: number,
): boolean {
  if (actor.path.length === 0) return false;
  const targetTile = actor.path[0];
  const target = tileCenter(targetTile);
  const dx = target.x - actor.x;
  const dy = target.y - actor.y;
  const dist = Math.hypot(dx, dy);

  if (Math.abs(dx) >= Math.abs(dy)) {
    actor.facing = dx >= 0 ? 'right' : 'left';
  } else {
    actor.facing = dy >= 0 ? 'down' : 'up';
  }

  const step = speedPxPerSec * dt;
  if (dist <= step) {
    actor.x = target.x;
    actor.y = target.y;
    actor.tx = targetTile.tx;
    actor.ty = targetTile.ty;
    actor.path.shift();
  } else if (dist > 0.001) {
    actor.x += (dx / dist) * step;
    actor.y += (dy / dist) * step;
  }
  return true;
}

export function stepOfficeSimulation(
  state: OfficeSimState,
  dt: number,
  nodes: ConnectedTimelineNode[],
  isStreaming: boolean,
  reducedMotion = false,
): void {
  const clampedDt = Math.min(dt, 0.08);
  state.elapsedMs += clampedDt * 1000;

  if (state.customCaption && state.elapsedMs > state.customCaption.expiresAt) {
    state.customCaption = null;
  }

  // Prop timers decay
  state.props.coffeeBrewTimer = Math.max(0, state.props.coffeeBrewTimer - clampedDt);
  state.props.aquariumSplashTimer = Math.max(0, state.props.aquariumSplashTimer - clampedDt);
  state.props.arcadePlayTimer = Math.max(0, state.props.arcadePlayTimer - clampedDt);
  state.props.duckQuackTimer = Math.max(0, state.props.duckQuackTimer - clampedDt);
  state.props.serverBoostTimer = Math.max(0, state.props.serverBoostTimer - clampedDt);

  const tasks = mapNodesToAgentTasks(nodes, isStreaming);
  const justFinishedStreaming = state.wasStreaming && !isStreaming;
  state.wasStreaming = isStreaming;

  // Ambient coffee steam
  if (Math.random() < clampedDt * (state.props.coffeeBrewTimer > 0 ? 5 : 1.1)) {
    const coffeeSpot = tileCenter({ tx: 9, ty: 10 });
    spawnParticle(state, {
      kind: 'steam',
      x: coffeeSpot.x + (Math.random() * 6 - 3),
      y: coffeeSpot.y - 6,
      vx: (Math.random() - 0.5) * 4,
      vy: -11,
      life: 1.1,
      maxLife: 1.1,
      color: '#E2E8F0',
    });
  }

  // Ambient aquarium bubbles
  if (Math.random() < clampedDt * (state.props.aquariumSplashTimer > 0 ? 6 : 1.5)) {
    const aqSpot = tileCenter({ tx: 12, ty: 10 });
    spawnParticle(state, {
      kind: 'bubble',
      x: aqSpot.x + Math.random() * 14,
      y: aqSpot.y - 2,
      vx: (Math.random() - 0.5) * 3,
      vy: -10,
      life: 1.0,
      maxLife: 1.0,
      color: '#7DD3FC',
    });
  }

  // Update each agent
  for (const role of ALL_AGENT_ROLES) {
    const agent = state.agents[role];
    const task = tasks[role];
    agent.isActive = task.active;
    agent.workedThisTurn = task.workedThisTurn;
    agent.isError = task.isError;
    agent.statusText = task.actionText;
    agent.badgeText = task.badgeText || '';

    if (justFinishedStreaming && task.workedThisTurn && !task.isError) {
      agent.celebrateTimer = 2.4;
    }

    agent.startledTimer = Math.max(0, agent.startledTimer - clampedDt);
    agent.celebrateTimer = Math.max(0, agent.celebrateTimer - clampedDt);
    agent.coffeeTimer = Math.max(0, agent.coffeeTimer - clampedDt);
    agent.coffeeCooldown = Math.max(0, agent.coffeeCooldown - clampedDt);

    const animSpeed = agent.pose === 'walk' ? 0.16 : agent.pose === 'work' ? 0.2 : 0.55;
    agent.animTimer += clampedDt;
    if (!reducedMotion && agent.animTimer >= animSpeed) {
      agent.animTimer = 0;
      agent.frame = (agent.frame + 1) % 2;
    }

    if (agent.startledTimer > 0) {
      agent.pose = 'startled';
      agent.facing = 'down';
      continue;
    }

    if (agent.celebrateTimer > 0 && agent.path.length === 0) {
      agent.pose = 'celebrate';
      agent.facing = 'down';
      if (Math.random() < clampedDt * 2.4) {
        spawnParticle(state, {
          kind: 'confetti',
          x: agent.x + (Math.random() * 12 - 6),
          y: agent.y - 12,
          vx: (Math.random() - 0.5) * 18,
          vy: -16 - Math.random() * 10,
          life: 0.9,
          maxLife: 0.9,
          color: CHARACTER_PROFILES[role].accentHex,
        });
      }
      continue;
    }

    // Decide destination tile
    let goalTile: GridPoint;
    if (task.active) {
      agent.coffeeTimer = 0;
      goalTile = ROLE_DESK_SEATS[role];
    } else if (agent.coffeeTimer > 0) {
      goalTile =
        role === 'qa'
          ? ARCADE_STAND_POINT
          : role === 'designer'
            ? AQUARIUM_STAND_POINT
            : COFFEE_STAND_POINT;
    } else {
      // Idle / non-working: sleep at nap spot! Occasionally wander for coffee/arcade/aquarium if this agent worked or random break
      if (
        agent.coffeeCooldown <= 0 &&
        agent.path.length === 0 &&
        !task.active &&
        Math.random() < clampedDt * 0.12
      ) {
        agent.coffeeTimer = 5.5;
        agent.coffeeCooldown = 20 + Math.random() * 14;
        goalTile =
          role === 'qa'
            ? ARCADE_STAND_POINT
            : role === 'designer'
              ? AQUARIUM_STAND_POINT
              : COFFEE_STAND_POINT;
      } else {
        goalTile = ROLE_NAP_SPOTS[role];
      }
    }

    const atGoal = agent.tx === goalTile.tx && agent.ty === goalTile.ty && agent.path.length === 0;
    if (!atGoal) {
      const lastInPath = agent.path[agent.path.length - 1];
      if (!lastInPath || lastInPath.tx !== goalTile.tx || lastInPath.ty !== goalTile.ty) {
        agent.path = findTilePath({ tx: agent.tx, ty: agent.ty }, goalTile);
        // Instant fallback snap if path is empty due to unreachable intermediate tile
        if (agent.path.length === 0 && (agent.tx !== goalTile.tx || agent.ty !== goalTile.ty)) {
          const snap = tileCenter(goalTile);
          agent.x = snap.x;
          agent.y = snap.y;
          agent.tx = goalTile.tx;
          agent.ty = goalTile.ty;
        }
      }
    }

    const walking = reducedMotion
      ? false
      : moveAlongPath(agent, task.active ? 54 : 36, clampedDt);

    if (reducedMotion && agent.path.length > 0) {
      const snap = tileCenter(goalTile);
      agent.x = snap.x;
      agent.y = snap.y;
      agent.tx = goalTile.tx;
      agent.ty = goalTile.ty;
      agent.path = [];
    }

    if (walking) {
      agent.pose = 'walk';
    } else if (task.active) {
      agent.pose = task.mode === 'think' ? 'think' : 'work';
      agent.facing = 'up';
    } else if (agent.coffeeTimer > 0) {
      agent.pose = 'coffee';
      agent.facing = 'up';
      if (role === 'qa') state.props.arcadePlayTimer = Math.max(state.props.arcadePlayTimer, 0.5);
    } else {
      agent.pose = 'sleep';
      agent.facing = 'down';
    }

    // Spawn sleeping Zzz or working sparks/code particles
    agent.particleTimer -= clampedDt;
    if (agent.particleTimer <= 0) {
      if (agent.pose === 'sleep') {
        agent.particleTimer = 1.6 + Math.random() * 1.1;
        spawnParticle(state, {
          kind: 'zzz',
          x: agent.x + 5,
          y: agent.y - 11,
          vx: 4,
          vy: -9,
          life: 1.5,
          maxLife: 1.5,
          text: Math.random() > 0.45 ? 'Z' : 'z',
          color: '#94A3B8',
        });
      } else if (agent.pose === 'work' || agent.pose === 'think') {
        agent.particleTimer = 1.1 + Math.random() * 0.9;
        spawnParticle(state, {
          kind: agent.pose === 'think' ? 'spark' : 'code',
          x: agent.x + (Math.random() * 10 - 5),
          y: agent.y - 12,
          vx: (Math.random() - 0.5) * 6,
          vy: -11,
          life: 1.0,
          maxLife: 1.0,
          text: agent.isError ? '!' : agent.pose === 'think' ? '✦' : '{ }',
          color: agent.isError ? '#EF4444' : CHARACTER_PROFILES[role].accentHex,
        });
      } else {
        agent.particleTimer = 2.0;
      }
    }
  }

  // Update Mochi the office cat
  const cat = state.cat;
  cat.purrTimer = Math.max(0, cat.purrTimer - clampedDt);
  cat.animTimer += clampedDt;
  if (!reducedMotion && cat.animTimer >= (cat.sleeping ? 0.65 : 0.22)) {
    cat.animTimer = 0;
    cat.frame = (cat.frame + 1) % 2;
  }

  if (cat.sleeping) {
    cat.sleepTimer -= clampedDt;
    if (cat.sleepTimer <= 0 && !reducedMotion) {
      cat.sleeping = false;
      cat.patrolIdx = (cat.patrolIdx + 1) % CAT_PATROL_POINTS.length;
      const target = CAT_PATROL_POINTS[cat.patrolIdx];
      cat.path = findTilePath({ tx: cat.tx, ty: cat.ty }, target);
    }
  } else {
    const moving = moveAlongPath(cat, 28, clampedDt);
    if (!moving) {
      cat.sleeping = true;
      cat.sleepTimer = 5 + Math.random() * 6;
    }
  }

  if (cat.purrTimer > 0 && Math.random() < clampedDt * 4) {
    spawnParticle(state, {
      kind: 'heart',
      x: cat.x + (Math.random() * 8 - 4),
      y: cat.y - 8,
      vx: (Math.random() - 0.5) * 5,
      vy: -12,
      life: 1.0,
      maxLife: 1.0,
      text: '♥',
      color: '#F43F5E',
    });
  }

  // Step particles
  for (let i = state.particles.length - 1; i >= 0; i -= 1) {
    const p = state.particles[i];
    p.x += p.vx * clampedDt;
    p.y += p.vy * clampedDt;
    p.life -= clampedDt;
    if (p.life <= 0) {
      state.particles.splice(i, 1);
    }
  }
}

function findFurnitureAtWorld(wx: number, wy: number): FurnitureDef | null {
  const tx = Math.floor(wx / TILE_SIZE);
  const ty = Math.floor(wy / TILE_SIZE);
  for (const f of OFFICE_FURNITURE) {
    if (tx >= f.tx && tx < f.tx + f.w && ty >= f.ty && ty < f.ty + f.h) {
      return f;
    }
  }
  return null;
}

export function pokeAtWorldPos(
  state: OfficeSimState,
  wx: number,
  wy: number,
): PokeResult | null {
  // 1. Check Mochi the cat
  const catDist = Math.hypot(wx - state.cat.x, wy - state.cat.y);
  if (catDist <= 14) {
    state.cat.purrTimer = 2.6;
    state.cat.sleeping = false;
    state.cat.sleepTimer = 3.0;
    for (let i = 0; i < 4; i += 1) {
      spawnParticle(state, {
        kind: 'heart',
        x: state.cat.x + (Math.random() * 10 - 5),
        y: state.cat.y - 7,
        vx: (Math.random() - 0.5) * 14,
        vy: -15 - Math.random() * 8,
        life: 1.1,
        maxLife: 1.1,
        text: '♥',
        color: '#F43F5E',
      });
    }
    const res: PokeResult = {
      sound: 'cat',
      title: 'Mochi (Kucing Kantor)',
      subtitle: 'Meong~ Lagi patroli keliling kantor biar nggak ada kabel server yang digigit.',
    };
    state.customCaption = {
      title: res.title,
      subtitle: res.subtitle,
      expiresAt: state.elapsedMs + 4200,
    };
    return res;
  }

  // 2. Check Agents (closest within 16px)
  let hitAgent: AgentActor | null = null;
  let bestDist = 17;
  for (const role of ALL_AGENT_ROLES) {
    const a = state.agents[role];
    const d = Math.hypot(wx - a.x, wy - (a.y - 3));
    if (d < bestDist) {
      bestDist = d;
      hitAgent = a;
    }
  }

  if (hitAgent) {
    const profile = CHARACTER_PROFILES[hitAgent.role];
    state.selectedRole = hitAgent.role;
    const room = OFFICE_ROOMS.find((r) => r.id === profile.roomId);

    if (hitAgent.pose === 'sleep') {
      hitAgent.startledTimer = 1.8;
      hitAgent.pose = 'startled';
      spawnParticle(state, {
        kind: 'bang',
        x: hitAgent.x,
        y: hitAgent.y - 14,
        vx: 0,
        vy: -14,
        life: 1.1,
        maxLife: 1.1,
        text: '!?',
        color: '#F59E0B',
      });
      const res: PokeResult = {
        sound: 'poke',
        selectedRole: hitAgent.role,
        title: `${profile.name} (${room?.title || profile.roleTitle}) · Kaget Bangun!`,
        subtitle: '“Eh?! Aku nggak tidur kok, cuma lagi nge-compile ide di kelopak mata!”',
      };
      state.customCaption = {
        title: res.title,
        subtitle: res.subtitle,
        expiresAt: state.elapsedMs + 4500,
      };
      return res;
    }

    spawnParticle(state, {
      kind: 'spark',
      x: hitAgent.x,
      y: hitAgent.y - 13,
      vx: 0,
      vy: -13,
      life: 0.9,
      maxLife: 0.9,
      text: '✦',
      color: profile.accentHex,
    });
    const res: PokeResult = {
      sound: 'poke',
      selectedRole: hitAgent.role,
      title: `${profile.name} · ${room?.title || profile.roleTitle}`,
      subtitle: hitAgent.statusText,
    };
    state.customCaption = {
      title: res.title,
      subtitle: res.subtitle,
      expiresAt: state.elapsedMs + 4500,
    };
    return res;
  }

  // 3. Check Interactive Furniture Easter Eggs
  const furn = findFurnitureAtWorld(wx, wy);
  if (furn) {
    let res: PokeResult | null = null;
    if (furn.kind === 'coffee_machine' || furn.kind === 'water_cooler') {
      state.props.coffeeBrewTimer = 2.4;
      for (let i = 0; i < 5; i += 1) {
        spawnParticle(state, {
          kind: 'steam',
          x: wx + (Math.random() * 10 - 5),
          y: wy - 4,
          vx: (Math.random() - 0.5) * 8,
          vy: -16 - Math.random() * 6,
          life: 1.0,
          maxLife: 1.0,
          color: '#FFFFFF',
        });
      }
      res = {
        sound: 'coffee',
        title: furn.label || 'Mesin Kopi Espresso',
        subtitle: 'Menyeduh double-shot biar tim AI tetap melek dan bebas halusinasi!',
      };
    } else if (furn.kind === 'aquarium') {
      state.props.aquariumSplashTimer = 2.2;
      for (let i = 0; i < 6; i += 1) {
        spawnParticle(state, {
          kind: 'bubble',
          x: wx + (Math.random() * 16 - 8),
          y: wy - 2,
          vx: (Math.random() - 0.5) * 8,
          vy: -15,
          life: 1.0,
          maxLife: 1.0,
          color: '#38BDF8',
        });
      }
      res = {
        sound: 'aquarium',
        title: 'Akuarium Ikan Mas',
        subtitle: 'Ikan koi piksel ikut memantau jalannya pemikiran tim.',
      };
    } else if (furn.kind === 'arcade') {
      state.props.arcadePlayTimer = 2.5;
      spawnParticle(state, {
        kind: 'confetti',
        x: wx,
        y: wy - 6,
        vx: 0,
        vy: -14,
        life: 1.0,
        maxLife: 1.0,
        text: '+1UP',
        color: '#A855F7',
      });
      res = {
        sound: 'arcade',
        title: 'Mesin Arcade Retro',
        subtitle: 'Rekor tertinggi hari ini masih dipegang Koko setelah beresin 14 bug berturut-turut.',
      };
    } else if (furn.kind === 'duck_table') {
      state.props.duckQuackTimer = 1.8;
      spawnParticle(state, {
        kind: 'bang',
        x: wx,
        y: wy - 8,
        vx: 4,
        vy: -13,
        life: 1.0,
        maxLife: 1.0,
        text: 'Kwek!',
        color: '#FACC15',
      });
      res = {
        sound: 'duck',
        title: 'Bebek Karet QA',
        subtitle: 'Konsultan debugging paling sabar — tinggal ceritain error-nya ke si bebek!',
      };
    } else if (furn.kind === 'server_rack') {
      state.props.serverBoostTimer = 2.6;
      spawnParticle(state, {
        kind: 'spark',
        x: wx,
        y: wy - 6,
        vx: 0,
        vy: -12,
        life: 0.9,
        maxLife: 0.9,
        text: '⚡',
        color: '#10B981',
      });
      res = {
        sound: 'server',
        title: furn.label || 'Rak Server AI',
        subtitle: 'Kipas pendingin aktif — jalur inference dan verifier berjalan normal.',
      };
    } else if (furn.kind === 'whiteboard') {
      res = {
        sound: 'poke',
        title: 'Papan Tulis Arsitektur',
        subtitle: 'Coretan strategi desain, layout modular, dan larangan keras AI slop.',
      };
    }

    if (res) {
      state.customCaption = {
        title: res.title,
        subtitle: res.subtitle,
        expiresAt: state.elapsedMs + 4200,
      };
      return res;
    }
  }

  // 4. Clicked empty spot inside a room -> show room caption
  const tx = Math.floor(wx / TILE_SIZE);
  const ty = Math.floor(wy / TILE_SIZE);
  const room = OFFICE_ROOMS.find(
    (r) => tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h,
  );
  if (room) {
    state.selectedRole = null;
    const res: PokeResult = {
      sound: 'poke',
      title: room.title,
      subtitle: 'Ketuk karakter yang tidur buat membangunkan mereka, atau sentuh barang di ruangan!',
    };
    state.customCaption = {
      title: res.title,
      subtitle: res.subtitle,
      expiresAt: state.elapsedMs + 3400,
    };
    return res;
  }

  return null;
}
