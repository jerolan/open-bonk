import type { CharacterId, EnemyId, InstantId, PassiveId, Stats, UpgradeId, WeaponId } from './types.ts';

export interface CharacterDef {
  name: string;
  tagline: string;
  startingItem: WeaponId;
  stats: Stats;
}

const BASE: Stats = {
  maxHp: 100,
  speed: 7,
  damage: 1,
  cooldown: 1,
  area: 1,
  critChance: 0.05,
  pickupRadius: 2.6,
  dodgeCooldown: 1.3,
};

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  taiga: {
    name: 'Taiga',
    tagline: 'Balanced. Judges everyone equally.',
    startingItem: 'claws',
    stats: BASE,
  },
};

export interface UpgradeDef {
  name: string;
  /** What each level does, in the order a player gets them. */
  levels: string[];
}

export const WEAPONS: Record<WeaponId, UpgradeDef & { cooldown: number }> = {
  claws: {
    name: 'Claws',
    cooldown: 0.85,
    levels: [
      'Swipes at whatever is closest.',
      'Also swipes behind you.',
      'Swipes reach much further.',
      'Every attack swipes twice.',
      'Every third swipe is a full spin that sends enemies flying.',
    ],
  },
};

export const PASSIVES: Record<PassiveId, UpgradeDef> = {
  catnip: {
    name: 'Catnip',
    levels: ['Attack much more often.', 'Attack even more often.', 'Attack like it is 3 a.m.'],
  },
  paws: {
    name: 'Big Paws',
    levels: ['Every attack covers a larger area.', 'Even larger area.', 'Unreasonably large area.'],
  },
  zoomies: {
    name: 'Zoomies',
    levels: ['Run faster. Dodging bonks everything you pass through.', 'Faster, and the dodge bonks harder.', 'Barely in control. Dodge almost constantly.'],
  },
  whiskers: {
    name: 'Long Whiskers',
    levels: ['Experience flies to you from further away.', 'From much further away.', 'From practically everywhere.'],
  },
  hiss: {
    name: 'Hiss',
    levels: ['Getting hurt blasts nearby enemies away.', 'A bigger, louder hiss.', 'A hiss heard across the forest.'],
  },
};

/** One-time treats, offered only when a Build has nothing left to improve. */
export const INSTANTS: Record<InstantId, UpgradeDef> = {
  snack: { name: 'Stolen Snack', levels: ['Recover half your health now.'] },
  boo: { name: 'Rude Noise', levels: ['Blast every enemy around you away now.'] },
  shiny: { name: 'Shiny Thing', levels: ['Pull in all Experience on the ground now.'] },
};

export const UPGRADES: Record<UpgradeId, UpgradeDef> = { ...WEAPONS, ...PASSIVES, ...INSTANTS };

export interface EnemyDef {
  name: string;
  hp: number;
  speed: number;
  damage: number;
  radius: number;
  xp: number;
  /** Main body color, reused by the pieces it bursts into. */
  color: number;
}

export const ENEMIES: Record<EnemyId, EnemyDef> = {
  rat: { name: 'Gym Rat', hp: 20, speed: 3.7, damage: 5, radius: 0.6, xp: 1, color: 0xa898a4 },
};
