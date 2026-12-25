import { LOOT } from '../../src/sim/loot.ts';
import { describe, expect, it } from 'vitest';
import type { Discovery, DiscoveryKind } from '../../src/sim/discoveries.ts';
import type { Run } from '../../src/sim/run.ts';
import type { Player } from '../../src/sim/types.ts';
import { createWorld } from '../../src/sim/world.ts';
import { act, advance, newRun, pickAny } from './helpers.ts';

const layout = (run: Run) => ({
  discoveries: run.discoveries.list.map((d) => [d.kind, d.x, d.z]),
  guards: run.enemies.map((e) => [e.x, e.z]),
});
const buildSize = (p: Player) => p.weapons.reduce((n, w) => n + w.level, 0) + Object.values(p.passives).reduce((n, l) => n + l, 0);
const find = (run: Run, kind: DiscoveryKind) => run.discoveries.list.find((d) => d.kind === kind && !d.done)!;

function putAt(p: Player, d: Discovery, dx = 0): void {
  p.x = d.x + dx;
  p.z = d.z;
  p.y = d.y;
}

/** Removes every threat, so only the discovery under test matters. */
function calm(run: Run): void {
  run.enemies.length = 0;
}

const CELL = 0.5;
const world = createWorld();
/** Walkable without jumping: outside every obstacle, with room for a cat. */
const walkable = (x: number, z: number) =>
  Math.hypot(x, z) < world.radius - 1.2 && world.obstacles.every((o) => Math.hypot(x - o.x, z - o.z) > o.radius + 0.6);

/** Steps from every reachable cell back toward the starting meadow. */
function explore(): Map<string, [number, number]> {
  const from = new Map<string, [number, number]>([['0,0', [0, 0]]]);
  const queue: [number, number][] = [[0, 0]];
  for (const [i, j] of queue) {
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next: [number, number] = [i + di, j + dj];
      if (from.has(next.join()) || !walkable(next[0] * CELL, next[1] * CELL)) continue;
      from.set(next.join(), [i, j]);
      queue.push(next);
    }
  }
  return from;
}
const reachable = explore();
const cell = (x: number, z: number): [number, number] => [Math.round(x / CELL), Math.round(z / CELL)];

/** Walks a player along open ground using only movement input. */
function walkTo(run: Run, d: Discovery): void {
  const p = run.players[0];
  const path: [number, number][] = [];
  for (let at = cell(d.x, d.z); at.join() !== '0,0'; at = reachable.get(at.join())!) path.unshift(at);
  for (const [i, j] of path) {
    for (let n = 0; n < 60; n++) {
      if (d.done) return;
      const dx = i * CELL - p.x;
      const dz = j * CELL - p.z;
      if (Math.hypot(dx, dz) < 0.3) break;
      pickAny(run);
      p.hp = p.stats.maxHp;
      run.step([act({ moveX: dx, moveZ: dz })]);
    }
  }
}

describe('a seeded Run', () => {
  it('seeds opening and later Legendary Chests independently of cats and Luck', () => {
    function discoveries(run: Run) {
      const { list } = run.discoveries;
      expect(list[0].chest?.name).toBe('Random Chest');
      const all = [...list];
      if (run.players.length === 2) run.players[0].stats.luck = 10;
      for (let time = 40; time <= 1200; time += 40) {
        list.length = 0;
        run.time = time;
        run.discoveries.update();
        all.push(...list);
      }
      return all.map(({ x, z, chest }) => [x, z, chest?.name]);
    }
    const first = new Set<string>();
    for (let seed = 1; seed <= 64; seed++) {
      const solo = discoveries(newRun(seed));
      expect(discoveries(newRun(seed, 'cabesita', 'kobe'))).toEqual(solo);
      const at = solo.findIndex(([, , name]) => name === 'Legendary Chest');
      first.add(at < 0 ? 'none' : at < 15 ? 'opening' : 'later');
    }
    expect(first).toEqual(new Set(['none', 'opening', 'later']));
    expect(layout(newRun(7)).discoveries.at(-1)).toEqual(['chest', 90.52143809199333, -17.714634992182255]);
  });

  it('repeats its layout from the same seed and changes it with another', () => {
    expect(layout(newRun(7))).toEqual(layout(newRun(7)));
    expect(layout(newRun(7)).discoveries).not.toEqual(layout(newRun(8)).discoveries);
    expect(layout(newRun(7)).guards).not.toEqual(layout(newRun(8)).guards);
  });

  it('keeps the map itself identical', () => {
    expect(newRun(7).world.obstacles).toEqual(newRun(8).world.obstacles);
  });

  it('always offers chests and both events, one chest close to the start', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { list } = newRun(seed).discoveries;
      expect(new Set(list.map((d) => d.kind))).toEqual(new Set(['chest', 'gong', 'cushion']));
      expect(list).toHaveLength(15);
      expect(Math.min(...list.filter((d) => d.kind === 'chest').map((d) => Math.hypot(d.x, d.z)))).toBeLessThan(32);
    }
  });

  it('can only use clearings that are reachable on foot', () => {
    expect(world.spots.length).toBeGreaterThanOrEqual(30);
    for (const s of world.spots) expect(reachable.has(cell(s.x, s.z).join()), `${s.x},${s.z}`).toBe(true);
  });

  it.each([1, 2])('lets a player walk to the farthest chest and take its reward (seed %i)', (seed) => {
    const run = newRun(seed);
    const chest = run.discoveries.list.filter((d) => d.kind === 'chest').sort((a, b) => Math.hypot(b.x, b.z) - Math.hypot(a.x, a.z))[0];
    walkTo(run, chest);
    expect(chest.done).toBe(false);
    pickAny(run);
    run.currency = 1000;
    run.step([act({ buy: true })]);
    expect(chest.done).toBe(true);
  });

  it('keeps adding discoveries after the first ones are used up', () => {
    const run = newRun(3);
    calm(run);
    for (const d of run.discoveries.list) d.done = true;
    for (let i = 0; i < 100; i++) {
      calm(run);
      advance(run, 1);
    }
    expect(run.discoveries.list.filter((d) => !d.done).length).toBeGreaterThanOrEqual(2);
  });
});

