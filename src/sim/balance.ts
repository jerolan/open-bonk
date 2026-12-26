import type { Stats } from './types.ts';

type Frozen<T> = T extends object ? { readonly [K in keyof T]: Frozen<T[K]> } : T;

export function freeze<T>(value: T): Frozen<T> {
  if (typeof value === 'object' && value !== null) Object.values(Object.freeze(value)).forEach(freeze);
  return value as Frozen<T>;
}

const BASE: Stats = {
  maxHp: 100,
  speed: 7,
  damage: 1,
  cooldown: 1,
  area: 1,
  critChance: 0.05,
  pickupRadius: 2.6,
  dodgeCooldown: 1.8,
  luck: 1,
  regen: 0,
};

/**
 * The official numbers of the game, by domain, and the only place where they are written. A Run
 * reads them through `run.balance`, so one Run can play by other numbers without touching these
 * or any other Run. Shapes and timings of single moves stay with the code that performs them.
 *
 * `lab/catalog.ts` explains every one of them; `docs/balance.md` is generated from both.
 */
export const OFFICIAL = freeze({
  characters: {
    cabesita: { ...BASE, luck: 2.5 },
    kobe: { ...BASE, maxHp: 80, speed: 8.6, dodgeCooldown: 1.45 },
    taiga: { ...BASE },
    wallenna: { ...BASE, maxHp: 140, speed: 6.1, damage: 1.1 },
  },

  /** Damage is per hit, before what the player adds. An evolved Weapon keeps its first attack. */
  weapons: {
    claws: { cooldown: 0.85, damage: 12, spinDamage: 26 },
    jabs: { cooldown: 1.2, damage: 4 },
    amulet: { cooldown: 1.05, damage: 9 },
    slam: { cooldown: 1.9, damage: 24, waveDamage: 18 },
    yarn: { cooldown: 3.6, damage: 11 },
    hairball: { cooldown: 2.3, damage: 14, puddleDamage: 6, burstDamage: 40 },
    tornado: { cooldown: 1.5, damage: 13 },
    fortune: { cooldown: 1.15, damage: 14, splitDamage: 9 },
    meteors: { cooldown: 1.9, damage: 34 },
  },

  /** What each level adds, unless it says otherwise. */
  passives: {
    catnip: { cooldown: 0.76 },
    paws: { area: 0.25 },
    zoomies: { speed: 0.1, dodgeCooldown: 0.8, damageBase: 8, damage: 12 },
    whiskers: { pickup: 0.7 },
    hiss: { damage: 10 },
    tuna: { maxHp: 35, regen: 0.7 },
    post: { damage: 0.3 },
    bell: { luck: 0.9 },
    springs: { damageBase: 8, damage: 10 },
  },

  /** What each stack adds, unless it says otherwise. */
  loot: {
    fang: { damage: 0.15 },
    sock: { speed: 0.09 },
    tuft: { pickup: 1 },
    glass: { crit: 0.04 },
    coil: { rate: 0.18 },
    moss: { regen: 1 },
    ripple: { area: 0.16 },
    wax: { dodge: 0.12 },
    drum: { damage: 28 },
    hive: { seekers: 2, damage: 12 },
    frost: { seconds: 0.5, range: 7 },
    halo: { balls: 4, damage: 16 },
    comet: { damage: 38 },
    quill: { count: 8, damage: 17 },
  },

  enemies: {
    rat: { hp: 20, speed: 3.7, damage: 5, xp: 1, push: 1 },
    bunny: { hp: 24, speed: 4, damage: 8, xp: 2, push: 1, share: 0.2 },
    toadstool: { hp: 40, speed: 2.6, damage: 8, xp: 4, push: 0.6, share: 0.08 },
    bear: { hp: 240, speed: 3, damage: 15, xp: 14, push: 0.15, share: 0.035 },
    vacuum: { hp: 26000, speed: 3.6, damage: 13, xp: 150, push: 0 },
  },

  rarity: {
    random: { Common: 60, Rare: 26, Epic: 11, Legendary: 3 },
    gong: { Common: 30, Rare: 36, Epic: 25, Legendary: 9 },
    luckWeight: 0.55,
    legendaryChest: 0.025,
    /** Chance that an enemy leaves a bigger pickup, before luck. */
    luckyDrop: 0.04,
  },

  economy: {
    perDefeat: 1,
    firstChest: 70,
    priceStep: 35,
    priceAcceleration: 24,
    legendaryPremium: 25,
  },

  progression: {
    /** Seconds until the first boss arrives. Nothing else in the Run depends on it. */
    bossTime: 20 * 60,
    /** In Endless Mode it keeps coming back, stronger every time. */
    bossReturns: 5 * 60,
    bossGrowth: 1.8,
    spawnBase: 0.4,
    spawnGrowth: 0.75,
    maxEnemies: 420,
    /** Pressure breathes: most of each cycle is calm enough to enjoy a strong Build. */
    cycleSeconds: 60,
    calmSeconds: 36,
    calmPressure: 0.7,
    peakPressure: 1.45,
    bossPressure: 0.45,
    /** Enemies harden with time, never with the players' power, so a strong Build stays strong. */
    toughness: 0.3,
    toughnessCurve: 0.04,
    /** They also hit harder and move faster as the Run goes on. */
    menace: 0.08,
    haste: 0.02,
    hasteMax: 0.35,
    experienceBase: 4,
    experienceStep: 4,
    experienceCurve: 0.9,
  },
});

/** Every number that a Run plays by. */
export type Balance = typeof OFFICIAL;
