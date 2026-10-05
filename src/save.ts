// Progress lives in localStorage. Every read and write is guarded: storage can
// be missing or blocked (private windows, previews), and the game must still run.

export interface SavedCreature {
  model: string;
  color: number;
  realFold: boolean;
}

export interface SaveData {
  version: 1;
  garden: SavedCreature[];
  current: { model: string; step: number } | null;
  assist: boolean;
  near: boolean;
  seenTutorial: boolean;
}

const KEY = "paper-garden-save";

export function defaultSave(): SaveData {
  return { version: 1, garden: [], current: null, assist: true, near: false, seenTutorial: false };
}

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSave();
    const data = JSON.parse(raw) as Partial<SaveData>;
    return { ...defaultSave(), ...data, version: 1 };
  } catch {
    return defaultSave();
  }
}

export function writeSave(data: SaveData): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Storage unavailable: progress just won't persist.
  }
}
