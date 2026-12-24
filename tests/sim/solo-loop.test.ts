import { expect, test } from 'vitest';
import { Run } from '../../src/sim/run.ts';
import { IDLE, type PlayerInput } from '../../src/sim/types.ts';

const solo = (seed = 1) => new Run({ seed, players: [{ character: 'taiga' }] });
const act = (input: Partial<PlayerInput>): PlayerInput[] => [{ ...IDLE, ...input }];
const advance = (run: Run, seconds: number, input: Partial<PlayerInput> = {}) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) run.step(act(input));
};

test('Taiga runs across the forest in the requested direction', () => {
  const run = solo();
  advance(run, 1, { moveX: 1 });
  expect(run.players[0].x).toBeCloseTo(7, 0);
  expect(run.players[0].z).toBeCloseTo(0, 1);
});

test('a jump leaves the ground once and lands again', () => {
  const run = solo();
  const ground = run.players[0].y;
  run.step(act({ jump: true }));
  let peak = 0;
  for (let i = 0; i < 90; i++) {
    run.step(act({}));
    peak = Math.max(peak, run.players[0].y - ground);
  }
  expect(peak).toBeGreaterThan(1.5);
  expect(run.players[0].grounded).toBe(true);
});

test('a dodge covers ground faster than running, avoids damage and then recharges', () => {
  const run = solo();
  run.spawnEnemy('rat', 1.5, 0);
  run.step(act({ moveX: 1, dodge: true }));
  advance(run, 0.25, { moveX: 1 });
  expect(run.players[0].x).toBeGreaterThan(4);
  expect(run.players[0].hp).toBe(100);
  const events = run.events.length;
  run.step(act({ moveX: 1, dodge: true }));
  expect(run.events.slice(events).some((e) => e.type === 'dodge')).toBe(false);
});

test('Taiga attacks a chasing rat automatically and collects the Experience it drops', () => {
  const run = solo();
  run.spawnEnemy('rat', 0, 6);
  advance(run, 5);
  expect(run.kills).toBeGreaterThanOrEqual(1);
  expect(run.xp).toBeGreaterThanOrEqual(1);
  expect(run.events.map((e) => e.type)).toEqual(expect.arrayContaining(['slash', 'hit', 'kill', 'pickup']));
});

test('an idle player is eventually defeated and the finished Run stops changing', () => {
  const run = solo();
  for (let s = 0; s < 600 && run.phase === 'active'; s++) advance(run, 1);
  expect(run.phase).toBe('defeat');
  expect(run.time).toBeGreaterThan(30);
  const { time, kills } = run;
  advance(run, 2, { moveX: 1 });
  expect([run.time, run.kills]).toEqual([time, kills]);
});

test('the same seed and actions reproduce the same Run', () => {
  const play = (seed: number) => {
    const run = solo(seed);
    for (let i = 0; i < 40; i++) advance(run, 0.5, { moveX: Math.sin(i), moveZ: Math.cos(i * 0.7) });
    return run.enemies.map((e) => [e.x, e.z, e.hp]);
  };
  expect(play(7)).toEqual(play(7));
  expect(play(7)).not.toEqual(play(8));
});

test('players cannot walk through trees or leave the arena', () => {
  const run = solo();
  const tree = run.world.obstacles.find((o) => o.kind === 'pine')!;
  for (let i = 0; i < 60 * 30; i++) {
    const p = run.players[0];
    p.hp = 100;
    run.step(act({ moveX: tree.x - p.x, moveZ: tree.z - p.z }));
    expect(Math.hypot(p.x - tree.x, p.z - tree.z)).toBeGreaterThan(tree.radius);
  }
  for (let i = 0; i < 60 * 30; i++) {
    run.players[0].hp = 100;
    run.step(act({ moveX: 1, moveZ: 0.2 }));
  }
  expect(Math.hypot(run.players[0].x, run.players[0].z)).toBeLessThan(run.world.radius);
});