describe('chests', () => {
  const buy = act({ buy: true });

  it('preserves both reward streams when one cat cannot receive Legendary loot', () => {
    const comet = LOOT.find((item) => item.id === 'comet')!;
    const original = comet.cap;
    try {
      comet.cap = 1;
      for (const seed of [4, 5, 6, 16, 329]) {
        const run = newRun(seed, 'taiga', 'kobe');
        const control = newRun(seed, 'taiga', 'kobe');
        for (const r of [run, control]) {
          calm(r);
          const d = r.discoveries.list.find((d) => d.chest?.name === 'Legendary Chest')!;
          putAt(r.players[0], d);
          r.currency = 1000;
          r.players[1].loot = { halo: 3, comet: 1, quill: 3 };
        }
        const offer = run.discoveries.offer(run.players[0])!;
        expect(offer.reason).toBe('No eligible Legendary loot');
        run.step([buy]);
        control.step([]);
        expect([run.currency, run.purchases, offer.chest.done]).toEqual([1000, 0, false]);
        expect(run.players).toEqual(control.players);
        for (const r of [run, control]) {
          r.players[1].loot = {};
          r.step([buy]);
          putAt(r.players[0], r.discoveries.list[0]);
          r.step([buy]);
          expect(r.purchases).toBe(2);
        }
        expect(run.events).toEqual(control.events);
      }
    } finally {
      if (original === undefined) delete comet.cap;
      else comet.cap = original;
    }
  });

  it('guarantees Legendary loot to both cats regardless of Luck, caps or Downed status', () => {
    const pairs = new Set<string>();
    for (let seed = 1; seed <= 128; seed++) {
      const run = newRun(seed, 'taiga', 'cabesita');
      calm(run);
      const d = find(run, 'chest');
      d.chest = { name: 'Legendary Chest', fromGong: false };
      const [a, b] = run.players;
      putAt(a, d);
      putAt(b, d, 1);
      b.downed = seed % 2 === 0;
      a.stats.luck = seed / 10;
      if (b.downed) b.loot = { halo: 3, quill: 3 };
      const { price } = run.discoveries.offer(a)!;
      run.currency = price - 1;
      run.step([buy, buy]);
      expect([run.currency, run.purchases, d.done]).toEqual([price - 1, 0, false]);
      run.currency = 1000;
      run.step([buy, buy]);
      const rewards = run.events.filter((e) => e.type === 'reward');
      expect(rewards.map((e) => e.item.rarity)).toEqual(['Legendary', 'Legendary']);
      if (seed % 2 === 0) expect(b.loot).toEqual({ halo: 3, quill: 3, comet: 1 });
      else pairs.add(rewards.map((e) => e.item.id).join());
      run.events.length = 0;
      run.step([buy, buy]);
      expect([run.currency, run.purchases, d.done]).toEqual([1000 - price, 1, true]);
      expect(run.events.some((e) => e.type === 'reward')).toBe(false);
    }
    expect(pairs.size).toBe(LOOT.filter((item) => item.rarity === 'Legendary').length ** 2);
  });

  it('raises both prices after either purchase and always charges more for Legendary', () => {
    const run = newRun(7);
    calm(run);
    const p = run.players[0];
    const chests = run.discoveries.list.filter((d) => d.chest);
    const price = (d: Discovery) => {
      putAt(p, d);
      return run.discoveries.offer(p)!.price;
    };
    run.currency = 10000;
    let previous = 0, previousLegendary = 0;
    for (const [i, d] of chests.entries()) {
      d.chest = { name: 'Random Chest', fromGong: false };
      const random = price(d);
      d.chest = { name: 'Legendary Chest', fromGong: false };
      const legendary = price(d);
      expect(legendary).toBeGreaterThan(random);
      if (i === 8) expect(random).toBeGreaterThan(1400); // At least a late co-op minute.
      expect(random).toBeGreaterThan(previous);
      expect(legendary).toBeGreaterThan(previousLegendary);
      previous = random;
      previousLegendary = legendary;
      if (i % 2) d.chest = { name: 'Random Chest', fromGong: false };
      const before = run.currency;
      run.step([buy]);
      expect(run.currency).toBe(before - (i % 2 ? random : legendary));
    }
  });

  it('improves rarity with personal Luck and gong odds across matching seeds', () => {
    const tiers = ['Common', 'Rare', 'Epic', 'Legendary'];
    function roll(seed: number, lucky: boolean, gong: boolean) {
      const run = newRun(seed, lucky ? 'cabesita' : 'taiga');
      const chest = find(run, 'chest');
      chest.chest = { name: 'Random Chest', fromGong: gong };
      putAt(run.players[0], chest);
      run.currency = 1000;
      run.step([buy]);
      return tiers.indexOf(run.events.find((e) => e.type === 'reward')!.item.rarity);
    }
    const counts = [0, 0, 0, 0];
    let improved = 0, betterGong = 0;
    for (let seed = 1; seed <= 256; seed++) {
      const base = roll(seed, false, false);
      const lucky = roll(seed, true, false);
      const gong = roll(seed, false, true);
      counts[base]++;
      expect(lucky).toBeGreaterThanOrEqual(base);
      expect(gong).toBeGreaterThanOrEqual(base);
      if (lucky > base) improved++;
      if (gong > base) betterGong++;
    }
    expect(Math.min(...counts)).toBeGreaterThan(0);
    expect(improved).toBeGreaterThan(18);
    expect(betterGong).toBeGreaterThan(50);
  });

  it('turns a dodge into one blast and an orbit without paying twice for defeats', () => {
    const run = newRun();
    calm(run);
    const p = run.players[0];
    p.loot = { drum: 2, halo: 1 };
    for (let i = 0; i < 30; i++) run.spawnEnemy('rat', p.x + 1, p.z).hp = 1;
    run.step([act({ dodge: true })]);
    expect(run.currency).toBe(30);
    expect(run.events.filter((e) => e.type === 'blast')).toHaveLength(1);
    expect(run.shots.filter((s) => s.motion.kind === 'orbit')).toHaveLength(4);
  });

  it('adds targeted blasts and seekers to successful attacks only', () => {
    const run = newRun();
    calm(run);
    const p = run.players[0];
    p.loot = { hive: 2, comet: 1 };
    const w = p.weapons[0];
    w.cooldown = 0;
    run.step([]);
    expect(w.uses).toBe(0);
    const bear = run.spawnEnemy('bear', p.x + 2, p.z);
    bear.hp = 10000;
    for (let i = 1; i <= 3; i++) {
      w.cooldown = 0;
      run.step([]);
      expect(run.events.filter((e) => e.type === 'blast')).toHaveLength(i < 2 ? 0 : 1);
      expect(run.shots.filter((s) => s.motion.kind === 'seek')).toHaveLength(i < 3 ? 0 : 4);
    }
  });

  it('refuses an empty partner pool before drawing either reward', () => {
    const run = newRun(5, 'taiga', 'kobe');
    const control = newRun(5, 'taiga', 'kobe');
    for (const r of [run, control]) {
      calm(r);
      r.currency = 1000;
      putAt(r.players[0], find(r, 'chest'));
    }
    const caps = LOOT.map((item) => item.cap);
    try {
      for (const item of LOOT) {
        item.cap ??= 1;
        run.players[1].loot[item.id] = item.cap;
      }
      expect(run.discoveries.offer(run.players[0])!.reason).toBe('No eligible loot');
      run.step([buy]);
      control.step([]);
      expect([run.currency, run.purchases, run.discoveries.list[0].done]).toEqual([1000, 0, false]);
      expect(run.players[0].loot).toEqual({});
      expect(run.events.some((e) => e.type === 'reward')).toBe(false);
    } finally {
      LOOT.forEach((item, i) => {
        if (caps[i] === undefined) delete item.cap;
        else item.cap = caps[i];
      });
    }
    run.players[1].loot = {};
    for (const r of [run, control]) r.step([buy]);
    expect(run.players).toEqual(control.players);
    expect(run.events).toEqual(control.events);
  });

  it('keeps each reward independent of opener, partner Luck and capped stacks', () => {
    const capped = Object.fromEntries(LOOT.filter((item) => item.cap).map((item) => [item.id, item.cap]));
    function pair(seed: number, opener: number, changed = -1) {
      const run = newRun(seed, changed === 0 ? 'cabesita' : 'taiga', changed === 1 ? 'cabesita' : 'kobe');
      calm(run);
      run.currency = 1000;
      if (changed >= 0) run.players[changed].loot = { ...capped };
      for (const chest of run.discoveries.list.filter((d) => d.kind === 'chest').slice(0, 3)) {
        run.players.forEach((p) => putAt(p, chest));
        run.step(opener ? [act(), buy] : [buy]);
      }
      expect(run.purchases).toBe(3);
      return run.players.map((p) => p.loot);
    }
    for (const seed of [5, 11, 22, 45, 70]) {
      const normal = pair(seed, 0);
      expect(pair(seed, 1)).toEqual(normal);
      for (const i of [0, 1]) {
        const changed = pair(seed, 1, i);
        expect(changed[1 - i]).toEqual(normal[1 - i]);
        expect(changed[i]).toMatchObject(capped);
      }
    }
  });

  it('charges once and grants separate loot when both press at the same Chest', () => {
    const run = newRun(5, 'taiga', 'kobe');
    calm(run);
    const chest = find(run, 'chest');
    run.players.forEach((p, i) => putAt(p, chest, i ? 1 : -1));
    const before = run.players.map(buildSize);
    run.currency = 1000;
    run.step([]);
    expect(chest.done).toBe(false);
    const price = run.discoveries.offer(run.players[0])!.price;
    run.step([buy, buy]);
    expect(chest.done).toBe(true);
    expect(run.events.filter((e) => e.type === 'reward')).toHaveLength(2);
    run.step([buy, buy]);
    expect(run.currency).toBe(1000 - price);
    expect(run.purchases).toBe(1);
    expect(run.players.map(buildSize)).toEqual(before);
    expect(run.players.map((p) => p.loot)).toEqual([{ tuft: 1 }, { coil: 1 }]);
  });

  it('stay closed for a Downed player', () => {
    const run = newRun(5, 'taiga', 'kobe');
    calm(run);
    const chest = find(run, 'chest');
    run.players[1].downed = true;
    run.players[1].downs = 1;
    putAt(run.players[1], chest);
    run.currency = 1000;
    run.step([buy, buy]);
    expect(chest.done).toBe(false);
    expect(run.currency).toBe(1000);
    expect(run.purchases).toBe(0);
    putAt(run.players[0], chest);
    run.step([buy]);
    expect(run.players[1].loot).toEqual({ coil: 1 });
  });

  it('keeps both next rewards through out-of-range, short, Downed and spent presses', () => {
    const play = (press: boolean) => {
      const run = newRun(5, 'taiga', 'kobe');
      calm(run);
      const [a, b] = run.discoveries.list.filter(d => d.chest);
      const [first, second] = run.players;
      const refuse = () => {
        const before = [run.currency, run.purchases, a.done, b.done, ...run.players.map(p => ({ ...p.loot }))];
        run.step(press ? [buy] : []);
        expect([run.currency, run.purchases, a.done, b.done, first.loot, second.loot]).toEqual(before);
      };
      run.currency = 1000;
      refuse();
      putAt(first, a);
      run.currency = run.discoveries.offer(first)!.price - 1;
      refuse();
      run.currency = 1000;
      first.downed = true;
      refuse();
      first.downed = false;
      run.step([buy]);
      refuse();
      putAt(second, b);
      run.step([act(), buy]);
      expect(run.purchases).toBe(2);
      return run.events.filter(e => e.type === 'reward');
    };
    expect(play(true)).toEqual(play(false));
  });

  it('requires a fresh press at the higher price even with enough for both Chests', () => {
    function buys(together: boolean) {
      const run = newRun(124, 'taiga', 'kobe');
      calm(run);
      const [a, b] = run.discoveries.list.filter((d) => d.chest);
      const [first, second] = run.players;
      putAt(first, a);
      putAt(second, b);
      run.currency = 1000;
      const price = run.discoveries.offer(first)!.price;
      run.step([buy, together ? buy : act()]);
      expect([a.done, b.done, run.currency, run.purchases]).toEqual([true, false, 1000 - price, 1]);
      const next = run.discoveries.offer(second)!;
      expect(next.price).toBeGreaterThan(price);
      run.step([]);
      run.step([act(), buy]);
      expect([b.done, run.currency, run.purchases]).toEqual([true, 1000 - price - next.price, 2]);
      return run.events.filter((e) => e.type === 'reward');
    }
    expect(buys(true)).toEqual(buys(false));
  });

  it('uses seat order when only one of two different Chests is affordable', () => {
    const run = newRun(124, 'taiga', 'kobe');
    calm(run);
    const [a, b] = run.discoveries.list.filter((d) => d.kind === 'chest');
    const [first, second] = run.players;
    putAt(first, b);
    putAt(second, a);
    const damage = first.stats.damage;
    const price = run.discoveries.offer(first)!.price;
    run.currency = price;
    run.step([buy, buy]);
    expect([b.done, a.done, run.currency, run.purchases]).toEqual([true, false, 0, 1]);
    expect(first.stats.damage).toBeCloseTo(damage * 1.15);
    const next = run.discoveries.offer(second)!;
    expect(next.price).toBeGreaterThan(price);
    expect(next.reason).toMatch(/Need/);
    run.step([act(), buy]);
    expect([a.done, run.currency, run.purchases]).toEqual([false, 0, 1]);
    run.currency = next.price;
    run.step([act(), buy]);
    expect(first.loot.fang).toBe(2);
    expect(first.stats.damage).toBeCloseTo(damage * 1.3);
    expect(run.currency).toBe(0);
  });
});

