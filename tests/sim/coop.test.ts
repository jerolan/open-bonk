import { expect, test } from 'vitest';
import { REVIVE_RANGE, type Run } from '../../src/sim/run.ts';
import { act, newRun, pickAny } from './helpers.ts';

const coop = (seed = 1) => newRun(seed, 'taiga', 'taiga');

/** Lets rats defeat player 2 while player 1 keeps out of reach. */
function downSecondPlayer(run: Run): void {
  const [first, second] = run.players;
  for (let i = 0; i < 60 * 120 && !second.downed; i++) {
    if (i % 20 === 0) run.spawnEnemy('rat', second.x + 1, second.z);
    first.hp = 100;
    pickAny(run);
    run.step([act({ moveX: -1 }), act()]);
  }
  expect(second.downed).toBe(true);
  run.enemies.length = 0;
}

test('two players move and fight independently in one shared world', () => {
  const run = coop();
  const [first, second] = run.players;
  const from = [first.x, second.x];
  for (let i = 0; i < 60; i++) run.step([act({ moveX: -1 }), act({ moveX: 1 })]);
  expect(first.x).toBeLessThan(from[0] - 5);
  expect(second.x).toBeGreaterThan(from[1] + 5);
  run.spawnEnemy('rat', first.x, first.z + 2);
  run.spawnEnemy('rat', second.x, second.z + 2);
  for (let i = 0; i < 60 * 5; i++) {
    pickAny(run);
    run.step([act(), act()]);
  }
  expect(first.kills).toBeGreaterThan(0);
  expect(second.kills).toBeGreaterThan(0);
  expect(run.kills).toBe(first.kills + second.kills);
});

test('a Downed player cannot act and is revived by a partner who stays close', () => {
  const run = coop();
  const [first, second] = run.players;
  downSecondPlayer(run);
  expect(run.phase).toBe('active');
  const at = [second.x, second.z];
  run.step([act(), act({ moveX: 1, jump: true })]);
  expect([second.x, second.z]).toEqual(at);

  for (let i = 0; i < 60 * 60 && second.downed; i++) {
    run.enemies.length = 0;
    first.hp = 100;
    pickAny(run);
    const dx = second.x - first.x;
    const dz = second.z - first.z;
    const near = Math.hypot(dx, dz) < REVIVE_RANGE - 1;
    run.step([near ? act() : act({ moveX: dx, moveZ: dz }), act()]);
  }
  expect(second.downed).toBe(false);
  expect(second.hp).toBeGreaterThan(0);
  expect(run.events.filter((e) => e.type === 'revived')).toHaveLength(1);
  run.step([act(), act({ moveX: 1 })]);
  expect(second.x).toBeGreaterThan(at[0]);
});

test('reviving each other while standing still cannot keep a Run alive forever', () => {
  for (const seed of [1, 2, 3]) {
    const run = coop(seed);
    run.players[1].x = run.players[0].x + 1;
    for (let i = 0; i < 60 * 600 && run.phase !== 'defeat'; i++) {
      // Without Experience, so revival alone is tested and not the strength of a Build.
      run.gems.length = 0;
      run.step([act(), act()]);
    }
    expect(run.phase).toBe('defeat');
  }
});

test('a snack taken while Downed is there after the revival', () => {
  const run = coop();
  const [first, second] = run.players;
  downSecondPlayer(run);
  run.give(second, 'snack');
  expect(second.downed).toBe(true);
  second.revival = 0.999;
  Object.assign(first, { x: second.x, z: second.z, hp: 100 });
  pickAny(run);
  run.step([act(), act()]);
  expect(second.downed).toBe(false);
  expect(second.hp).toBe(second.stats.maxHp);
});

test('the Run ends only when every player is Downed', () => {
  const run = coop();
  downSecondPlayer(run);
  expect(run.phase).toBe('active');
  for (let i = 0; i < 60 * 600 && run.phase !== 'defeat'; i++) {
    pickAny(run);
    run.step([act(), act()]);
  }
  expect(run.players.every((p) => p.downed)).toBe(true);
  expect(run.phase).toBe('defeat');
});
