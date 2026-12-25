import type { Player, Stats } from './types.ts';

export const CURRENCY_PER_DEFEAT = 1;
export const FIRST_CHEST_PRICE = 50;
export const PRICE_STEP = 35;

export interface LootItem {
  id: 'fang';
  name: string;
  rarity: 'Common';
  effect: string;
  cap?: number;
  apply(stats: Stats, stacks: number): void;
}

export type Loot = Partial<Record<LootItem['id'], number>>;
export const LOOT: readonly LootItem[] = [
  {
    id: 'fang', name: 'Milk Fang', rarity: 'Common', effect: '+15% damage per stack',
    apply(stats, stacks) {
      stats.damage *= 1 + 0.15 * stacks;
    },
  },
];

export function eligibleLoot(p: Player): LootItem[] {
  return LOOT.filter((item) => item.cap === undefined || (p.loot[item.id] ?? 0) < item.cap);
}