describe('events', () => {
  it('a gong calls one pack, and beating it leaves one paid chest', () => {
    const run = newRun(4);
    calm(run);
    const gong = find(run, 'gong');
    const p = run.players[0];
    putAt(p, gong);
    run.step([]);
    run.step([]);
    const pack = run.enemies.filter((e) => e.pack === gong.id);
    expect(pack.length).toBeGreaterThanOrEqual(8);
    expect(pack).toHaveLength(gong.pack);
    const before = buildSize(p);
    pack.slice(1).forEach((e) => run.hurtEnemy(e, 1e6, p, 0, 0, 0));
    expect(gong.kind).toBe('gong');
    run.hurtEnemy(pack[0], 1e6, p, 0, 0, 0);
    expect([gong.kind, gong.chest?.fromGong, gong.done]).toEqual(['chest', true, false]);
    run.step([]);
    run.step([]);
    expect(gong.done).toBe(false);
    expect(p.loot).toEqual({});
    expect(run.currency).toBe(pack.length);
    expect(run.discoveries.offer(p)!.name).toBe('Random Chest (better odds)');
    run.currency = run.discoveries.offer(p)!.price;
    run.step([act({ buy: true })]);
    expect(gong.done).toBe(true);
    expect(run.currency).toBe(0);
    expect(buildSize(p)).toBe(before);
    expect(p.loot).toEqual({ comet: 1 });
  });

  it('a nap heals everyone standing and drops shared Experience once', () => {
    const run = newRun(4, 'taiga', 'wallenna');
    calm(run);
    const cushion = find(run, 'cushion');
    const [napper, partner] = run.players;
    napper.hp = partner.hp = 10;
    putAt(napper, cushion);
    for (let i = 0; i < 6.5 * 60; i++) {
      calm(run);
      run.step([]);
    }
    expect(cushion.done).toBe(false);
    expect(napper.hp).toBe(10);
    // Leaving keeps the progress; the partner can finish it.
    putAt(napper, cushion, 20);
    putAt(partner, cushion);
    for (let i = 0; i < 90 && run.phase === 'active'; i++) {
      calm(run);
      run.step([]);
    }
    expect(cushion.done).toBe(true);
    expect([napper.hp, partner.hp]).toEqual([100, 140]);
    expect(run.events.filter((e) => e.type === 'discovery')).toHaveLength(1);
    expect(run.xp).toBeGreaterThan(0);
  });

  it('guards sleep until a player comes close', () => {
    const run = newRun(2);
    const guard = run.enemies[0];
    const { x, z } = guard;
    advance(run, 1);
    expect([guard.x, guard.z]).toEqual([x, z]);
    const p = run.players[0];
    p.x = guard.x + 6;
    p.z = guard.z;
    advance(run, 0.5);
    expect(guard.asleep).toBe(false);
    expect(Math.hypot(guard.x - x, guard.z - z)).toBeGreaterThan(0.5);
  });
});
