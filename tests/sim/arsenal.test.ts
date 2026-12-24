import { expect, test } from 'vitest';
import { EVOLUTIONS, PASSIVE_SLOTS, PASSIVES, WEAPON_SLOTS, WEAPONS } from '../../src/sim/content.ts';
import type { Run } from '../../src/sim/run.ts';
import type { EvolutionId, Player, UpgradeId, WeaponId } from '../../src/sim/types.ts';
import { act, build, idsFor, newRun, reachLevelUp } from './helpers.ts';

const times = (id: UpgradeId, n: number): UpgradeId[] => Array(n).fill(id);

/** Leaves only one Weapon ready, so its effects can be told apart. */
function only(p: Player, id: WeaponId): void {
  for (const w of p.weapons) Object.assign(w, { cooldown: w.id === id ? 0 : 999, echoes: 0 });
}

/** Sturdy rats that never bite, at the given offsets from a player. */
const dummies = (run: Run, p: Player, ...at: [number, number][]) =>
  at.map(([x, z]) => Object.assign(run.spawnEnemy('rat', p.x + x, p.z + z), { hp: 1e6, attack: 999 }));

const circle = (n: number, distance: number) =>
  Array.from({ length: n }, (_, i): [number, number] => [Math.sin((i / n) * Math.PI * 2) * distance, Math.cos((i / n) * Math.PI * 2) * distance]);

test('six Weapons and ten Passives can be offered, and nothing illegal ever is', () => {
  const offered = new Set<UpgradeId>();
  for (let seed = 1; seed <= 12; seed++) {
    const run = newRun(seed);
    const [p] = run.players;
    for (let n = 0; n < 45; n++) {
      reachLevelUp(run);
      const { options } = run.offers[0];
      expect(new Set(options.map((o) => o.id)).size).toBe(3);
      for (const o of options) {
        offered.add(o.id);
        const weapon = p.weapons.find((w) => w.id === o.id);
        if (o.id in WEAPONS) {
          expect(o.level).toBe((weapon?.level ?? 0) + 1);
          expect(o.level).toBeLessThanOrEqual(WEAPONS[o.id as WeaponId].levels.length);
          if (!weapon) expect(p.weapons.length).toBeLessThan(WEAPON_SLOTS);
        } else if (o.id in PASSIVES) {
          expect(o.level).toBeLessThanOrEqual(3);
          if (o.level === 1) expect(Object.keys(p.passives).length).toBeLessThan(PASSIVE_SLOTS);
        }
      }
      run.choose(0, (seed + n) % 3);
      run.enemies.length = 0;
    }
    expect(p.weapons.length).toBe(WEAPON_SLOTS);
    expect(new Set(p.weapons.map((w) => w.id)).size).toBe(WEAPON_SLOTS);
    expect(Object.keys(p.passives).length).toBe(PASSIVE_SLOTS);
  }
  expect(Object.keys(WEAPONS)).toHaveLength(6);
  expect(Object.keys(PASSIVES)).toHaveLength(10);
  for (const id of [...Object.keys(WEAPONS), ...Object.keys(PASSIVES)]) expect(offered, id).toContain(id);
});

test('Yarn Balls keep hitting everything on the circle around the player', () => {
  const run = newRun(2);
  build(run, ['yarn']);
  const [p] = run.players;
  only(p, 'yarn');
  const crowd = dummies(run, p, ...circle(6, 2.9));
  for (let i = 0; i < 120; i++) run.step([]);
  for (const e of crowd) expect(e.hp).toBeLessThan(1e6);
});

test('a hairball puddle keeps hurting enemies and slows only those inside', () => {
  const run = newRun(2);
  build(run, ['hairball']);
  const [p] = run.players;
  only(p, 'hairball');
  const [stuck] = dummies(run, p, [0, -7]);
  for (let i = 0; i < 70; i++) run.step([]);
  p.weapons.forEach((w) => (w.cooldown = 999));
  const [free] = dummies(run, p, [8, 0]);
  const moved = (e: typeof stuck, steps: number) => {
    const from = [e.x, e.z];
    for (let i = 0; i < steps; i++) run.step([]);
    return Math.hypot(e.x - from[0], e.z - from[1]);
  };
  const before = stuck.hp;
  expect(moved(stuck, 30)).toBeLessThan(moved(free, 30) * 0.7);
  expect(stuck.hp).toBeLessThan(before);
});

