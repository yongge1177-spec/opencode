import { createOpencodeClient } from '@opencode-ai/sdk/client';
import type {
  Event,
  FileContent,
  FileNode,
  Message,
  Part,
  ProviderListResponse,
  Session,
  SessionStatus,
} from '@opencode-ai/sdk/client';

import {
  detectModelBrand,
  detectProviderBrand,
  type BrandId,
} from '../components/BrandLogo';

export type {
  Event,
  FileContent,
  FileNode,
  Message,
  Part,
  ProviderListResponse,
  Session,
  SessionStatus,
};

export interface ChatMessageEntry {
  info: Message;
  parts: Part[];
}

export interface ModelCapabilities {
  reasoning: boolean;
  attachment: boolean;
  toolcall: boolean;
  text: boolean;
  image: boolean;
  pdf: boolean;
  audio: boolean;
  video: boolean;
}

export interface ModelOption {
  providerID: string;
  providerName: string;
  providerBrand: BrandId;
  modelID: string;
  modelName: string;
  brand: BrandId;
  connected: boolean;
  isFree: boolean;
  status?: string;
  contextLimit: number;
  capabilities: ModelCapabilities;
}

export const LOCAL_QWEN_MODEL_KEY = 'local/qwen3-4b-q4_k_m';
export const ANTIGRAVITY_MODEL_KEY = 'google/antigravity-preview-09-2026';

const LOCAL_QWEN_MODEL: ModelOption = {
  providerID: 'local',
  providerName: 'Model Lokal',
  providerBrand: 'qwen',
  modelID: 'qwen3-4b-q4_k_m',
  modelName: 'Qwen3 4B Local',
  brand: 'qwen',
  connected: true,
  isFree: true,
  status: 'local-file',
  contextLimit: 4_096,
  capabilities: {
    reasoning: true,
    attachment: false,
    toolcall: false,
    text: true,
    image: false,
    pdf: false,
    audio: false,
    video: false,
  },
};

const ANTIGRAVITY_MODEL: ModelOption = {
  providerID: 'google',
  providerName: 'Google Antigravity',
  providerBrand: 'google',
  modelID: 'antigravity-preview-09-2026',
  modelName: 'Antigravity Agent (agy CLI)',
  brand: 'google',
  connected: true,
  isFree: false,
  status: 'agent-remote',
  contextLimit: 1_000_000,
  capabilities: {
    reasoning: true,
    attachment: true,
    toolcall: true,
    text: true,
    image: true,
    pdf: true,
    audio: false,
    video: false,
  },
};

const OPENCODE_BASE_URL =
  typeof window !== 'undefined'
    ? `${window.location.origin}/api/opencode`
    : 'http://127.0.0.1:3000/api/opencode';

const OPENCODE_SLOT_STORAGE_KEY = 'horus-opencode-slot';
export const OPENCODE_TOTAL_SLOTS = 10;

export function getActiveOpencodeSlot(): number {
  if (typeof window === 'undefined') return 1;
  try {
    const raw = Number(window.localStorage.getItem(OPENCODE_SLOT_STORAGE_KEY) || '1');
    if (Number.isFinite(raw)) {
      const slot = Math.trunc(raw);
      if (slot >= 1 && slot <= OPENCODE_TOTAL_SLOTS) return slot;
    }
  } catch {
    // ignore storage access issues
  }
  return 1;
}

export function setActiveOpencodeSlot(slot: number): number {
  const normalized = Math.min(OPENCODE_TOTAL_SLOTS, Math.max(1, Math.trunc(Number(slot) || 1)));
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(OPENCODE_SLOT_STORAGE_KEY, String(normalized));
    } catch {
      // ignore storage errors
    }
  }
  return normalized;
}

function opencodeSlotFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const slot = String(getActiveOpencodeSlot());
  const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
  if (!headers.has('x-opencode-slot')) {
    headers.set('x-opencode-slot', slot);
  }
  return globalThis.fetch(input, {
    ...init,
    headers,
  });
}

