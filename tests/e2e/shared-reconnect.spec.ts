import { expect, test, type Page } from '@playwright/test';
import { until, type Snapshot } from './helpers.ts';
import { answer, closeDevices, copyCode, device, pair, pasteCode, press, sayReady, snapshot, startShared, twoDevices } from './nearby.ts';

closeDevices();

const both = (pages: Page[], check: (s: Snapshot) => boolean, timeout?: number) => Promise.all(pages.map((p) => until(p, check, timeout)));
const builds = (s: Snapshot) => s.run!.players.map(({ character, weapons, passives, loot }) => ({ character, weapons, passives, loot }));

type Wires = { peers: RTCDataChannel[]; mute: boolean };
/** Lets a test cut or silence the real connections of a page. */
async function holdWires(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Wires;
    w.peers = [];
    const create = RTCPeerConnection.prototype.createDataChannel;
    RTCPeerConnection.prototype.createDataChannel = function (...args) {
      const channel = create.apply(this, args);
      w.peers.push(channel);
      const { send } = channel;
      channel.send = (data: never) => void (w.mute || send.call(channel, data));
      return channel;
    };
  });
  await page.reload();
}
const cut = (page: Page) => page.evaluate(() => (window as unknown as Wires).peers.forEach((c) => c.close()));
const mute = (page: Page, on: boolean) => page.evaluate((on) => void ((window as unknown as Wires).mute = on), on);

/** Both devices wait for each other. The Host shows a new invite, and the Guest answers it. */
async function pairAgain(host: Page, guest: Page): Promise<void> {
  await until(host, (s) => s.nearby.phase === 'waiting');
  await until(guest, (s) => s.nearby.mending);
  await pasteCode(guest, await copyCode(host));
  await until(guest, (s) => s.nearby.phase === 'waiting');
  await pasteCode(host, await copyCode(guest));
  await both([host, guest], (s) => s.nearby.phase === 'open' && !s.nearby.mending && s.screen === 'paused', 30_000);
}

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
  expect((await snapshot(guest)).run!.time).toBe(run!.time);
  for (const page of pages) await sayReady(page);
  await both(pages, (s) => s.screen === 'playing' && s.run!.time > run!.time);
  expect(errors.flat()).toEqual([]);
});

test('a reloaded Guest returns to the same Level-up, and nobody else can take the place', async ({ browser }) => {
  test.setTimeout(180_000);
  const { host, guest, errors } = await twoDevices(browser, './?seed=3&speed=4');
  const pages = [host, guest];
  await pair(host, guest);
  await press(guest, 'Next cat');
  await until(host, (s) => s.nearby.lobby!.theirs!.loadout.cat !== 'taiga');
  await startShared(host, guest);
  const [offered] = await both(pages, (s) => s.screen === 'levelup');
  await guest.reload();
  await until(host, (s) => s.nearby.mending && s.nearby.phase === 'waiting');

  // A stranger answers the new invite first.
  const stranger = await device(browser);
  await pasteCode(host, await answer(stranger, await copyCode(host)));
  await expect(stranger.getByRole('alert')).toContainText('nobody else can join');
  await expect(host.getByRole('alert')).toContainText('not the Guest of this Run');
  await until(host, (s) => s.nearby.mending && s.nearby.phase === 'waiting');
  expect((await snapshot(stranger)).run).toBeUndefined();

  await pasteCode(host, await answer(guest, await copyCode(host)));
  const back = await both(pages, (s) => s.screen === 'paused' && !!s.run && s.nearby.phase === 'open', 30_000);
  expect(back[1].nearby.run!.seat).toBe(1);
  for (const page of pages) await sayReadyForCards(page);
  for (const s of await both(pages, (s) => s.screen === 'levelup' && s.run!.offers.length === 2)) {
    expect(s.run!.offers).toEqual(offered.run!.offers);
    expect(s.run!.time).toBe(offered.run!.time);
    expect(builds(s)).toEqual(builds(offered));
  }
  for (const [i, page] of pages.entries())
    await expect(async () => {
      await page.locator(`[data-pick="${i}:0"]`).click({ timeout: 500 });
      expect((await snapshot(page)).run!.offers[i]?.picked ?? 0).toBe(0);
    }).toPass({ intervals: [200] });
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
  await until(host, (s) => s.nearby.mending);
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