const passivesOf = (run: Run, ...ids: UpgradeId[]) => {
  build(run, ids);
  return run.players[0];
};

test('Tuna Can adds health that comes back', () => {
  const run = newRun(3);
  const p = passivesOf(run, 'tuna');
  expect(p.stats.maxHp).toBe(135);
  p.hp = 50;
  for (let i = 0; i < 600; i++) {
    run.enemies.length = 0;
    run.step([]);
  }
  expect(p.hp).toBeCloseTo(57, 0);
});

test('Scratching Post and Golden Bell make the same attacks hit harder and luckier', () => {
  const swipes = (...ids: UpgradeId[]) => {
    const run = newRun(4);
    const [p] = run.players;
    if (ids.length) build(run, ids);
    p.weapons = p.weapons.slice(0, 1);
    p.weapons[0].level = 1;
    const hits: { amount: number; crit: boolean }[] = [];
    for (let i = 0; i < 60 * 60; i++) {
      run.enemies.length = 0;
      run.gems.length = 0;
      dummies(run, p, ...circle(5, 2));
      run.events.length = 0;
      run.step([]);
      hits.push(...run.events.flatMap((e) => (e.type === 'hit' ? [e] : [])));
    }
    return { normal: hits.find((h) => !h.crit)!.amount, crits: hits.filter((h) => h.crit).length / hits.length };
  };
  const plain = swipes();
  expect(swipes('post', 'post').normal).toBeCloseTo(plain.normal * 1.6);
  expect(swipes('bell', 'bell', 'bell').crits).toBeGreaterThan(plain.crits * 2);
});

test('Springy Paws jump again in mid-air and shake the ground on landing', () => {
  const leap = (run: Run) => {
    const [p] = run.players;
    p.weapons.forEach((w) => (w.cooldown = 999));
    run.enemies.length = 0;
    run.step([]);
    const [e] = dummies(run, p, [2.5, 0]);
    e.asleep = false;
    let top = 0;
    for (let i = 0; i < 110; i++) {
      run.step([act({ jump: i === 0 || i === 20 })]);
      top = Math.max(top, p.y);
    }
    return { top, hurt: e.hp < 1e6 };
  };
  const plain = leap(newRun(5));
  const run = newRun(5);
  build(run, ['springs', 'springs']);
  const springy = leap(run);
  expect(plain.hurt).toBe(false);
  expect(springy.hurt).toBe(true);
  expect(springy.top).toBeGreaterThan(plain.top + 1);
});

test('Copycat repeats every other attack at its last level', () => {
  const attacks = (...ids: UpgradeId[]) => {
    const run = newRun(6);
    const [p] = run.players;
    if (ids.length) build(run, ids);
    p.weapons = p.weapons.slice(0, 1);
    Object.assign(p.weapons[0], { level: 1, cooldown: 0, uses: 0 });
    dummies(run, p, [1.2, 0]);
    let count = 0;
    for (let i = 0; i < 60 * 20; i++) {
      run.events.length = 0;
      run.step([]);
      count += run.events.filter((e) => e.type === 'slash').length;
      run.enemies.length = Math.min(1, run.enemies.length);
      run.enemies[0].attack = 999;
      p.hp = 100;
    }
    return count;
  };
  expect(attacks('copycat', 'copycat', 'copycat')).toBeGreaterThan(attacks() * 1.2);
});

