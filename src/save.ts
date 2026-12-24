import { CHARACTERS, MODIFIERS, WEAPONS } from './sim/content.ts';
import type { CharacterId, ModifierId, WeaponId } from './sim/types.ts';
import { HATS, itemUnlock, hatUnlock, type HatId } from './unlocks.ts';

/** GitHub Pages shares one storage between every site of an account, so all keys carry the game's name. */
export const SAVE_KEY = 'open-bonk/save';
const BROKEN_PREFIX = 'open-bonk/save.broken-';
const VERSION = 1;

export interface Settings {
  cameraAssist: boolean;
  /** Multiplies every camera input. */
  cameraSpeed: number;
  invertY: boolean;
  /** Less shaking and fewer particles. */
  calmEffects: boolean;
  largeText: boolean;
}

/** What one player brings to the next Run. */
export interface Loadout {
  cat: CharacterId;
  /** Replaces the cat's own Starting Item. */
  item: WeaponId | null;
  hat: HatId | null;
}

export interface SaveData {
  version: number;
  settings: Settings;
  sardines: number;
  /** Ids from a newer release are kept even if this one does not know them. */
  unlocks: string[];
  modifiers: ModifierId[];
  loadouts: [Loadout, Loadout];
}

export type SaveProblem = 'unreadable' | 'unavailable';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export const freshSave = (calmEffects = false): SaveData => ({
  version: VERSION,
  settings: { cameraAssist: true, cameraSpeed: 1, invertY: false, calmEffects, largeText: false },
  sardines: 0,
  unlocks: [],
  modifiers: [],
  loadouts: [
    { cat: 'taiga', item: null, hat: null },
    { cat: 'kobe', item: null, hat: null },
  ],
});

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Reads every field on its own, so one bad value never costs the rest.
 * `damaged` tells whether anything had to be replaced.
 */
export function parseSave(text: string, fallback: SaveData): { data: SaveData; damaged: boolean } {
  const data = structuredClone(fallback);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { data, damaged: true };
  }
  if (!isObject(raw) || raw.version !== VERSION) return { data, damaged: true };
  let damaged = false;
  const take = <T>(value: unknown, valid: (v: unknown) => boolean, otherwise: T): T => {
    if (value === undefined) return otherwise;
    if (valid(value)) return value as T;
    damaged = true;
    return otherwise;
  };
  const bool = (v: unknown) => typeof v === 'boolean';

  const settings = take<Record<string, unknown>>(raw.settings, isObject, {});
  const s = data.settings;
  s.cameraAssist = take(settings.cameraAssist, bool, s.cameraAssist);
  s.cameraSpeed = take(settings.cameraSpeed, (v) => typeof v === 'number' && v >= 0.25 && v <= 4, s.cameraSpeed);
  s.invertY = take(settings.invertY, bool, s.invertY);
  s.calmEffects = take(settings.calmEffects, bool, s.calmEffects);
  s.largeText = take(settings.largeText, bool, s.largeText);

  data.sardines = take(raw.sardines, (v) => Number.isSafeInteger(v) && (v as number) >= 0, 0);
  const strings = (value: unknown) => {
    const list = take<unknown[]>(value, Array.isArray, []);
    return [...new Set(list.filter((v) => take(v, (x) => typeof x === 'string', null) !== null))] as string[];
  };
  data.unlocks = strings(raw.unlocks);
  data.modifiers = strings(raw.modifiers).filter((id) => Object.hasOwn(MODIFIERS, id)) as ModifierId[];

  const loadouts = take<unknown[]>(raw.loadouts, Array.isArray, []);
  data.loadouts.forEach((mine, i) => {
    const l = take<Record<string, unknown>>(loadouts[i], isObject, {});
    mine.cat = take(l.cat, (v) => typeof v === 'string' && Object.hasOwn(CHARACTERS, v), mine.cat);
    const item = take<WeaponId | null>(l.item, (v) => v === null || (typeof v === 'string' && Object.hasOwn(WEAPONS, v)), null);
    const hat = take<HatId | null>(l.hat, (v) => v === null || (typeof v === 'string' && Object.hasOwn(HATS, v)), null);
    // Only what was really unlocked can be brought along.
    mine.item = item && data.unlocks.includes(itemUnlock(item)) ? item : null;
    mine.hat = hat && data.unlocks.includes(hatUnlock(hat)) ? hat : null;
  });
  return { data, damaged };
}

/** The player's progress and preferences in this browser. The game goes on without storage. */
export class SaveFile {
  data: SaveData;
  problem: SaveProblem | null = null;

  constructor(
    private readonly store: () => Store,
    fallback: SaveData,
  ) {
    this.data = fallback;
    this.refresh();
  }

  /** Changes the save on top of what is stored now, so a second tab does not undo the first. */
  update(change: (data: SaveData) => void): void {
    this.refresh();
    change(this.data);
    try {
      this.store().setItem(SAVE_KEY, JSON.stringify(this.data));
    } catch {
      this.problem = 'unavailable';
    }
  }

  private refresh(): void {
    // Once writing failed, memory is ahead of the storage.
    if (this.problem === 'unavailable') return;
    try {
      const store = this.store();
      const text = store.getItem(SAVE_KEY);
      if (text === null) return;
      const { data, damaged } = parseSave(text, this.data);
      this.data = data;
      if (damaged) {
        // The original stays available, under another name, before anything replaces it.
        store.setItem(BROKEN_PREFIX + Date.now(), text);
        store.setItem(SAVE_KEY, JSON.stringify(data));
        this.problem = 'unreadable';
      }
    } catch {
      this.problem = 'unavailable';
    }
  }
}
