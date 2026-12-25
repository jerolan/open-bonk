import { expect, test } from 'vitest';
import { newRun } from './helpers.ts';

test('each defeat credits shared Run Currency once without collecting Experience', () => {
  const run = newRun(1, 'taiga', 'kobe');
  for (const kind of ['rat', 'vacuum'] as const) {
    const enemy = run.spawnEnemy(kind, 12, 12);
    for (const p of run.players) run.hurtEnemy(enemy, 1e8, p, 0, 0, 0);
  }
  expect(run.currency).toBe(2);
  expect(run.progress).toBe(0);
  expect(newRun(1).currency).toBe(0);
});

test('a seeking shot and a blast credit their victims only once', () => {
  const run = newRun(2, 'cabesita');
  run.enemies.length = 0;
  const p = run.players[0];
  const target = run.spawnEnemy('rat', p.x + 5, p.z);
  target.hp = 1;
  for (let i = 0; i < 120 && !target.dead; i++) run.step([]);
  expect(target.dead).toBe(true);
  expect(run.currency).toBe(1);
  run.spawnEnemy('rat', p.x + 4, p.z).hp = 1;
  run.give(p, 'boo');
  run.give(p, 'boo');
  expect(run.currency).toBe(2);
});
