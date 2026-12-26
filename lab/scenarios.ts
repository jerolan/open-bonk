import { chestPrice, eligibleLoot, rollLoot } from '../src/sim/loot.ts';
import type { Balance } from '../src/sim/balance.ts';
import { Rng } from '../src/sim/rng.ts';
import type { Run } from '../src/sim/run.ts';
import { deriveStats, grant, rollOffer } from '../src/sim/upgrades.ts';
import { prefer } from './pilot.ts';

/**
 * A moment of a Run worth starting from. All of it is set up, none of it was played:
 * defeats, damage and collected Experience still begin at zero.
 */
export interface Scenario {
  /** Raise it whenever the same seed would begin differently. */
  version: number;
  name: string;
  about: string;
  /** Seconds on the clock when it begins. */
  clock: (balance: Balance) => number;
  /** Level-ups already chosen, offered and taken by the ordinary rules. */
  level: number;
  /** Chests already opened: their loot, and what the next one costs. */
  chests: number;
  /** Enemies awake around the player, besides those the clock brings. */
  crowd: number;
  /** Starts next to a Random Chest, with exactly its price. */
  atChest?: true;
}

// Levels and Chests are what the pilot has at that time; tests/lab/scenarios.test.ts compares them.
export const SCENARIOS = {
  baseline: { version: 1, name: 'Baseline', about: 'An ordinary Run from its first second.', clock: () => 0, level: 1, chests: 0, crowd: 0 },
  boss: { version: 1, name: 'Boss', about: 'Three seconds before the boss arrives.', clock: ({ progression }) => progression.bossTime - 3, level: 48, chests: 10, crowd: 30 },
  crowd: { version: 1, name: 'Crowd', about: 'The largest stampede comes at once, on top of an ordinary crowd.', clock: () => 13.5 * 60, level: 34, chests: 7, crowd: 60 },
  chest: { version: 1, name: 'Chest', about: 'A Random Chest straight ahead, and exactly enough Currency for it.', clock: () => 3 * 60, level: 9, chests: 2, crowd: 0, atChest: true },
} satisfies Record<string, Scenario>;

export type ScenarioId = keyof typeof SCENARIOS;
export const scenarioOf = (id: ScenarioId): Scenario => SCENARIOS[id];

/** Brings a Run that has just been created to the state of its scenario. */
export function prepare(run: Run, { level, chests, crowd, atChest }: Scenario): void {
  const { balance } = run;
  const rng = Rng.stream(run.seed, 'scenario');
  const [p] = run.players;
  for (let next = 2; next <= level; next++) {
    const { options } = rollOffer(p, rng);
    grant(p, options[prefer(options)].id, balance);
  }
  run.level = level;
  for (let opened = 0; opened < chests; opened++) {
    const odds = balance.rarity.random;
    const { id } = rollLoot(eligibleLoot(p, odds), odds, p.stats.luck, rng, balance.rarity);
    p.loot[id] = (p.loot[id] ?? 0) + 1;
    p.stats = deriveStats(p, balance);
  }
  run.purchases = chests;
  p.hp = p.stats.maxHp;
  if (atChest) {
    run.currency = chestPrice(chests, false, balance.economy);
    faceChest(run);
  }
  for (let i = 0; i < crowd; i++) {
    const angle = rng.range(0, Math.PI * 2);
    const distance = rng.range(17, 27);
    run.spawnEnemy(run.waves.recruit(rng.next()), p.x + Math.sin(angle) * distance, p.z + Math.cos(angle) * distance);
  }
}

/** The camera begins looking toward -z, so walking forward reaches the Chest. */
function faceChest({ world, discoveries, players: [p] }: Run): void {
  // The first Chest of every seed is a Random Chest without guards.
  const chest = discoveries.list.find((d) => d.kind === 'chest')!;
  const clear = (distance: number) =>
    world.obstacles.every((o) => {
      const along = Math.min(distance, Math.max(0, o.z - chest.z));
      return Math.hypot(o.x - chest.x, o.z - chest.z - along) > o.radius + 0.6;
    });
  const distance = [7, 6, 5, 4, 3].find(clear) ?? 2.5;
  p.x = p.prevX = chest.x;
  p.z = p.prevZ = chest.z + distance;
  p.y = p.prevY = world.height(p.x, p.z);
}