export const opencode = createOpencodeClient({
  baseUrl: OPENCODE_BASE_URL,
  fetch: opencodeSlotFetch as unknown as typeof globalThis.fetch,
});

function speedRank(modelID: string): number {
  const id = modelID.toLowerCase();
  if (id.includes('deepseek') && id.includes('flash')) return 0;
  if (id.includes('flash') || id.includes('lightning')) return 1;
  if (id.includes('fast') || id.includes('mini') || id.includes('haiku')) return 2;
  if (id === 'big-pickle') return 5;
  return 3;
}

export function extractModelOptions(providerData: ProviderListResponse | null): ModelOption[] {
  if (!providerData) return [LOCAL_QWEN_MODEL, ANTIGRAVITY_MODEL];
  const options: ModelOption[] = [LOCAL_QWEN_MODEL, ANTIGRAVITY_MODEL];
  const connectedSet = new Set(providerData.connected || []);

  for (const provider of providerData.all || []) {
    const isConnected = connectedSet.has(provider.id);
    if (!isConnected) continue;

    const providerBrand = detectProviderBrand(provider.id);

    for (const [modelKey, model] of Object.entries(provider.models || {})) {
      if (model.status === 'deprecated') continue;
      const inputCost = model.cost?.input ?? 0;
      const outputCost = model.cost?.output ?? 0;
      const modelID = model.id || modelKey;
      const modelName = model.name || modelID;
      const rawCaps = (model as {
        capabilities?: {
          reasoning?: boolean;
          attachment?: boolean;
          toolcall?: boolean;
          input?: {
            text?: boolean;
            image?: boolean;
            pdf?: boolean;
            audio?: boolean;
            video?: boolean;
          };
        };
        limit?: { context?: number };
      }).capabilities;
      const rawLimit = (model as { limit?: { context?: number } }).limit;
      const inputCaps = rawCaps?.input;

      options.push({
        providerID: provider.id,
        providerName: provider.name || provider.id,
        providerBrand,
        modelID,
        modelName,
        brand: detectModelBrand(provider.id, modelID, modelName),
        connected: isConnected,
        isFree: inputCost === 0 && outputCost === 0,
        status: model.status,
        contextLimit: rawLimit?.context ?? 128_000,
        capabilities: {
          reasoning: Boolean(rawCaps?.reasoning),
          attachment: Boolean(rawCaps?.attachment),
          toolcall: rawCaps?.toolcall !== false,
          text: inputCaps?.text !== false,
          image: Boolean(inputCaps?.image),
          pdf: Boolean(inputCaps?.pdf),
          audio: Boolean(inputCaps?.audio),
          video: Boolean(inputCaps?.video),
        },
      });
    }
  }

  options.sort((a, b) => {
    if (a.providerID === 'opencode' && b.providerID !== 'opencode') return -1;
    if (a.providerID !== 'opencode' && b.providerID === 'opencode') return 1;
    if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
    const rankDiff = speedRank(a.modelID) - speedRank(b.modelID);
    if (rankDiff !== 0) return rankDiff;
    return a.modelName.localeCompare(b.modelName);
  });

  return options;
}

export function formatRelativeTime(timestampMs?: number): string {
  if (!timestampMs) return '';
  const diff = Date.now() - timestampMs;
  if (diff < 60_000) return 'Just now';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(timestampMs).toLocaleDateString();
}

export interface QuestionOption {
  label: string;
  description: string;
}

export interface QuestionInfo {
  question: string;
  header: string;
  options: QuestionOption[];
  multiple?: boolean;
  custom?: boolean;
}

export interface PendingQuestionRequest {
  id: string;
  sessionID: string;
  questions: QuestionInfo[];
  tool?: {
    messageID: string;
    callID: string;
  };
}

export interface PendingPermissionRequest {
  id: string;
  sessionID: string;
  permission: string;
  patterns: string[];
  metadata: Record<string, unknown>;
  always: string[];
  tool?: {
    messageID: string;
    callID: string;
  };
}

