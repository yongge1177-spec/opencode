const LAB_SESSION_IDS_KEY = 'horus-3d-lab-session-ids';
const LAB_SESSION_DIRS_KEY = 'horus-3d-lab-session-dirs';
const LAB_SELECTED_MODEL_KEY = 'horus-3d-lab-model';

export function getLabSessionIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LAB_SESSION_IDS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function isLabSessionId(id?: string | null): boolean {
  if (!id) return false;
  return getLabSessionIds().includes(id);
}

export function getLabSessionDirs(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LAB_SESSION_DIRS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function registerLabSession(id: string, directory?: string | null): void {
  if (typeof window === 'undefined' || !id) return;
  try {
    const ids = getLabSessionIds();
    if (!ids.includes(id)) {
      localStorage.setItem(LAB_SESSION_IDS_KEY, JSON.stringify([id, ...ids].slice(0, 100)));
    }
    if (directory) {
      const dirs = getLabSessionDirs();
      dirs[id] = directory;
      localStorage.setItem(LAB_SESSION_DIRS_KEY, JSON.stringify(dirs));
    }
  } catch {
    // ignore storage errors
  }
}

export function unregisterLabSession(id: string): void {
  if (typeof window === 'undefined' || !id) return;
  try {
    const ids = getLabSessionIds().filter((x) => x !== id);
    localStorage.setItem(LAB_SESSION_IDS_KEY, JSON.stringify(ids));
    const dirs = getLabSessionDirs();
    if (dirs[id]) {
      delete dirs[id];
      localStorage.setItem(LAB_SESSION_DIRS_KEY, JSON.stringify(dirs));
    }
  } catch {
    // ignore storage errors
  }
}

export type Lab3DEngineId = 'hunyuan3d' | 'trellis' | 'blender' | 'threejs';

const LAB_SELECTED_ENGINE_KEY = 'horus-3d-lab-engine';

export function getSavedLabModel(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem(LAB_SELECTED_MODEL_KEY) || '';
  } catch {
    return '';
  }
}

export function saveLabModel(modelKey: string): void {
  if (typeof window === 'undefined' || !modelKey) return;
  try {
    localStorage.setItem(LAB_SELECTED_MODEL_KEY, modelKey);
  } catch {
    // ignore
  }
}

export function getSavedLabEngine(): Lab3DEngineId {
  if (typeof window === 'undefined') return 'hunyuan3d';
  try {
    const raw = localStorage.getItem(LAB_SELECTED_ENGINE_KEY);
    if (raw === 'hunyuan3d' || raw === 'trellis' || raw === 'blender' || raw === 'threejs') return raw;
    return 'hunyuan3d';
  } catch {
    return 'hunyuan3d';
  }
}

export function saveLabEngine(engine: Lab3DEngineId): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LAB_SELECTED_ENGINE_KEY, engine);
  } catch {
    // ignore
  }
}
