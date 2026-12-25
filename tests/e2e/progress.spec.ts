import { expect, test, type Page } from '@playwright/test';
import { snapshot, startSolo, until, untilResult, watchErrors } from './helpers.ts';
import { connect, installPads, tap } from './pads.ts';

const A = 0;
const B = 1;
const START = 9;
const UP = 12;
const DOWN = 13;
const LEFT = 14;
const RIGHT = 15;
const KEY = 'open-bonk/save';

/** Puts a save in place as an earlier visit would have left it, without repeating it on reload. */
async function returning(page: Page, save: object | string): Promise<void> {
  const text = typeof save === 'string' ? save : JSON.stringify({ version: 1, ...save });
  await page.addInitScript(
    ([key, value]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', 'yes');
      localStorage.setItem(key, value);
      localStorage.setItem('another-game', 'untouched');
    },
    [KEY, text],
  );
}

test('a new player earns Sardines, extra ones for a Challenge, and finds them after a reload', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('?seed=3&speed=20');
  await page.getByRole('button', { name: /^Challenges/ }).click();
  await page.getByRole('button', { name: /Rat Convention: Off/ }).click();
  await expect(page.getByRole('button', { name: /Rat Convention: On/ })).toBeFocused();
  await expect(page.getByRole('status')).toContainText('+50% Sardines');
  await page.keyboard.press('Backspace');
  await startSolo(page);
  expect((await until(page, (s) => s.screen === 'playing')).run!.modifiers).toEqual(['crowded']);

  const ended = await untilResult(page, () => page.keyboard.press('Enter'));
  const base = Math.floor(ended.run!.time / 30);
  const total = base + Math.floor(base / 2);
  expect(total).toBeGreaterThan(0);
  await expect(page.getByRole('dialog')).toContainText(`+${total} Sardines`);
  expect(ended.save.sardines).toBe(total);

  await page.reload();
  await expect(page.getByRole('button', { name: /^Unlocks/ })).toContainText(`${total} Sardines`);
  expect((await snapshot(page)).save.modifiers).toEqual(['crowded']);
  expect(errors).toEqual([]);
});

test('a returning player unlocks an item and a hat and starts with them, with only a controller', async ({ page }) => {
  const errors = watchErrors(page);
  await installPads(page);
  await returning(page, { sardines: 36 });
  await page.goto('?seed=3');
  await connect(page, 0);
  await tap(page, 0, DOWN);
  await expect(page.getByRole('button', { name: /^Local Co-op/ })).toBeFocused();
  await tap(page, 0, RIGHT);
  await expect(page.getByRole('button', { name: /^Nearby Co-op/ })).toBeFocused();
  await tap(page, 0, DOWN);
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
  await tap(page, 0, LEFT);
  await expect(page.getByRole('button', { name: /^Unlocks/ })).toBeFocused();
  await tap(page, 0, A);
  await expect(page.getByRole('button', { name: /^Claws/ })).toBeFocused();
  await tap(page, 0, A);
  await expect(page.getByRole('button', { name: /^Claws/ })).toContainText('Unlocked');
  // Too expensive now: nothing happens.
  await tap(page, 0, RIGHT);
  await tap(page, 0, A);
  expect((await snapshot(page)).save).toMatchObject({ sardines: 16, unlocks: ['item:claws'] });
  for (let i = 0; i < 3; i++) await tap(page, 0, DOWN);
  await page.getByRole('button', { name: /^Party Hat/ }).focus();
  await tap(page, 0, A);
  expect((await snapshot(page)).save).toMatchObject({ sardines: 1, unlocks: ['item:claws', 'hat:party'] });

  await tap(page, 0, B);
  await page.getByRole('button', { name: 'Solo Run' }).focus();
  await tap(page, 0, A);
  await page.getByRole('button', { name: /^Wallenna/ }).focus();
  await tap(page, 0, DOWN);
  await expect(page.getByRole('button', { name: /^Starts with/ })).toBeFocused();
  await tap(page, 0, A);
  await expect(page.getByRole('button', { name: /^Starts with/ })).toContainText('Claws');
  await tap(page, 0, RIGHT);
  await tap(page, 0, A);
  await expect(page.getByRole('button', { name: /^Wears/ })).toContainText('Party Hat');
  await tap(page, 0, UP);
  await expect(page.getByRole('button', { name: /^Wallenna/ })).toBeFocused();
  await tap(page, 0, A);
  const { run } = await until(page, (s) => s.screen === 'playing');
  expect(run!.players[0]).toMatchObject({ character: 'wallenna', weapons: [{ id: 'claws', level: 1 }] });

  await page.reload();
  expect((await snapshot(page)).save.loadouts[0]).toEqual({ cat: 'wallenna', item: 'claws', hat: 'party' });
  expect(errors).toEqual([]);
});

test('leaving the page during a Run still pays for it', async ({ page }) => {
  await page.goto('?seed=3&speed=20');
  await startSolo(page);
  await expect(async () => {
    const s = await snapshot(page);
    if (s.screen === 'levelup') await page.keyboard.press('Enter');
    expect(s.run!.time).toBeGreaterThan(31);
  }).toPass({ timeout: 60_000, intervals: [100] });
  // Nothing has been paid yet, so only leaving can do it.
  expect(await snapshot(page)).toMatchObject({ save: { sardines: 0 } });
  expect((await snapshot(page)).screen).not.toBe('result');
  await page.reload();
  expect((await snapshot(page)).save.sardines).toBeGreaterThan(0);
});

