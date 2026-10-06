import { STARTER_MODELS } from "./fold/models";
import { newGardenCode, type Plane } from "./planes/mail";

// Progress lives in localStorage. Every read and write is guarded: storage can
// be missing or blocked (private windows, previews), and the game must still run.

export interface SavedCreature {
  model: string;
  color: number;
  realFold: boolean;
}

export type FoldMode = "daily" | "wish" | "free";

export interface SaveData {
  version: 1;
  garden: SavedCreature[];
  current: { model: string; step: number; mode: FoldMode } | null;
  /** Models the player can fold; more are unlocked by garden wishes. */
  unlocked: string[];
  /** A garden resident (by index) wishing for a friend. */
  wish: { by: number; model: string } | null;
  wishesGranted: number;
  /** Local date (YYYY-MM-DD) of the last finished daily fold. */
  lastDaily: string | null;
  assist: boolean;
  near: boolean;
  seenTutorial: boolean;
  /** This garden's address for paper planes. */
  code: string;
  /** Planes that arrived but haven't been opened yet. */
  inbox: Plane[];
  lastFriendPlane: number;
  lastRandomCatch: number;
  welcomed: boolean;
  planesSent: number;
}

const KEY = "paper-garden-save";

export function defaultSave(): SaveData {
  return {
    version: 1,
    garden: [],
    current: null,
    unlocked: [...STARTER_MODELS],
    wish: null,
    wishesGranted: 0,
    lastDaily: null,
    assist: true,
    near: false,
    seenTutorial: false,
    code: newGardenCode(),
    inbox: [],
    lastFriendPlane: 0,
    lastRandomCatch: 0,
    welcomed: false,
    planesSent: 0,
  };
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
