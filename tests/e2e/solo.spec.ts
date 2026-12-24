import { expect, test } from '@playwright/test';
import { snapshot, startSolo, until, untilResult, watchErrors } from './helpers.ts';

test('a fresh visitor starts a Run, controls Taiga, bonks a rat and earns Experience', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('?seed=3');
  await expect(page.getByRole('button', { name: 'Solo Run' })).toBeFocused();
  await startSolo(page);

  const start = (await until(page, (s) => s.screen === 'playing')).run!.players[0];
  await page.keyboard.down('KeyW');
  await until(page, (s) => Math.hypot(s.run!.players[0].x - start.x, s.run!.players[0].z - start.z) > 2);
  await page.keyboard.up('KeyW');

  const { yaw } = (await snapshot(page)).views[0];
  await page.keyboard.down('KeyE');
  await until(page, (s) => s.views[0].yaw < yaw - 0.3);
  await page.keyboard.up('KeyE');

  await page.keyboard.press('Space');
  await until(page, (s) => !s.run!.players[0].grounded);
  await until(page, (s) => s.run!.players[0].grounded);
  await page.keyboard.press('ShiftLeft');
  await until(page, (s) => s.run!.players[0].dodgeTime > 0);

  await until(page, (s) => s.run!.kills > 0 && s.run!.xp > 0, 90_000);
  expect(errors).toEqual([]);
});

test('defeat and restart reset the Run without reloading or leaking resources', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('?seed=3&speed=20');
  await page.keyboard.press('Enter');
  await until(page, (s) => s.screen === 'character');
  await page.keyboard.press('Enter');
  let baseline: number | undefined;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const ended = await untilResult(page, () => page.keyboard.press('Enter'));
    expect(ended.runsStarted).toBe(attempt);
    expect(ended.run!.phase).toBe('defeat');
    if (attempt === 1) baseline = ended.resources.geometries;
    else expect(ended.resources.geometries).toBeLessThanOrEqual(baseline!);
    await expect(page.getByRole('dialog', { name: 'Defeat' })).toBeVisible();
    // A jump mashed at the moment of defeat must not skip the result.
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    expect((await snapshot(page)).screen).toBe('result');
    await page.keyboard.press('Enter');
    const fresh = await until(page, (s) => s.runsStarted === attempt + 1);
    expect(fresh.run!.time).toBeLessThan(ended.run!.time);
    expect(fresh.run!.players[0].hp).toBeGreaterThan(0);
  }
  expect(errors).toEqual([]);
});

test('pause freezes the Run and camera assist can be turned off', async ({ page }) => {
  await page.goto('?seed=3');
  await page.getByRole('button', { name: /Camera assist: On/ }).click();
  await expect(page.getByRole('button', { name: /Camera assist: Off/ })).toBeVisible();
  await startSolo(page);
  await until(page, (s) => s.run!.time > 0.2);
  await page.keyboard.press('KeyP');
  const paused = await until(page, (s) => s.screen === 'paused');
  await page.waitForTimeout(500);
  expect((await snapshot(page)).run!.time).toBe(paused.run!.time);
  await page.getByRole('button', { name: 'Resume' }).click();
  await until(page, (s) => s.run!.time > paused.run!.time);
});