function buildDirectoryQuery(directory?: string | null): string {
  if (!directory) return '';
  return `?directory=${encodeURIComponent(directory)}`;
}

export async function listPendingQuestions(directory?: string | null): Promise<PendingQuestionRequest[]> {
  const res = await opencodeSlotFetch(`${OPENCODE_BASE_URL}/question${buildDirectoryQuery(directory)}`);
  if (!res.ok) return [];
  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? (data as PendingQuestionRequest[]) : [];
}

export async function replyToQuestion(
  requestID: string,
  answers: string[][],
  directory?: string | null,
): Promise<void> {
  const res = await opencodeSlotFetch(
    `${OPENCODE_BASE_URL}/question/${encodeURIComponent(requestID)}/reply${buildDirectoryQuery(directory)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers }),
    },
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Gagal mengirim jawaban (${res.status})`);
  }
}

export async function rejectQuestion(requestID: string, directory?: string | null): Promise<void> {
  const res = await opencodeSlotFetch(
    `${OPENCODE_BASE_URL}/question/${encodeURIComponent(requestID)}/reject${buildDirectoryQuery(directory)}`,
    { method: 'POST' },
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Gagal melewati pertanyaan (${res.status})`);
  }
}

export async function listPendingPermissions(directory?: string | null): Promise<PendingPermissionRequest[]> {
  const res = await opencodeSlotFetch(`${OPENCODE_BASE_URL}/permission${buildDirectoryQuery(directory)}`);
  if (!res.ok) return [];
  const data = (await res.json()) as unknown;
  return Array.isArray(data) ? (data as PendingPermissionRequest[]) : [];
}

export async function replyToPermission(
  requestID: string,
  reply: 'once' | 'always' | 'reject',
  message?: string,
  directory?: string | null,
): Promise<void> {
  const res = await opencodeSlotFetch(
    `${OPENCODE_BASE_URL}/permission/${encodeURIComponent(requestID)}/reply${buildDirectoryQuery(directory)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reply, ...(message ? { message } : {}) }),
    },
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Gagal mengirim izin (${res.status})`);
  }
}

export interface OpencodePoolSlot {
  id: number;
  slug: string;
  name: string;
  role: string;
  port: number;
  status: 'ready' | 'starting' | 'standby';
  phase: 'standby' | 'downloading' | 'booting' | 'ready' | 'retrying';
  error: string | null;
  pid: number | null;
  installed: boolean;
  dbExists: boolean;
  dbSizeBytes: number;
  dataDir: string;
  lastUsedAt: number;
  uptimeMs: number;
  tunnelMode: 'auto' | 'custom' | 'off';
  tunnelUrl: string | null;
  customTunnelUrl: string | null;
  tunnelStatus: 'connected' | 'starting' | 'offline' | 'error';
  tunnelLatencyMs: number | null;
  tunnelError: string | null;
  lastTunnelPingAt?: number | null;
  tunnelKeepAliveActive?: boolean;
}

export interface OpencodePoolSummary {
  totalSlots: number;
  installedCount: number;
  activeRunningCount: number;
  activeTunnelCount: number;
  keepAliveIntervalSec?: number;
  maxHotSlots: number;
  freeMemMb: number;
  totalMemMb: number;
  slots: OpencodePoolSlot[];
}

export async function fetchOpencodePool(): Promise<OpencodePoolSummary> {
  const res = await globalThis.fetch('/api/opencode-pool');
  if (!res.ok) {
    throw new Error(`Gagal memuat OpenCode pool (${res.status})`);
  }
  return (await res.json()) as OpencodePoolSummary;
}

export async function startOpencodeSlotApi(slot: number): Promise<{ ok: boolean; pool: OpencodePoolSummary }> {
  const res = await globalThis.fetch(`/api/opencode-pool/${slot}/start`, { method: 'POST' });
  const data = (await res.json()) as { ok: boolean; pool: OpencodePoolSummary };
  return data;
}

export async function stopOpencodeSlotApi(slot: number): Promise<{ ok: boolean; pool: OpencodePoolSummary }> {
  const res = await globalThis.fetch(`/api/opencode-pool/${slot}/stop`, { method: 'POST' });
  return (await res.json()) as { ok: boolean; pool: OpencodePoolSummary };
}

export async function restartOpencodeSlotApi(slot: number): Promise<{ ok: boolean; pool: OpencodePoolSummary }> {
  const res = await globalThis.fetch(`/api/opencode-pool/${slot}/restart`, { method: 'POST' });
  return (await res.json()) as { ok: boolean; pool: OpencodePoolSummary };
}

export async function startOpencodeSlotTunnelApi(
  slot: number,
  refresh = false,
): Promise<{ ok: boolean; tunnelUrl?: string | null; error?: string; pool: OpencodePoolSummary }> {
  const res = await globalThis.fetch(`/api/opencode-pool/${slot}/tunnel/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh }),
  });
  return (await res.json()) as { ok: boolean; tunnelUrl?: string | null; error?: string; pool: OpencodePoolSummary };
}

