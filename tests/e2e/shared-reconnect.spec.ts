import { expect, test, type Page } from '@playwright/test';
import { until, type Snapshot } from './helpers.ts';
import { answer, closeDevices, copyCode, createLobby, cut, device, holdWires, mute, pair, pairAgain, pasteCode, press, sayReady, snapshot, startShared, takeCard, twoDevices, wires } from './nearby.ts';

closeDevices();

const both = (pages: Page[], check: (s: Snapshot) => boolean, timeout?: number) => Promise.all(pages.map((p) => until(p, check, timeout)));
const builds = (s: Snapshot) => s.run!.players.map(({ character, weapons, passives, loot }) => ({ character, weapons, passives, loot }));

test('a lost connection stops both, and the same Guest pairs again and goes on', async ({ browser }) => {
  test.setTimeout(120_000);
  const { host, guest, errors } = await twoDevices(browser, './?seed=7');
  const pages = [host, guest];
  for (const page of pages) await holdWires(page);
  await pair(host, guest);
  await press(guest, 'Next cat');
  await until(host, (s) => s.nearby.lobby!.theirs!.loadout.cat !== 'taiga');
  await startShared(host, guest);
  await guest.keyboard.down('w');
  await until(host, (s) => s.run!.time > 1.5);
  await cut(host);
  const [held] = await both(pages, (s) => s.nearby.mending && s.screen === 'paused');
  expect(held.nearby.breaks).toEqual({ count: 1, last: 'lost' });
  await expect(host.getByRole('heading', { name: 'Connection lost' })).toBeVisible();
  await expect(guest.getByRole('heading', { name: 'Connection lost' })).toBeVisible();
  // Escape must not throw the Run away.
  await host.keyboard.press('Escape');

  await pairAgain(host, guest);
  await sayReady(guest);
  const waiting = await snapshot(host);
  expect([waiting.run!.time, waiting.screen]).toEqual([held.run!.time, 'paused']);
  expect(waiting.run!.players.map((p) => p.hp)).toEqual(held.run!.players.map((p) => p.hp));
  await sayReady(host);
  const after = await both(pages, (s) => s.screen === 'playing' && s.run!.time > held.run!.time + 0.3);
  // The key held since before the break moves nobody.
  const [was, is] = [held, after[0]].map((s) => s.run!.players[1]);
  expect(Math.hypot(is.x - was.x, is.z - was.z)).toBeLessThan(1);
  for (const s of after) {
    expect([s.runsStarted, s.nearby.run!.seat]).toEqual([1, s === after[0] ? 0 : 1]);
    expect(builds(s)).toEqual(builds(held));
  }
  await guest.keyboard.up('w');
  // The new connection keeps the screen on instead of the old one, not as well.
  for (const page of pages) expect((await wires(page)).locks).toBe(1);
  await guest.keyboard.press('Escape');
  await expect(async () => {
    if ((await snapshot(guest)).run) await guest.getByRole('button', { name: /^End Run/ }).click({ timeout: 500 });
    expect((await snapshot(guest)).run).toBeUndefined();
  }).toPass({ intervals: [200] });
  await press(guest, 'Leave');
  await until(guest, (s) => s.screen === 'title');
  expect((await wires(guest)).locks).toBe(0);
  expect(errors.flat()).toEqual([]);
});

test('a short silence needs no new codes, a long one offers them', async ({ browser }) => {
  test.setTimeout(120_000);
  const { host, guest, errors } = await twoDevices(browser, './?seed=7');
  const pages = [host, guest];
  for (const page of pages) await holdWires(page);
  await pair(host, guest);
  await startShared(host, guest);
  await until(guest, (s) => s.run!.time > 0.5);

  const silence = (on: boolean) => Promise.all(pages.map((page) => mute(page, on)));
  await silence(true);
  await both(pages, (s) => s.screen === 'paused');
  await both(pages, (s) => s.nearby.phase === 'quiet');
  await expect(host.getByRole('button', { name: /^Connect again/ })).toBeVisible();
  await silence(false);
  await both(pages, (s) => s.nearby.phase === 'open');
  for (const page of pages) await sayReady(page);
  const [going] = await both(pages, (s) => s.screen === 'playing');
  expect(going.nearby.breaks.count).toBe(0);

  await silence(true);
  await both(pages, (s) => s.nearby.phase === 'quiet' && s.screen === 'paused');
  const { run } = await snapshot(host);
  // Either side may give up on it. The other one hears nothing and does the same.
  await expect(async () => {
    for (const page of pages) if (!(await snapshot(page)).nearby.mending) await page.getByRole('button', { name: /^Connect again/ }).click({ timeout: 500 });
  }).toPass({ intervals: [200], timeout: 15_000 });
  await silence(false);
  await pairAgain(host, guest);
  // The Guest missed the end of the last stretch. The first snapshot over the new connection brings it.
  await until(guest, (s) => s.run!.time === run!.time);
  for (const page of pages) await sayReady(page);
  await both(pages, (s) => s.screen === 'playing' && s.run!.time > run!.time);
  expect(errors.flat()).toEqual([]);
});

