import type { CharacterId, EnemyId, Stats, WeaponId } from './types.ts';

export interface CharacterDef {
  name: string;
  tagline: string;
  startingItem: WeaponId;
  stats: Stats;
}

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  taiga: {
    name: 'Taiga',
    tagline: 'Balanced. Judges everyone equally.',
    startingItem: 'claws',
    stats: { maxHp: 100, speed: 7, damage: 1, cooldown: 1, area: 1, critChance: 0.05, pickupRadius: 2.6 },
  },
};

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
