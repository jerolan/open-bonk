import { expect, test } from '@playwright/test';
import { snapshot, until, untilResult, watchErrors } from './helpers.ts';
import { connect, disconnect, hold, installPads, tap } from './pads.ts';

const A = 0;
const B = 1;
const START = 9;
const DOWN = 13;

test('two synthetic controllers join, act at once and survive a disconnect', async ({ page }) => {
  const errors = watchErrors(page);
  await installPads(page);
  await page.goto('?seed=3');
  await connect(page, 0);
  await connect(page, 1);
  await tap(page, 0, DOWN);
  await expect(page.getByRole('button', { name: /Local Co-op/ })).toBeFocused();
  await tap(page, 0, A);
  await tap(page, 1, A);
  await expect(page.getByLabel('Player 1')).toContainText('Controller 2');
  await tap(page, 0, A);
  await expect(page.getByLabel('Player 2')).toContainText('Controller 1');
  // Leaving and joining again swaps who sits where.
  await tap(page, 1, B);
  await tap(page, 0, B);
  await tap(page, 0, A);
  await tap(page, 1, A);
  await expect(page.getByLabel('Player 1')).toContainText('Controller 1');
  await tap(page, 0, A);

  const start = await until(page, (s) => s.screen === 'playing');
  const x = start.run!.players.map((p) => p.x);
  await hold(page, 0, { axes: [-1, 0, 0.8, 0] });
  await hold(page, 1, { axes: [1, 0, 0, 0], buttons: [A] });
  const moved = await until(page, (s) => s.run!.players.every((p, i) => Math.abs(p.x - x[i]) > 2));
  expect(Math.sign(moved.run!.players[0].x - x[0])).toBe(-Math.sign(moved.run!.players[1].x - x[1]));
  expect(moved.views[0].yaw).toBeLessThan(start.views[0].yaw);
  await page.screenshot({ path: 'test-results/split-screen.png' });

  await disconnect(page, 1);
  await expect(page.getByRole('alert')).toContainText('Player 2 lost their controller');
  await page.getByRole('button', { name: 'Continue anyway' }).click();
  await until(page, (s) => s.screen === 'playing');
  await page.waitForTimeout(400);
  const stranded = (await snapshot(page)).run!.players;
  await page.waitForTimeout(500);
  const later = (await snapshot(page)).run!.players;
  expect(later[1].x).toBeCloseTo(stranded[1].x, 1);
  expect(Math.hypot(later[0].x - stranded[0].x, later[0].z - stranded[0].z)).toBeGreaterThan(0.3);

  await hold(page, 1, {});
  await connect(page, 1);
  await page.waitForTimeout(200);
  expect((await snapshot(page)).slots[1]).toBeNull();
  await tap(page, 1, A);
  await until(page, (s) => s.slots[1] !== null && s.slots[1] !== s.slots[0]);
  await tap(page, 1, START);
  await expect(page.getByRole('dialog', { name: 'Paused' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a co-op Run with keyboard and controller ends when both are Downed and restarts', async ({ page }) => {
  await installPads(page);
  // In this seed two players who never move fall early; most others last for minutes.
  await page.goto('?seed=23&speed=20');
  await connect(page, 0);
  await page.getByRole('button', { name: /Local Co-op/ }).click();
  await page.keyboard.press('Enter');
  await tap(page, 0, A);
  await page.getByRole('button', { name: 'Start Run' }).click();
  const ended = await untilResult(page, (player) => (player === 0 ? page.keyboard.press('Enter') : tap(page, 0, A)));
  expect(ended.run!.players.map((p) => p.downed)).toEqual([true, true]);
  await page.waitForTimeout(700);
  await tap(page, 0, A);
  expect((await until(page, (s) => s.runsStarted === 2)).run!.players).toHaveLength(2);
});