test.each(Object.keys(EVOLUTIONS) as EvolutionId[])('%s needs a finished Weapon and its Passive, and is granted once', (id) => {
  const { weapon, passive } = EVOLUTIONS[id];
  const owner = { claws: 'taiga', amulet: 'cabesita', slam: 'wallenna' }[weapon as string] as 'taiga';
  const offeredNow = (run: Run) => {
    reachLevelUp(run);
    return idsFor(run, 0).includes(id);
  };

  // Either half alone is not enough.
  const half = newRun(7, owner);
  build(half, [passive, ...times(weapon, 3)]);
  expect(offeredNow(half)).toBe(false);
  const other = newRun(7, owner);
  build(other, times(weapon, 4));
  if (!other.players[0].passives[passive]) expect(offeredNow(other)).toBe(false);

  const run = newRun(7, owner, 'kobe');
  build(run, [passive, ...times(weapon, 4)], []);
  const [p, partner] = run.players;
  const slots = p.weapons.length;
  reachLevelUp(run);
  expect(idsFor(run, 0)[0]).toBe(id);
  expect(idsFor(run, 1)).not.toContain(id);
  run.choose(0, 0);
  run.choose(1, 0);
  expect(p.weapons).toHaveLength(slots);
  expect(p.weapons.find((w) => w.id === weapon)!.evolution).toBe(id);
  expect(partner.weapons.every((w) => !w.evolution)).toBe(true);
  expect(run.events.filter((e) => e.type === 'evolved')).toEqual([{ type: 'evolved', player: 0, id }]);
  for (let i = 0; i < 40; i++) {
    run.enemies.length = 0;
    reachLevelUp(run);
    expect(idsFor(run, 0)).not.toContain(id);
    expect(idsFor(run, 0)).not.toContain(weapon);
    run.choose(0, 0);
    run.choose(1, 0);
  }
});

/** The same finished Build, before and after its Evolution. */
function compare<T>(owner: 'taiga' | 'cabesita' | 'wallenna', id: EvolutionId, measure: (run: Run, p: Player) => T): [T, T] {
  const { weapon, passive } = EVOLUTIONS[id];
  const results = [false, true].map((evolve) => {
    const run = newRun(8, owner);
    build(run, [passive, ...times(weapon, 4), ...(evolve ? [id] : [])]);
    only(run.players[0], weapon);
    return measure(run, run.players[0]);
  });
  return results as [T, T];
}

test('Cat Tornado leaves the player and drags enemies together', () => {
  const [before, after] = compare('taiga', 'tornado', (run, p) => {
    const crowd = dummies(run, p, [8, -2.5], [8, 2.5], [10, 0]);
    for (const e of crowd) e.slowed = 999;
    for (let i = 0; i < 90; i++) {
      p.weapons.forEach((w) => w.id !== 'claws' && (w.cooldown = 999));
      run.step([]);
      run.enemies.length = Math.min(3, run.enemies.length);
    }
    return { hurt: crowd.filter((e) => e.hp < 1e6).length, spread: Math.abs(crowd[0].z - crowd[1].z) };
  });
  expect(before.hurt).toBe(0);
  expect(after.hurt).toBe(3);
  expect(after.spread).toBeLessThan(before.spread * 0.75);
});

test('Fortune Cat coins multiply with every hit, and all belong to the player', () => {
  const [before, after] = compare('cabesita', 'fortune', (run, p) => {
    dummies(run, p, ...circle(8, 5));
    let most = 0;
    for (let i = 0; i < 60; i++) {
      run.step([]);
      most = Math.max(most, run.shots.length);
    }
    expect(run.shots.every((s) => s.player === p.id)).toBe(true);
    return most;
  });
  expect(after).toBeGreaterThan(before * 2.5);
});

test('Meteor Flop reaches enemies all around, far beyond a flop', () => {
  const [before, after] = compare('wallenna', 'meteors', (run, p) => {
    const crowd = dummies(run, p, [1.5, 0], ...circle(8, 9.5));
    const spots = crowd.map((e) => [e.x, e.z]);
    for (let i = 0; i < 110; i++) {
      // Held in place, so only the attack can cover the distance.
      crowd.forEach((e, n) => Object.assign(e, { x: spots[n][0], z: spots[n][1], kx: 0, kz: 0 }));
      run.enemies.length = crowd.length;
      run.events.length = 0;
      run.step([]);
      // Rolling shock waves belong to the plain flop; meteors must do it alone.
      run.shots.splice(0, run.shots.length, ...run.shots.filter((s) => s.look !== 'slam'));
    }
    return crowd.slice(1).filter((e) => e.hp < 1e6).length;
  });
  expect(before).toBe(0);
  expect(after).toBeGreaterThanOrEqual(4);
});