test('Challenges chosen in another tab never sneak into the Run about to start here', async ({ page, context }) => {
  await page.goto('?seed=3');
  await page.getByRole('button', { name: /Solo Run/ }).click();
  const other = await context.newPage();
  await other.goto('?seed=3');
  await other.getByRole('button', { name: /Challenges/ }).click();
  await other.getByRole('button', { name: /Leg Day/ }).click();
  await other.close();
  await page.bringToFront();
  await page.getByRole('button', { name: /Taiga/ }).click();
  expect((await snapshot(page)).run!.modifiers).toEqual([]);
});

test('co-op: Esc leaves the lobby even after the keyboard joined', async ({ page }) => {
  await page.goto('?seed=3');
  await page.getByRole('button', { name: /Local Co-op/ }).click();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Player 1')).toContainText('Keyboard and mouse');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Solo Run' })).toBeVisible();
});

test('co-op: each player dresses their own cat from their own device', async ({ page }) => {
  await installPads(page);
  await returning(page, { unlocks: ['item:hairball', 'hat:crown'] });
  await page.goto('?seed=3');
  await connect(page, 0);
  await connect(page, 1);
  await page.getByRole('button', { name: /Local Co-op/ }).click();
  await tap(page, 0, A);
  await tap(page, 1, A);
  await tap(page, 0, DOWN);
  await tap(page, 0, RIGHT);
  await tap(page, 1, DOWN);
  await tap(page, 1, DOWN);
  await tap(page, 1, RIGHT);
  await expect(page.getByLabel('Player 1')).toContainText('Hairball');
  await expect(page.getByLabel('Player 2')).toContainText('Tiny Crown');
  await tap(page, 1, A);
  const { save, run } = await until(page, (s) => s.screen === 'playing');
  expect(run!.players.map((p) => p.weapons[0].id)).toEqual(['hairball', 'jabs']);
  expect(save.loadouts).toEqual([
    { cat: 'taiga', item: 'hairball', hat: null },
    { cat: 'kobe', item: null, hat: 'crown' },
  ]);
});

test('Settings change the game from a paused Run and survive a reload', async ({ page }) => {
  await installPads(page);
  await page.goto('?seed=3');
  await connect(page, 0);
  await startSolo(page);
  await until(page, (s) => s.run!.time > 0.2);
  /** How far the camera turns while a key is held for a while. */
  const turn = async () => {
    const before = await snapshot(page);
    await page.keyboard.down('KeyE');
    await until(page, (s) => s.run!.time > before.run!.time + 1);
    await page.keyboard.up('KeyE');
    const after = await snapshot(page);
    return (before.views[0].yaw - after.views[0].yaw) / (after.run!.time - before.run!.time);
  };
  const slow = await turn();
  await tap(page, 0, A);
  await tap(page, 0, START);
  await until(page, (s) => s.screen === 'paused');
  await tap(page, 0, DOWN);
  await tap(page, 0, A);
  await expect(page.getByRole('button', { name: /^Camera assist: On/ })).toBeFocused();
  await tap(page, 0, A);
  await tap(page, 0, DOWN);
  await tap(page, 0, A);
  await tap(page, 0, A);
  await expect(page.getByRole('button', { name: /^Camera speed: Very fast/ })).toBeFocused();
  await page.getByRole('button', { name: /^Large text: Off/ }).click();
  // Back returns to the pause first, and only then to the Run.
  await tap(page, 0, B);
  await expect(page.getByRole('button', { name: 'Settings' })).toBeFocused();
  await tap(page, 0, B);
  await until(page, (s) => s.screen === 'playing');
  expect(await turn()).toBeGreaterThan(slow * 1.7);

  await page.reload();
  await page.getByRole('button', { name: /^Settings/ }).click();
  for (const name of [/^Camera assist: Off/, /^Camera speed: Very fast/, /^Large text: On/, /^Calm effects: Off/]) {
    await expect(page.getByRole('button', { name })).toBeVisible();
  }
});

test('a damaged save is announced, copied and does not cost the healthy part', async ({ page }) => {
  const errors = watchErrors(page);
  await returning(page, { sardines: 44, settings: { cameraSpeed: 'quick' } });
  await page.goto('?seed=3');
  await expect(page.getByRole('alert')).toContainText('damaged');
  await expect(page.getByRole('button', { name: /^Unlocks/ })).toContainText('44 Sardines');
  const stored = await page.evaluate(() => ({ ...localStorage }) as Record<string, string>);
  expect(stored['another-game']).toBe('untouched');
  expect(Object.entries(stored).find(([key]) => key.startsWith('open-bonk/save.broken-'))![1]).toContain('quick');
  await startSolo(page);
  await until(page, (s) => s.screen === 'playing');
  expect(errors).toEqual([]);
});

test('the game can be played where storage is blocked', async ({ page }) => {
  const errors = watchErrors(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
  });
  await page.goto('?seed=3');
  await expect(page.getByRole('alert')).toContainText('not letting the game save');
  await startSolo(page, 'Kobe');
  expect((await until(page, (s) => s.screen === 'playing')).run!.players[0].character).toBe('kobe');
  expect(errors).toEqual([]);
});
