import { describe, expect, it } from 'vitest';
import { OFFICIAL } from '../../src/sim/balance.ts';
import { configure, InvalidSetup, PARAMETERS, read, type Overrides } from '../../lab/catalog.ts';
import { Run } from '../../src/sim/run.ts';
import { drive } from '../../lab/pilot.ts';

const taiga = (overrides: Overrides = {}) => new Run({ seed: 4, players: [{ character: 'taiga' }], balance: configure(overrides) });

const problems = (overrides: unknown): readonly string[] => {
  try {
    configure(overrides as Overrides);
  } catch (e) {
    if (e instanceof InvalidSetup) return e.problems;
    throw e;
  }
  return [];
};

describe('the balance of a Run', () => {
  it('is the official one unless something is replaced', () => {
    expect(configure({})).toBe(OFFICIAL);
    expect(new Run({ seed: 1, players: [{ character: 'taiga' }] }).balance).toBe(OFFICIAL);
  });

  it('replaces only what was asked for, and only for that Run', () => {
    const changed = taiga({ 'progression.bossTime': 90 });
    expect(changed.balance.progression.bossTime).toBe(90);
    expect(taiga().balance.progression.bossTime).toBe(1200);
    expect(OFFICIAL.progression.bossTime).toBe(1200);
  });

  it('cannot be edited in place', () => {
    for (const balance of [OFFICIAL, configure({ 'progression.bossTime': 90 })]) {
      expect(() => Object.assign(balance.progression, { bossTime: 1 })).toThrow(TypeError);
    }
  });

  it('keeps every official value within its own limits', () => {
    expect(problems(Object.fromEntries(PARAMETERS.map((p) => [p.path, read(OFFICIAL, p.path)])))).toEqual([]);
  });

  it('rejects a configuration as a whole and says everything that is wrong', () => {
    expect(problems({ 'progression.bossTime': 5, 'progression.moonPhase': 3 })).toEqual([
      'Boss arrival must be between 15 and 3600 s.',
      'Unknown parameter "progression.moonPhase".',
    ]);
    for (const value of [NaN, Infinity, '90', null, undefined]) {
      expect(problems({ 'progression.bossTime': value })).toEqual(['Boss arrival must be a number.']);
    }
    for (const path of ['__proto__.polluted', 'constructor', 'progression', '']) {
      expect(problems(Object.fromEntries([[path, 90]]))).toEqual([`Unknown parameter "${path}".`]);
    }
    expect(OFFICIAL.progression.bossTime).toBe(1200);
  });
});

describe('the catalog', () => {
  const leaves = (value: object, path: string[] = []): string[] =>
    Object.entries(value).flatMap(([key, v]) => (typeof v === 'number' ? [[...path, key].join('.')] : leaves(v, [...path, key])));

  it('explains every official number once, under a name of its own', () => {
    expect(PARAMETERS.map((p) => p.path).sort()).toEqual(leaves(OFFICIAL).sort());
    expect(new Set(PARAMETERS.map((p) => p.name)).size).toBe(PARAMETERS.length);
    for (const p of PARAMETERS) expect([p.description, p.unit].every(Boolean), p.path).toBe(true);
  });

  it('refuses numbers that make no sense together', () => {
    expect(problems({ 'progression.cycleSeconds': 30 })).toEqual(['Calm part cannot last longer than Pressure cycle.']);
    expect(problems({ 'progression.cycleSeconds': 30, 'progression.calmSeconds': 30 })).toEqual([]);
    expect(problems({ 'rarity.gong.Common': 0, 'rarity.gong.Rare': 0, 'rarity.gong.Epic': 0, 'rarity.gong.Legendary': 0 })).toEqual([
      'Gong Chest needs at least one Rarity with a weight above 0.',
    ]);
    expect(problems({ 'enemies.bunny.share': 0.5 })).toEqual(['The shares of the crowd cannot add up to more than 0.5, because guards and packs use double.']);
    expect(problems({ 'economy.firstChest': 7.5 })).toEqual(['First Chest must be a whole number.']);
  });

  it('plays without breaking at both ends of every range', () => {
    for (const end of ['min', 'max'] as const) {
      const wild: Record<string, number> = Object.fromEntries(PARAMETERS.map((p) => [p.path, p[end]]));
      // Whatever the ends contradict stays official.
      for (const path of Object.keys(wild)) if (/\.share$|^rarity\.(random|gong)|cycleSeconds|calmSeconds/.test(path)) delete wild[path];
      const run = taiga(wild);
      drive(run, 'strategic', 20);
      const numbers = run.players.flatMap((p) => [p.x, p.y, p.z, p.hp, ...Object.values(p.stats)]).concat(run.enemies.flatMap((e) => [e.x, e.z, e.hp]));
      expect(numbers.every(Number.isFinite), end).toBe(true);
    }
  });
});

