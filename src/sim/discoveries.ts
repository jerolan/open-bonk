import type { Run } from './run.ts';
import { Rng } from './rng.ts';
import { STEP, type Enemy, type Player } from './types.ts';
import {
  chestPrice, eligibleLoot, LEGENDARY_ODDS, rollLoot,
} from './loot.ts';
import { deriveStats } from './upgrades.ts';
import type { Spot } from './world.ts';

export type DiscoveryKind = 'chest' | 'gong' | 'cushion';

/** Something worth walking to. Each one pays out once. */
export interface Discovery {
  id: number;
  kind: DiscoveryKind;
  x: number;
  y: number;
  z: number;
  angle: number;
  chest?: { name: 'Random Chest'; fromGong: boolean } | { name: 'Legendary Chest'; fromGong: false };
  /** 0..1 while somebody naps on a cushion. */
  progress: number;
  /** Pack members still standing after a gong was rung; -1 before that. */
  pack: number;
  done: boolean;
  /** Seconds since it was finished. */
  doneFor: number;
}

/** How close a player must get to open a chest or ring a gong. */
const TOUCH_RANGE = 2;
export const GONG_REWARD_NAME = 'Random Chest (better odds)';
export const CUSHION_RADIUS = 4;
const NAP_SECONDS = 7;
const OPENING: DiscoveryKind[] = [
  ...(['chest', 'chest', 'gong', 'chest', 'cushion', 'chest', 'chest', 'gong', 'chest', 'cushion'] as const),
  ...(['chest', 'gong', 'chest', 'cushion', 'chest'] as const),
];
/** Kinds that keep arriving later in the Run. */
const LATER: DiscoveryKind[] = ['chest', 'chest', 'gong', 'cushion'];
const ARRIVAL_SECONDS = 40;
const MAX_OPEN = 15;
/** Finished discoveries stay visible for a while, so players know where they have been. */
const LINGER_SECONDS = 25;

/** Seeded chests, events and guards on top of the authored map. */
export class Discoveries {
  readonly list: Discovery[] = [];
  private readonly rng: Rng;
  private readonly chestTypes: Rng;
  private readonly rewardRngs: Rng[];
  private nextId = 1;
  private nextArrival: number;

  constructor(
    private readonly run: Run,
    seed: number,
  ) {
    this.nextArrival = run.time + ARRIVAL_SECONDS;
    this.rng = Rng.stream(seed, 'discoveries');
    this.chestTypes = Rng.stream(seed, 'chest-types');
    this.rewardRngs = run.players.map((_, i) => Rng.stream(seed, `rewards${i}`));
    OPENING.forEach((kind, i) => {
      // The first chest is always close enough to teach what the glow means.
      const found = this.place(kind, i === 0);
      if (found && i > 0 && kind === 'chest' && this.rng.chance(0.7)) this.postGuards(found);
    });
  }

  update(): void {
    this.arrive();
    let kept = 0;
    for (const d of this.list) {
      if (d.done) d.doneFor += STEP;
      else if (d.kind === 'cushion') this.nap(d);
      else if (d.kind === 'gong' && d.pack < 0) {
        const p = this.visitor(d, TOUCH_RANGE);
        if (p) this.ring(d, p);
      }
      if (d.doneFor < LINGER_SECONDS) this.list[kept++] = d;
    }
    this.list.length = kept;
  }

  /** The last member of a pack leaves a paid chest where the gong stood. */
  enemyKilled(e: Enemy): void {
    const gong = e.pack ? this.list.find((d) => d.id === e.pack) : undefined;
    if (!gong || --gong.pack > 0) return;
    gong.kind = 'chest';
    gong.chest = { name: 'Random Chest', fromGong: true };
    gong.pack = -1;
    this.run.events.push({ type: 'discovery', what: 'pack-beaten', player: -1, x: gong.x, y: gong.y, z: gong.z });
  }

  private arrive(): void {
    if (this.run.time < this.nextArrival) return;
    this.nextArrival += ARRIVAL_SECONDS;
    if (this.list.filter((d) => !d.done).length >= MAX_OPEN) return;
    const found = this.place(this.rng.pick(LATER));
    if (found?.kind === 'chest') this.postGuards(found);
  }

  private place(kind: DiscoveryKind, teaching = false): Discovery | undefined {
    const free = (s: Spot) =>
      (!teaching || Math.hypot(s.x, s.z) <= 32) &&
      this.list.every((d) => Math.hypot(d.x - s.x, d.z - s.z) > 9) &&
      this.run.players.every((p) => Math.hypot(p.x - s.x, p.z - s.z) > 14);
    const spots = this.run.world.spots.filter(free);
    if (!spots.length) return undefined;
    const { x, z } = this.rng.pick(spots);
    const discovery: Discovery = {
      id: this.nextId++,
      kind,
      x,
      y: this.run.world.height(x, z),
      z,
      angle: this.rng.range(0, Math.PI * 2),
      chest: kind === 'chest' ? {
        name: !teaching && this.chestTypes.chance(this.run.balance.rarity.legendaryChest) ? 'Legendary Chest' : 'Random Chest',
        fromGong: false,
      } : undefined,
      progress: 0,
      pack: -1,
      done: false,
      doneFor: 0,
    };
    this.list.push(discovery);
    return discovery;
  }

