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

export interface ModelOption {
  providerID: string;
  providerName: string;
  providerBrand: BrandId;
  modelID: string;
  modelName: string;
  brand: BrandId;
  connected: boolean;
  isFree: boolean;
}

const OPENCODE_BASE_URL =
  typeof window !== 'undefined'
    ? `${window.location.origin}/api/opencode`
    : 'http://127.0.0.1:3000/api/opencode';

export const opencode = createOpencodeClient({
  baseUrl: OPENCODE_BASE_URL,
  fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
    globalThis.fetch(input, init)) as unknown as typeof globalThis.fetch,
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
  if (!providerData) return [];
  const connectedSet = new Set(providerData.connected || []);
  const options: ModelOption[] = [];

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
      options.push({
        providerID: provider.id,
        providerName: provider.name || provider.id,
        providerBrand,
        modelID,
        modelName,
        brand: detectModelBrand(provider.id, modelID, modelName),
        connected: isConnected,
        isFree: inputCost === 0 && outputCost === 0,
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