describe('a changed number', () => {
  it('shows in the cat, its Build and its attacks', () => {
    const run = taiga({ 'characters.taiga.maxHp': 250, 'passives.post.damage': 1, 'loot.fang.damage': 0.5 });
    const [p] = run.players;
    expect(p.hp).toBe(250);
    run.give(p, 'post');
    expect(p.stats).toMatchObject({ maxHp: 250, damage: 2 });

    const hit = (overrides: Overrides) => {
      const duel = taiga(overrides);
      const rat = duel.spawnEnemy('bear', 2, 0);
      for (let i = 0; i < 60 && rat.hp === rat.maxHp; i++) duel.step([]);
      return rat.maxHp - rat.hp;
    };
    expect(hit({ 'weapons.claws.damage': 36, 'characters.taiga.critChance': 0 })).toBe(36);
    expect(hit({ 'characters.taiga.critChance': 0 })).toBe(12);
  });

  it('shows in enemies, what they pay and what a Chest costs', () => {
    const run = taiga({ 'enemies.rat.hp': 5, 'economy.perDefeat': 40, 'economy.firstChest': 30, 'progression.experienceBase': 50 });
    expect(run.experienceNeeded).toBe(50);
    const rat = run.spawnEnemy('rat', 0, 0);
    expect(rat.maxHp).toBe(5);
    run.hurtEnemy(rat, 99, run.players[0], 0, 0, 0);
    expect(run.currency).toBe(40);
    const chest = run.discoveries.list.find((d) => d.chest)!;
    Object.assign(run.players[0], { x: chest.x, z: chest.z });
    expect(run.discoveries.offer(run.players[0])).toMatchObject({ price: 30, reason: undefined });
    run.step([{ moveX: 0, moveZ: 0, jump: false, dodge: false, buy: true }]);
    expect(run).toMatchObject({ purchases: 1, currency: 10 });
  });

  it('decides the Rarity of what a Chest gives', () => {
    const only = { 'rarity.random.Common': 0, 'rarity.random.Rare': 0, 'rarity.random.Epic': 5, 'rarity.random.Legendary': 0, 'economy.firstChest': 0 };
    for (let seed = 1; seed <= 12; seed++) {
      const run = new Run({ seed, players: [{ character: 'cabesita' }], balance: configure(only) });
      const [p] = run.players;
      const chest = run.discoveries.list.find((d) => d.chest)!;
      Object.assign(p, { x: chest.x, z: chest.z });
      run.discoveries.buy(p);
      expect(['drum', 'hive', 'frost']).toContain(Object.keys(p.loot)[0]);
    }
  });
});

describe('boss arrival', () => {
  /** Everything observable up to a moment, apart from the boss itself and its warning. */
  function until(run: Run, seconds: number) {
    const moments: string[] = [];
    drive(run, 'strategic', seconds, () => {
      for (const e of run.events) if (e.type === 'wave') moments.push(`${e.what} at ${Math.round(run.time)}`);
    });
    return { moments, time: run.time, level: run.level, xp: run.xp, kills: run.kills, needed: run.experienceNeeded, boss: run.boss, enemies: run.enemies.map((e) => [e.type, e.x, e.z, e.hp]) };
  }

  it('leaves everything before it exactly as it was', () => {
    expect(until(taiga({ 'progression.bossTime': 150 }), 137)).toEqual(until(taiga(), 137));
  });

  it('brings the boss at that time, with the health it always has', () => {
    const early = taiga({ 'progression.bossTime': 60 });
    drive(early, 'strategic', 59);
    expect(early.boss).toBeUndefined();
    drive(early, 'strategic', 2);
    expect(early.boss?.maxHp).toBe(26_000);
    // An ordinary newcomer is as tough as the clock says, not as it would be next to a normal boss.
    expect(early.spawnEnemy('rat', 0, 0).maxHp).toBeCloseTo(20 * (1 + 0.3 * (early.time / 60) + 0.04 * (early.time / 60) ** 2));
  });
});
