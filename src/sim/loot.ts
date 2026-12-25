import type { Rng } from './rng.ts';
import type { Player, Stats } from './types.ts';

export const CURRENCY_PER_DEFEAT = 1;
export const FIRST_CHEST_PRICE = 70;
export const LEGENDARY_CHEST_CHANCE = 0.025;
export const LEGENDARY_PREMIUM = 25;
export const PRICE_STEP = 35;
export const PRICE_ACCELERATION = 24;

export function chestPrice(bought: number, legendary: boolean): number {
  return FIRST_CHEST_PRICE + PRICE_STEP * bought + PRICE_ACCELERATION * bought ** 2 + (legendary ? LEGENDARY_PREMIUM : 0);
}

export const TIERS = ['Common', 'Rare', 'Epic', 'Legendary'] as const;
type Rarity = typeof TIERS[number];
type Odds = Record<Rarity, number>;
export const RANDOM_ODDS = { Common: 60, Rare: 26, Epic: 11, Legendary: 3 };
export const GONG_ODDS = { Common: 30, Rare: 36, Epic: 25, Legendary: 9 };
export const LEGENDARY_ODDS = { Common: 0, Rare: 0, Epic: 0, Legendary: 1 };
export const LUCK_WEIGHT = 0.55;

export const FROST_SECONDS = 0.5;
export const FROST_RANGE = 7;
export const QUILL_COUNT = 8;
export const QUILL_DAMAGE = 17;
export const DRUM_DAMAGE = 28;
export const HALO_BALLS = 4;
export const HIVE_SEEKERS = 2;
export const COMET_DAMAGE = 38;

export interface LootItem {
  id: 'fang' | 'sock' | 'coil' | 'moss' | 'drum' | 'hive' | 'halo' | 'comet' | 'tuft' | 'glass' | 'ripple' | 'wax' | 'frost' | 'quill';
  name: string;
  rarity: Rarity;
  effect: string;
  cap?: number;
  apply?(stats: Stats, stacks: number): void;
}

export type Loot = Partial<Record<LootItem['id'], number>>;
export const LOOT: readonly LootItem[] = [
  {
    id: 'fang', name: 'Milk Fang', rarity: 'Common', effect: '+15% damage per stack',
    apply(s, n) { s.damage *= 1 + 0.15 * n; },
  },
  {
    id: 'sock', name: 'Wool Sock', rarity: 'Common', effect: '+9% speed per stack', cap: 3,
    apply(s, n) { s.speed *= 1 + 0.09 * n; },
  },
  {
    id: 'tuft', name: 'Lint Tuft', rarity: 'Common', effect: '+1 m pickup range per stack', cap: 3,
    apply(s, n) { s.pickupRadius += n; },
  },
  {
    id: 'glass', name: 'Glass Claw', rarity: 'Common', effect: '+4% base crit per stack', cap: 3,
    apply(s, n) { s.critChance += 0.04 * n; },
  },
  {
    id: 'coil', name: 'Purr Coil', rarity: 'Rare', effect: '+18% attack rate per stack',
    apply(s, n) { s.cooldown /= 1 + 0.18 * n; },
  },
  {
    id: 'moss', name: 'Moon Moss', rarity: 'Rare', effect: '+1 HP/sec per stack', cap: 4,
    apply(s, n) { s.regen += n; },
  },
  {
    id: 'ripple', name: 'Ripple Fur', rarity: 'Rare', effect: '+16% attack size per stack', cap: 3,
    apply(s, n) { s.area *= 1 + 0.16 * n; },
  },
  {
    id: 'wax', name: 'Skid Wax', rarity: 'Rare', effect: '−12% dodge delay per stack', cap: 3,
    apply(s, n) { s.dodgeCooldown *= 1 - 0.12 * n; },
  },
  { id: 'drum', name: 'Paw Drum', rarity: 'Epic', effect: 'Dodge blast: +28 damage/stack' },
  { id: 'hive', name: 'Buzz Box', rarity: 'Epic', effect: 'Each Weapon: +2 seekers/stack every 3rd use', cap: 3 },
  { id: 'frost', name: 'Frost Bib', rarity: 'Epic', effect: 'Survive hit: slow nearby non-bosses 0.5s/stack', cap: 3 },
  { id: 'halo', name: 'Yarn Halo', rarity: 'Legendary', effect: 'Dodge: 4 orbiters, +1 per extra stack', cap: 3 },
  { id: 'comet', name: 'Star Tail', rarity: 'Legendary', effect: 'Each Weapon: blast +38 dmg/stack every 2nd use' },
  { id: 'quill', name: 'Sky Quill', rarity: 'Legendary', effect: 'Each jump: +8 piercing quills/stack', cap: 3 },
];

export function eligibleLoot(p: Player, odds: Odds): LootItem[] {
  return LOOT.filter((item) => odds[item.rarity] > 0 && (item.cap === undefined || (p.loot[item.id] ?? 0) < item.cap));
}

/** Two draws per validated pool, even with a single tier or item. */
export function rollLoot(pool: LootItem[], odds: Odds, luck: number, rng: Rng): LootItem {
  const tiers = TIERS.filter((tier) => pool.some((item) => item.rarity === tier));
  const bonus = 1 + LUCK_WEIGHT * (luck - 1);
  const weight = (tier: Rarity) => odds[tier] * (tier === 'Common' ? 1 : bonus);
  let cursor = rng.next() * tiers.reduce((sum, tier) => sum + weight(tier), 0);
  const rarity = tiers.find((tier) => (cursor -= weight(tier)) < 0) ?? tiers[tiers.length - 1];
  return rng.pick(pool.filter((item) => item.rarity === rarity));
}