  private postGuards(d: Discovery): void {
    const count = 3 + this.rng.int(4);
    for (let i = 0; i < count; i++) {
      const a = ((i + this.rng.next() * 0.6) / count) * Math.PI * 2;
      const r = this.rng.range(2.4, 4.5);
      this.run.spawnEnemy(this.run.waves.recruit(this.rng.next()), d.x + Math.sin(a) * r, d.z + Math.cos(a) * r).asleep = true;
    }
  }

  /** The closest player able to act within reach. */
  private visitor(d: Discovery, range: number): Player | undefined {
    let best: Player | undefined;
    let bestD = range;
    for (const p of this.run.players) {
      const distance = Math.hypot(p.x - d.x, p.z - d.z);
      if (p.downed || distance > bestD) continue;
      bestD = distance;
      best = p;
    }
    return best;
  }

  offer(p: Player) {
    if (this.run.players[p.id] !== p || p.downed || this.run.phase !== 'active') return;
    const d = this.list.find((d) => d.chest && !d.done && Math.hypot(p.x - d.x, p.z - d.z) <= TOUCH_RANGE);
    if (!d?.chest) return;
    const { name, fromGong } = d.chest;
    const legendary = name === 'Legendary Chest';
    const { economy, rarity } = this.run.balance;
    const price = chestPrice(this.run.purchases, legendary, economy);
    const odds = legendary ? LEGENDARY_ODDS : fromGong ? rarity.gong : rarity.random;
    const pools = this.run.players.map((cat) => eligibleLoot(cat, odds));
    const reason = this.run.currency < price ? `Need ${price - this.run.currency} more` :
      pools.some((pool) => !pool.length) ? (legendary ? 'No eligible Legendary loot' : 'No eligible loot') : undefined;
    return { chest: d, name: fromGong ? GONG_REWARD_NAME : name, odds, price, pools, reason };
  }

  buy(p: Player): void {
    const offer = this.offer(p);
    if (!offer || offer.reason) return;
    const { chest, price, pools, odds } = offer;
    const rewards = pools.map((pool, i) => rollLoot(pool, odds, this.run.players[i].stats.luck, this.rewardRngs[i], this.run.balance.rarity));
    this.run.currency -= price;
    this.run.purchases++;
    chest.done = true;
    this.run.events.push({ type: 'discovery', what: 'chest', player: p.id, x: chest.x, y: chest.y, z: chest.z });
    for (const cat of this.run.players) {
      const item = rewards[cat.id];
      const stacks = cat.loot[item.id] = (cat.loot[item.id] ?? 0) + 1;
      cat.stats = deriveStats(cat, this.run.balance);
      this.run.events.push({ type: 'reward', player: cat.id, item, stacks });
    }
  }

  private ring(d: Discovery, p: Player): void {
    d.pack = 8 + Math.min(16, Math.floor(this.run.time / 45)) + (this.run.players.length > 1 ? 4 : 0);
    const turn = this.rng.range(0, Math.PI * 2);
    for (let i = 0; i < d.pack; i++) {
      const a = turn + (i / d.pack) * Math.PI * 2;
      let x = d.x + Math.sin(a) * 12;
      let z = d.z + Math.cos(a) * 12;
      const pull = Math.min(1, (this.run.world.radius - 2) / Math.hypot(x, z));
      x *= pull;
      z *= pull;
      this.run.spawnEnemy(this.run.waves.recruit(this.rng.next()), x, z).pack = d.id;
    }
    this.run.events.push({ type: 'discovery', what: 'gong', player: p.id, x: d.x, y: d.y, z: d.z });
  }

  private nap(d: Discovery): void {
    const p = this.visitor(d, CUSHION_RADIUS);
    if (!p) return;
    d.progress = Math.min(1, d.progress + STEP / NAP_SECONDS);
    if (d.progress < 1) return;
    d.done = true;
    for (const each of this.run.players) if (!each.downed) each.hp = each.stats.maxHp;
    const value = Math.ceil(this.run.experienceNeeded / 12);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      this.run.dropExperience(d.x + Math.sin(a) * 1.6, d.z + Math.cos(a) * 1.6, value);
    }
    this.run.events.push({ type: 'discovery', what: 'nap', player: p.id, x: d.x, y: d.y, z: d.z });
  }
}
