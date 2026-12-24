import { expect, test } from '@playwright/test';
import { startSolo, until, watchErrors } from './helpers.ts';
import { connect, installPads, tap } from './pads.ts';

const A = 0;
const LEFT = 14;
const RIGHT = 15;

const CATS = [
  ['Cabesita', 'amulet', 'Lucky Amulet'],
  ['Kobe', 'jabs', 'Quick Jabs'],
  ['Taiga', 'claws', 'Claws'],
  ['Wallenna', 'slam', 'Belly Flop'],
] as const;

for (const [name, weapon, item] of CATS) {
  test(`solo: ${name} starts with ${item} and bonks a rat with it`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('?seed=3&speed=4');
    await page.getByRole('button', { name: 'Solo Run' }).click();
    await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toContainText(item);
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    const start = await until(page, (s) => s.screen === 'playing');
    expect(start.run!.players[0]).toMatchObject({ character: name.toLowerCase(), weapons: [{ id: weapon, level: 1 }] });
    await until(page, (s) => s.run!.kills > 0);
    expect(errors).toEqual([]);
  });
}

test('solo: the keyboard can browse the cats, go back and pick', async ({ page }) => {
  await page.goto('?seed=3');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Taiga/ })).toBeFocused();
  await page.keyboard.press('Backspace');
  await expect(page.getByRole('button', { name: 'Solo Run' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Taiga/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: /^Wallenna/ })).toBeFocused();
  await page.keyboard.press('Enter');
  expect((await until(page, (s) => s.screen === 'playing')).run!.players[0].character).toBe('wallenna');
});

test('co-op: each controller picks its own cat', async ({ page }) => {
  const errors = watchErrors(page);
  await installPads(page);
  await page.goto('?seed=3');
  await connect(page, 0);
  await connect(page, 1);
  await page.getByRole('button', { name: /Local Co-op/ }).click();
  await tap(page, 0, A);
  await tap(page, 1, A);
  await tap(page, 0, RIGHT);
  await expect(page.getByLabel('Player 1')).toContainText('Wallenna');
  await expect(page.getByLabel('Player 2')).toContainText('Kobe');
  await tap(page, 1, LEFT);
  await expect(page.getByLabel('Player 1')).toContainText('Wallenna');
  await expect(page.getByLabel('Player 2')).toContainText('Cabesita');
  await tap(page, 1, A);
  const { players } = (await until(page, (s) => s.screen === 'playing')).run!;
  expect(players.map((p) => [p.character, p.weapons[0].id])).toEqual([
    ['wallenna', 'slam'],
    ['cabesita', 'amulet'],
  ]);
  expect(errors).toEqual([]);
});

test('co-op: both players may pick the same cat', async ({ page }) => {
  await installPads(page);
  await page.goto('?seed=3');
  await connect(page, 0);
  await page.getByRole('button', { name: /Local Co-op/ }).click();
  await page.keyboard.press('Enter');
  await tap(page, 0, A);
  await page.getByLabel('Player 1').getByRole('button', { name: 'Previous cat' }).click();
  await page.getByRole('button', { name: 'Start Run' }).click();
  const { players } = (await until(page, (s) => s.screen === 'playing')).run!;
  expect(players.map((p) => p.character)).toEqual(['kobe', 'kobe']);
});

test('restarting keeps the chosen cat', async ({ page }) => {
  await page.goto('?seed=3');
  await startSolo(page, 'Kobe');
  await until(page, (s) => s.run!.time > 0.2);
  await page.keyboard.press('KeyP');
  await page.getByRole('button', { name: 'Restart Run' }).click();
  const again = await until(page, (s) => s.runsStarted === 2);
  expect(again.run!.players[0].character).toBe('kobe');
});
