import { expect, test } from '@playwright/test';
import { snapshot, until, watchErrors } from './helpers.ts';
import { connect, hold, installPads, tap } from './pads.ts';

const A = 0;
const DOWN = 13;

test('solo: a Level-up pauses the Run and the chosen card joins the Build', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('?seed=3&speed=4');
  await page.getByRole('button', { name: 'Solo Run' }).click();
  const offered = await until(page, (s) => s.screen === 'levelup', 120_000);
  const [offer] = offered.run!.offers;
  const dialog = page.getByRole('dialog', { name: 'Level-up, player 1' });
  await expect(dialog.getByRole('button')).toHaveCount(3);
  // A jump mashed at that moment must not choose anything.
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  const waiting = await snapshot(page);
  expect(waiting.screen).toBe('levelup');
  expect(waiting.run!.time).toBe(offered.run!.time);

  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('button').nth(1)).toBeFocused();
  await page.screenshot({ path: 'test-results/levelup-solo.png' });
  await page.keyboard.press('Enter');
  const after = await until(page, (s) => s.screen === 'playing');
  const [p] = after.run!.players;
  const levels: Record<string, number> = { ...p.passives, ...Object.fromEntries(p.weapons.map((w) => [w.id, w.level])) };
  expect(levels[offer.options[1].id]).toBe(offer.options[1].level);
  expect(Object.values(levels).reduce((a, b) => a + b, 0)).toBe(2);
  await until(page, (s) => s.run!.time > after.run!.time);
  expect(errors).toEqual([]);
});

test('co-op: both players choose at the same time and only for themselves', async ({ page }) => {
  const errors = watchErrors(page);
  await installPads(page);
  await page.goto('?seed=3&speed=4');
  await connect(page, 0);
  await connect(page, 1);
  await page.getByRole('button', { name: /Local Co-op/ }).click();
  await tap(page, 0, A);
  await tap(page, 1, A);
  await tap(page, 0, A);
  const offered = await until(page, (s) => s.screen === 'levelup', 120_000);
  const [first, second] = offered.run!.offers.map((o) => o.options.map((c) => c.id));
  await page.waitForTimeout(600);

  // Player 2 moves; the cursor of player 1 stays where it was.
  await tap(page, 1, DOWN);
  await expect(page.locator('.levelup.p1 .cursor')).toHaveAttribute('data-pick', '0:0');
  await expect(page.locator('.levelup.p2 .cursor')).toHaveAttribute('data-pick', '1:1');
  await page.screenshot({ path: 'test-results/levelup-coop.png' });

  await tap(page, 1, A);
  // Pressing again cannot take a second Upgrade or decide for the partner.
  await tap(page, 1, A);
  const half = await snapshot(page);
  expect(half.screen).toBe('levelup');
  expect(half.run!.offers.map((o) => o.picked)).toEqual([-1, 1]);
  await expect(page.getByLabel('Level-up, player 2')).toContainText('Waiting for your partner');

  await Promise.all([hold(page, 0, { buttons: [A] }), hold(page, 1, { buttons: [A] })]);
  const done = await until(page, (s) => s.screen === 'playing');
  const has = (player: number, id: string) => {
    const p = done.run!.players[player];
    return p.weapons.some((w) => w.id === id && w.level > 1) || id in p.passives;
  };
  expect(has(0, first[0])).toBe(true);
  expect(has(1, second[1])).toBe(true);
  for (const p of done.run!.players) {
    const total = p.weapons.reduce((n, w) => n + w.level, 0) + Object.values(p.passives).reduce((a, b) => a + b, 0);
    expect(total).toBe(2);
  }
  expect(errors).toEqual([]);
});
