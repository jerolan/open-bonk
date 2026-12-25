import { expect, test, type Page } from '@playwright/test';
import { until, type Snapshot } from './helpers.ts';
import { closeDevices, pair, press, sayReady, snapshot, startShared, twoDevices } from './nearby.ts';

closeDevices();

const spot = (s: Snapshot, player: number) => s.run!.players[player];
const both = (pages: Page[], check: (s: Snapshot) => boolean, timeout?: number) => Promise.all(pages.map((p) => until(p, check, timeout)));

test('two devices fight in one Run, each with their own cat and a full view', async ({ browser }) => {
  const { host, guest, errors } = await twoDevices(browser, './?seed=7');
  const pages = [host, guest];
  await pair(host, guest);
  await press(guest, 'Next cat');
  await until(host, (s) => s.nearby.lobby!.theirs!.loadout.cat !== 'taiga');
  await startShared(host, guest);
  const [h, g] = await both(pages, (s) => s.screen === 'playing' && s.run!.time > 0.2);
  expect([h.nearby.run!.seat, g.nearby.run!.seat]).toEqual([0, 1]);
  expect(g.run!.players.map((p) => p.character)).toEqual(h.run!.players.map((p) => p.character));
  expect(g.run!.seed).toBe(h.run!.seed);

  // Each device shows only its own player, over the whole width.
  for (const [i, page] of pages.entries()) {
    await expect(page.locator('#hud .view')).toHaveCount(1);
    const view = page.getByRole('region', { name: `Player ${i + 1}` });
    expect((await view.boundingBox())!.width).toBe(844);
  }

  // Both walk at the same time, in different directions, and both devices agree on it.
  await Promise.all([host.keyboard.down('w'), guest.keyboard.down('s')]);
  await both(pages, (s) => spot(h, 0).z - spot(s, 0).z > 4 && spot(s, 1).z - spot(h, 1).z > 4);
  await Promise.all([host.keyboard.up('w'), guest.keyboard.up('s')]);

  await guest.keyboard.press('Space');
  await until(host, (s) => !spot(s, 1).grounded && spot(s, 0).grounded);
  await until(host, (s) => spot(s, 1).grounded);
  await host.keyboard.press('Space');
  await until(guest, (s) => !spot(s, 0).grounded && spot(s, 1).grounded);

  // Looking around is nobody else's business.
  const looks = async () => (await Promise.all(pages.map(snapshot))).map((s) => s.views);
  const before = await looks();
  await guest.keyboard.down('ArrowLeft');
  await until(guest, (s) => Math.abs(s.views[0].yaw - before[1][0].yaw) > 0.3);
  await guest.keyboard.up('ArrowLeft');
  expect((await looks())[0]).toEqual(before[0]);

  await both(pages, (s) => s.run!.kills > 0);
  const [now, seen] = await Promise.all(pages.map(snapshot));
  expect(Math.abs(now.run!.time - seen.run!.time)).toBeLessThan(1.5);
  expect(now.nearby.run!.largest).toBeLessThan(16_000);
  expect(errors.flat()).toEqual([]);
});

test('whoever stops, both wait, and nothing pressed before comes through', async ({ browser }) => {
  const { host, guest, errors } = await twoDevices(browser, './?seed=7');
  const pages = [host, guest];
  await pair(host, guest);
  await startShared(host, guest);

  await guest.keyboard.down('w');
  await until(host, (s) => s.run!.time > 1);
  // The Guest switches to another window with the key still down.
  await guest.evaluate(() => window.dispatchEvent(new Event('blur')));
  const [paused] = await both(pages, (s) => s.screen === 'paused');
  await expect(host.getByRole('dialog', { name: 'Paused' })).toContainText('when you are both ready');
  await sayReady(host);
  await expect(guest.locator('.link')).toContainText('Your partner is ready');
  await expect(host.locator('.link')).toContainText('Waiting for your partner');
  expect((await snapshot(host)).run!.time).toBe(paused.run!.time);

  await sayReady(guest);
  await both(pages, (s) => s.screen === 'playing' && s.run!.time > paused.run!.time + 0.3);
  const after = await snapshot(host);
  expect(Math.hypot(spot(after, 1).x - spot(paused, 1).x, spot(after, 1).z - spot(paused, 1).z)).toBeLessThan(1);
  await guest.keyboard.up('w');

  // Settings are each player's own and can be changed while the Run waits.
  await host.keyboard.press('Escape');
  await both(pages, (s) => s.screen === 'paused');
  // The pause ignores presses for a moment, so this presses until one counts.
  await expect(async () => {
    await guest.getByRole('button', { name: 'Settings', exact: true }).click({ timeout: 500 });
    await expect(guest.getByRole('button', { name: /^Large text/ })).toBeVisible({ timeout: 100 });
  }).toPass({ intervals: [200], timeout: 15_000 });
  await press(guest, /^Large text/);
  await guest.keyboard.press('Escape');
  await expect(guest.getByRole('dialog', { name: 'Paused' })).toBeVisible();
  const saves = (await Promise.all(pages.map(snapshot))).map((s) => JSON.stringify(s.save.settings));
  expect(saves[0]).not.toBe(saves[1]);

  await press(guest, /^End Run/);
  const lobby = await both(pages, (s) => s.screen === 'nearby' && !s.run && s.nearby.phase === 'open');
  for (const s of lobby) expect([s.nearby.lobby!.mine.ready, s.nearby.lobby!.theirs!.ready]).toEqual([false, false]);
  // The same pair plays again without new codes.
  await startShared(host, guest);
  await both(pages, (s) => s.runsStarted === 2 && s.run!.time > 0.2);
  expect(errors.flat()).toEqual([]);
});

test('two phones play by touch, and turning one upright stops both', async ({ browser }) => {
  const { host, guest, errors } = await twoDevices(browser, './?seed=7', { hasTouch: true, isMobile: true });
  const pages = [host, guest];
  await pair(host, guest);
  await startShared(host, guest, 'tap');
  const [start] = await both(pages, (s) => s.screen === 'playing' && s.slots[0] === 'touch' && s.run!.time > 0.1);

  const push = async (page: Page, y: number) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: 260 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150, y }] });
    return cdp;
  };
  const [thumb] = await Promise.all([push(host, 200), push(guest, 320)]);
  await both(pages, (s) => spot(start, 0).z - spot(s, 0).z > 3 && spot(s, 1).z - spot(start, 1).z > 3);

  await guest.setViewportSize({ width: 390, height: 844 });
  await both(pages, (s) => s.screen === 'paused');
  await expect(guest.locator('#rotate')).toBeVisible();
  await expect(host.locator('#rotate')).toBeHidden();
  await thumb.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sayReady(host, 'tap');
  await until(host, (s) => s.nearby.run!.ready[0]);
  expect((await snapshot(host)).screen).toBe('paused');
  await guest.setViewportSize({ width: 844, height: 390 });
  await sayReady(guest, 'tap');
  await both(pages, (s) => s.screen === 'playing');
  expect(errors.flat()).toEqual([]);
});
