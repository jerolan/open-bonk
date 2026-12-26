import { OFFICIAL, type Balance } from './balance.ts';
import type { Rng } from './rng.ts';
import type { Player, Stats } from './types.ts';

export const chestPrice = (bought: number, legendary: boolean, economy: Balance['economy'] = OFFICIAL.economy): number =>
  economy.firstChest + economy.priceStep * bought + economy.priceAcceleration * bought ** 2 + (legendary ? economy.legendaryPremium : 0);

export const TIERS = ['Common', 'Rare', 'Epic', 'Legendary'] as const;
type Rarity = typeof TIERS[number];
type Odds = Readonly<Record<Rarity, number>>;
export const LEGENDARY_ODDS: Odds = { Common: 0, Rare: 0, Epic: 0, Legendary: 1 };

type Values = Balance['loot'];

export interface LootItem {
  id: 'fang' | 'sock' | 'coil' | 'moss' | 'drum' | 'hive' | 'halo' | 'comet' | 'tuft' | 'glass' | 'ripple' | 'wax' | 'frost' | 'quill';
  name: string;
  rarity: Rarity;
  /** What it says it does, in the numbers of that Run. */
  effect(loot: Values): string;
  cap?: number;
  apply?(stats: Stats, stacks: number, loot: Values): void;
}

const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;

export type Loot = Partial<Record<LootItem['id'], number>>;
export const LOOT: readonly LootItem[] = [
  {
    id: 'fang', name: 'Milk Fang', rarity: 'Common', effect: (l) => `+${percent(l.fang.damage)} damage per stack`,
    apply(s, n, l) { s.damage *= 1 + l.fang.damage * n; },
  },
  {
    id: 'sock', name: 'Wool Sock', rarity: 'Common', effect: (l) => `+${percent(l.sock.speed)} speed per stack`, cap: 3,
    apply(s, n, l) { s.speed *= 1 + l.sock.speed * n; },
  },
  {
    id: 'tuft', name: 'Lint Tuft', rarity: 'Common', effect: (l) => `+${l.tuft.pickup} m pickup range per stack`, cap: 3,
    apply(s, n, l) { s.pickupRadius += l.tuft.pickup * n; },
  },
  {
    id: 'glass', name: 'Glass Claw', rarity: 'Common', effect: (l) => `+${percent(l.glass.crit)} base crit per stack`, cap: 3,
    apply(s, n, l) { s.critChance += l.glass.crit * n; },
  },
  {
    id: 'coil', name: 'Purr Coil', rarity: 'Rare', effect: (l) => `+${percent(l.coil.rate)} attack rate per stack`,
    apply(s, n, l) { s.cooldown /= 1 + l.coil.rate * n; },
  },
  {
    id: 'moss', name: 'Moon Moss', rarity: 'Rare', effect: (l) => `+${l.moss.regen} HP/sec per stack`, cap: 4,
    apply(s, n, l) { s.regen += l.moss.regen * n; },
  },
  {
    id: 'ripple', name: 'Ripple Fur', rarity: 'Rare', effect: (l) => `+${percent(l.ripple.area)} attack size per stack`, cap: 3,
    apply(s, n, l) { s.area *= 1 + l.ripple.area * n; },
  },
  {
    id: 'wax', name: 'Skid Wax', rarity: 'Rare', effect: (l) => `−${percent(l.wax.dodge)} dodge delay per stack`, cap: 3,
    apply(s, n, l) { s.dodgeCooldown *= 1 - l.wax.dodge * n; },
  },
  { id: 'drum', name: 'Paw Drum', rarity: 'Epic', effect: (l) => `Dodge blast: +${l.drum.damage} damage/stack` },
  { id: 'hive', name: 'Buzz Box', rarity: 'Epic', effect: (l) => `Each Weapon: +${l.hive.seekers} seekers/stack every 3rd use`, cap: 3 },
  { id: 'frost', name: 'Frost Bib', rarity: 'Epic', effect: (l) => `Survive hit: slow nearby non-bosses ${l.frost.seconds}s/stack`, cap: 3 },
  { id: 'halo', name: 'Yarn Halo', rarity: 'Legendary', effect: (l) => `Dodge: ${l.halo.balls} orbiters, +1 per extra stack`, cap: 3 },
  { id: 'comet', name: 'Star Tail', rarity: 'Legendary', effect: (l) => `Each Weapon: blast +${l.comet.damage} dmg/stack every 2nd use` },
  { id: 'quill', name: 'Sky Quill', rarity: 'Legendary', effect: (l) => `Each jump: +${l.quill.count} piercing quills/stack`, cap: 3 },
];

export function eligibleLoot(p: Player, odds: Odds): LootItem[] {
  return LOOT.filter((item) => odds[item.rarity] > 0 && (item.cap === undefined || (p.loot[item.id] ?? 0) < item.cap));
}

/** Two draws per validated pool, even with a single tier or item. */
export function rollLoot(pool: LootItem[], odds: Odds, luck: number, rng: Rng, { luckWeight }: Balance['rarity']): LootItem {
  const tiers = TIERS.filter((tier) => pool.some((item) => item.rarity === tier));
  const bonus = 1 + luckWeight * (luck - 1);
  const weight = (tier: Rarity) => odds[tier] * (tier === 'Common' ? 1 : bonus);
  let cursor = rng.next() * tiers.reduce((sum, tier) => sum + weight(tier), 0);
  const rarity = tiers.find((tier) => (cursor -= weight(tier)) < 0) ?? tiers[tiers.length - 1];
  return rng.pick(pool.filter((item) => item.rarity === rarity));
}
