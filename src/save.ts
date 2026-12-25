import { CHARACTERS, MODIFIERS, WEAPONS } from './sim/content.ts';
import { QUALITIES, type Quality } from './render/quality.ts';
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
  quality: Quality;
}

/** What one player brings to the next Run. */
export interface Loadout {
  cat: CharacterId;
  /** Replaces the cat's own Starting Item. */
  item: WeaponId | null;
  hat: HatId | null;
}

interface Settled {
  run: number;
  sardines: number;
}

/** More than anybody has open in different tabs. */
const MOST_SETTLED = 20;

export interface SaveData {
  version: number;
  settings: Settings;
  sardines: number;
  /** Ids from a newer release are kept even if this one does not know them. */
  unlocks: string[];
  modifiers: ModifierId[];
  loadouts: [Loadout, Loadout];
  /** What the last shared Runs have paid here so far, newest last. A page that returns to one only gets the rest. */
  settled: Settled[];
}

export type SaveProblem = 'unreadable' | 'unavailable';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export const freshSave = (calmEffects = false): SaveData => ({
  version: VERSION,
  settings: { cameraAssist: true, cameraSpeed: 1, invertY: false, calmEffects, largeText: false, quality: 'auto' },
  sardines: 0,
  unlocks: [],
  modifiers: [],
  loadouts: [
    { cat: 'taiga', item: null, hat: null },
    { cat: 'kobe', item: null, hat: null },
  ],
  settled: [],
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
  s.quality = take(settings.quality, (v) => QUALITIES.includes(v as Quality), s.quality);

  data.sardines = take(raw.sardines, (v) => Number.isSafeInteger(v) && (v as number) >= 0, 0);
  const strings = (value: unknown) => {
    const list = take<unknown[]>(value, Array.isArray, []);
    return [...new Set(list.filter((v) => take(v, (x) => typeof x === 'string', null) !== null))] as string[];
  };
  const count = (v: unknown) => Number.isSafeInteger(v) && (v as number) >= 0;
  // The first release with shared Runs kept only one.
  const settled = take<unknown[]>(isObject(raw.settled) ? [raw.settled] : raw.settled, Array.isArray, []);
  data.settled = settled.flatMap((one) => take<Settled | null>(one, (v) => isObject(v) && count(v.run) && count(v.sardines), null) ?? []);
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

/** Pays what a shared Run has earned in all, however often and in whatever order it is reported. */
export function paySharedRun(data: SaveData, run: number, earned: number): void {
  const before = data.settled.find((s) => s.run === run)?.sardines ?? 0;
  if (earned <= before) return;
  data.sardines = Math.min(Number.MAX_SAFE_INTEGER, data.sardines + earned - before);
  data.settled = [...data.settled.filter((s) => s.run !== run), { run, sardines: earned }].slice(-MOST_SETTLED);
}

/** The player's progress and preferences in this browser. The game goes on without storage. */
export class SaveFile {
  data: SaveData;
  problem: SaveProblem | null = null;
  /** The last known content of the storage, without the changes that could not be written. */
  private stored: SaveData;
  private pending: ((data: SaveData) => void)[] = [];
  private copied: string | undefined;

  constructor(
    private readonly store: () => Store,
    fallback: SaveData,
  ) {
    this.data = this.stored = fallback;
    this.sync();
  }

  /**
   * Changes the save on top of what is stored now, so a second tab does not
   * undo the first. A change that cannot be written waits for the next one, and
   * may then run again on newer data.
   */
  update(change: (data: SaveData) => void): void {
    this.pending.push(change);
    this.sync();
  }

  private sync(): void {
    try {
      const store = this.store();
      const text = store.getItem(SAVE_KEY);
      let damaged = false;
      if (text !== null) ({ data: this.stored, damaged } = parseSave(text, this.stored));
      this.replay();
      if (damaged && text !== this.copied) {
        // The original stays available, under another name, before anything replaces it.
        store.setItem(BROKEN_PREFIX + Date.now(), text!);
        this.copied = text!;
      }
      if (damaged || this.pending.length) store.setItem(SAVE_KEY, JSON.stringify(this.data));
      this.stored = this.data;
      this.pending = [];
      if (damaged) this.problem = 'unreadable';
      else if (this.problem === 'unavailable') this.problem = null;
    } catch {
      this.replay();
      this.problem = 'unavailable';
    }
  }

  private replay(): void {
    this.data = structuredClone(this.stored);
    for (const change of this.pending) change(this.data);
  }
}
