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
    expect(run.players.map((p) => p.loot)).toEqual([{ fang: 1 }, { fang: 1 }]);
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
    expect(run.players[1].loot).toEqual({ fang: 1 });
  });

  it('uses seat order when only one of two different Chests is affordable', () => {
    const run = newRun(5, 'taiga', 'kobe');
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
    expect([gong.kind, gong.fromGong, gong.done]).toEqual(['chest', true, false]);
    run.step([]);
    run.step([]);
    expect(gong.done).toBe(false);
    expect(p.loot).toEqual({});
    expect(run.currency).toBe(pack.length);
    run.currency = run.discoveries.offer(p)!.price;
    run.step([act({ buy: true })]);
    expect(gong.done).toBe(true);
    expect(run.currency).toBe(0);
    expect(buildSize(p)).toBe(before);
    expect(p.loot.fang).toBe(1);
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
