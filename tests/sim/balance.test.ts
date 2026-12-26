import { expect, test } from 'vitest';
import { newRun } from './helpers.ts';
import { drive, play, type Action } from '../../lab/pilot.ts';

test('a roaming cat can afford the first Chest around minute one or two', () => {
  const times = [1, 2, 3].map((seed) => play(seed, ['taiga'], 'strategic', 120).first ?? Infinity);
  const median = times.sort((a, b) => a - b)[1];
  expect(median).toBeGreaterThanOrEqual(55);
  expect(median).toBeLessThanOrEqual(120);
});

test('two active cats still have to earn their first Chest for about a minute', () => {
  const first = play(1, ['cabesita', 'kobe'], 'none', 100).first;
  expect(first).toBeGreaterThanOrEqual(55);
  expect(first).toBeLessThanOrEqual(100);
});

test('seed and recorded inputs reproduce a complete Run including purchases', () => {
  const tape: Action[] = [];
  const original = newRun(1, 'taiga');
  drive(original, 'strategic', Infinity, a => tape.push(a));
  expect(original.phase).toMatch(/^(defeat|victory)$/);
  expect(original.purchases).toBeGreaterThan(0);
  const replay = newRun(1, 'taiga');
  for (const action of tape) {
    if (typeof action[0] === 'number') replay.choose(0, action[0]);
    else replay.step([action[0]]);
    replay.events.length = 0;
  }
  expect(replay).toEqual(original);
}, 30000);

test('seeing a Chest from the meadow does not count as getting within buying range', () => {
  const row = play(1, ['taiga'], 'idle', 1);
  expect(row.seenChests).toBeGreaterThan(0);
  expect(row.inRange).toBe(0);
});