export async function stopOpencodeSlotTunnelApi(
  slot: number,
): Promise<{ ok: boolean; pool: OpencodePoolSummary }> {
  const res = await globalThis.fetch(`/api/opencode-pool/${slot}/tunnel/stop`, { method: 'POST' });
  return (await res.json()) as { ok: boolean; pool: OpencodePoolSummary };
}

export async function setOpencodeSlotTunnelUrlApi(
  slot: number,
  url: string,
): Promise<{ ok: boolean; latencyMs?: number; error?: string; pool: OpencodePoolSummary }> {
  const res = await globalThis.fetch(`/api/opencode-pool/${slot}/tunnel/custom`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  return (await res.json()) as { ok: boolean; latencyMs?: number; error?: string; pool: OpencodePoolSummary };
}

export async function startAllSlotTunnelsApi(): Promise<{ ok: boolean; pool: OpencodePoolSummary }> {
  const res = await globalThis.fetch('/api/opencode-pool/tunnels/start-all', { method: 'POST' });
  return (await res.json()) as { ok: boolean; pool: OpencodePoolSummary };
}

export async function keepaliveOpencodePoolApi(): Promise<{
  ok: boolean;
  activeTunnelCount: number;
  activeRunningCount: number;
}> {
  const res = await globalThis.fetch('/api/opencode-pool/keepalive', { method: 'POST' });
  return (await res.json()) as { ok: boolean; activeTunnelCount: number; activeRunningCount: number };
}

export interface RemoteOpencodeConnectorStatus {
  active: boolean;
  mode: 'remote' | 'local';
  url: string;
  label: string;
  lastLatencyMs: number | null;
  healthy: boolean;
  error: string | null;
  updatedAt: string | null;
}

export async function fetchOpencodeConnector(): Promise<RemoteOpencodeConnectorStatus> {
  const res = await globalThis.fetch('/api/opencode-connector');
  if (!res.ok) {
    throw new Error(`Gagal memuat status konektor (${res.status})`);
  }
  return (await res.json()) as RemoteOpencodeConnectorStatus;
}

export async function testOpencodeConnectorApi(
  url: string,
): Promise<{ ok: boolean; latencyMs: number; version?: string; error?: string }> {
  const res = await globalThis.fetch('/api/opencode-connector/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  return (await res.json()) as { ok: boolean; latencyMs: number; version?: string; error?: string };
}

export async function connectRemoteOpencodeApi(
  url: string,
  label?: string,
): Promise<{ ok: boolean; latencyMs?: number; version?: string; error?: string }> {
  const res = await globalThis.fetch('/api/opencode-connector/connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url, label }),
  });
  return (await res.json()) as { ok: boolean; latencyMs?: number; version?: string; error?: string };
}

export async function disconnectRemoteOpencodeApi(): Promise<{ ok: boolean }> {
  const res = await globalThis.fetch('/api/opencode-connector/disconnect', { method: 'POST' });
  return (await res.json()) as { ok: boolean };
}