test('a reloaded Guest returns to the same Level-up, and nobody else can take the place', async ({ browser }) => {
  test.setTimeout(180_000);
  const { host, guest, errors } = await twoDevices(browser, './?seed=3&speed=4');
  const pages = [host, guest];
  await holdWires(guest);
  await pair(host, guest);
  await press(guest, 'Next cat');
  await until(host, (s) => s.nearby.lobby!.theirs!.loadout.cat !== 'taiga');
  await startShared(host, guest);
  const [offered] = await both(pages, (s) => s.screen === 'levelup');
  await guest.reload();
  await until(host, (s) => s.nearby.mending && s.nearby.phase === 'waiting');

  // A stranger answers the new invite first.
  const stranger = await device(browser);
  await holdWires(stranger);
  await pasteCode(host, await answer(stranger, await copyCode(host)));
  await expect(stranger.getByRole('alert')).toContainText('nobody else can join');
  await expect(host.getByRole('alert')).toContainText('not the Guest of this Run');
  await until(host, (s) => s.nearby.mending && s.nearby.phase === 'waiting');
  expect((await snapshot(stranger)).run).toBeUndefined();
  // Not even a glimpse of the Run.
  expect((await wires(stranger)).pictures).toBe(0);

  // The Guest scans the wrong Lobby first. That Host learns nothing that would let it take the place.
  const { run, key } = await guest.evaluate(() => JSON.parse(localStorage.getItem('open-bonk/partner')!) as { run: number; key: string });
  const other = await device(browser);
  await pasteCode(other, await answer(guest, await createLobby(other)));
  await until(guest, (s) => !!s.nearby.lobby?.theirs, 30_000);
  const { said } = await wires(guest);
  expect(said.length).toBeGreaterThan(0);
  expect(said.join()).not.toContain(key);
  expect(said.join()).not.toContain(String(run));
  await press(guest, 'Leave');

  await pasteCode(host, await answer(guest, await copyCode(host)));
  const back = await both(pages, (s) => s.screen === 'paused' && !!s.run && s.nearby.phase === 'open', 30_000);
  expect(back[1].nearby.run!.seat).toBe(1);
  for (const page of pages) await sayReadyForCards(page);
  for (const s of await both(pages, (s) => s.screen === 'levelup' && s.run!.offers.length === 2)) {
    expect(s.run!.offers).toEqual(offered.run!.offers);
    expect(s.run!.time).toBe(offered.run!.time);
    expect(builds(s)).toEqual(builds(offered));
  }
  for (const [i, page] of pages.entries()) await takeCard(page, i, 0);
  await both(pages, (s) => s.screen === 'playing' && s.run!.time > offered.run!.time);
  expect(errors.flat()).toEqual([]);
});

/** Like `sayReady`, when a Level-up waits behind the pause. */
async function sayReadyForCards(page: Page): Promise<void> {
  await expect(async () => {
    const { nearby, screen } = await snapshot(page);
    if (screen === 'levelup' || nearby.run!.ready[nearby.run!.seat]) return;
    await page.getByRole('button', { name: 'Ready', exact: true }).click({ timeout: 1000 });
    throw new Error('not yet');
  }).toPass({ intervals: [200], timeout: 15_000 });
}

test('the Host can give up on the Guest, and a Guest whose Host is gone is free', async ({ browser }) => {
  const { host, guest, errors } = await twoDevices(browser, './?seed=7');
  await pair(host, guest);
  await startShared(host, guest);
  await until(guest, (s) => s.run!.time > 0.2);
  await guest.reload();
  await until(host, (s) => s.nearby.mending && s.nearby.phase === 'waiting');

  // The Guest answers and is gone again before the Host reads it, so there is nobody to reach.
  const reply = await answer(guest, await copyCode(host));
  await guest.reload();
  await pasteCode(host, reply);
  await until(host, (s) => s.nearby.phase === 'closed' && s.nearby.end === 'no_route');
  await expect(host.getByText('Put both on the same Wi-Fi')).toBeVisible();
  await press(host, /^Try again/);
  await until(host, (s) => s.nearby.mending && s.nearby.phase === 'waiting' && !!s.run);
  await press(host, 'End Run');
  await until(host, (s) => s.screen === 'title' && !s.run && !s.nearby.run);

  // The Guest still remembers the old Run, which counts for nothing in a new Lobby.
  await pair(host, guest);
  await startShared(host, guest);
  await until(guest, (s) => s.run!.time > 0.2);
  await host.reload();
  await until(guest, (s) => !s.run && !s.nearby.run);
  await expect(guest.getByRole('alert')).toContainText('The other player left');
  expect(errors.flat()).toEqual([]);
});
