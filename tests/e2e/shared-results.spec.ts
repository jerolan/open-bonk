import { expect, test, type Page } from '@playwright/test';
import { until, type Snapshot } from './helpers.ts';
import { answer, chooseAlways, closeDevices, copyCode, createLobby, pair, pasteCode, sayReady, snapshot, startShared, twoDevices } from './nearby.ts';

closeDevices();

const both = (pages: Page[], check: (s: Snapshot) => boolean, timeout?: number) => Promise.all(pages.map((p) => until(p, check, timeout)));
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('open-bonk/save')!) as Snapshot['save']);

/**
 * Brings the boss after 40 seconds instead of 20 minutes, and makes it weak. Everything else
 * is the published game: only these two numbers change on the way to the browser.
 */
async function hurryBoss(page: Page): Promise<void> {
  await page.route('**/assets/*.js', async (route) => {
    const response = await route.fetch();
    let body = await response.text();
    for (const [from, to] of [['nextBoss=1200', 'nextBoss=40'], ['hp:26e3', 'hp:60']]) {
      expect(body.split(from)).toHaveLength(2);
      body = body.replace(from, to);
    }
    await route.fulfill({ response, body });
  });
}

/** What an earlier visit left on this device. */
async function returning(page: Page, save: object): Promise<void> {
  await page.evaluate((text) => localStorage.setItem('open-bonk/save', text), JSON.stringify({ version: 1, ...save }));
  await page.reload();
}

test('both win, go on into Endless Mode, and are paid once each on their own device', async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, guest, errors } = await twoDevices(browser, './?seed=3&speed=10');
  const pages = [host, guest];
  for (const page of pages) await hurryBoss(page);
  await returning(host, { sardines: 5, unlocks: ['hat:party'] });
  await returning(guest, { sardines: 200, unlocks: ['item:slam'], settings: { invertY: true } });
  await pair(host, guest);
  await startShared(host, guest);
  for (const [seat, page] of pages.entries()) await chooseAlways(page, seat);

  const won = await both(pages, (s) => s.screen === 'result', 120_000);
  const result = ({ run }: Snapshot) => ({ phase: run!.phase, time: run!.time, kills: run!.kills, level: run!.level, bosses: run!.bossesBeaten });
  expect(result(won[0])).toMatchObject({ phase: 'victory', bosses: 1 });
  expect(result(won[1])).toEqual(result(won[0]));
  // One for each half minute, and 25 for the boss.
  const earned = Math.floor(won[0].run!.time / 30) + 25;
  expect(won.map((s) => s.save.sardines)).toEqual([5 + earned, 200 + earned]);
  for (const page of pages) await expect(page.getByRole('dialog', { name: 'Victory' })).toBeVisible();
  await expect(guest.getByRole('button', { name: /^Endless/ })).toHaveCount(0);
  await expect(guest.getByText('The Host can take you both on')).toBeVisible();

  // The Guest looks at another app when the Host goes on, so the Run waits for them.
  const hide = (hidden: boolean) =>
    guest.evaluate((hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  await until(host, (s) => s.nearby.run!.paused);
  await expect(host.getByRole('dialog', { name: 'Victory' })).toBeVisible();
  await expect(async () => {
    if ((await snapshot(host)).screen === 'result') await host.getByRole('button', { name: /^Endless/ }).click({ timeout: 500 });
    expect((await snapshot(host)).screen).not.toBe('result');
  }).toPass({ intervals: [200] });
  for (const s of await both(pages, (s) => s.screen === 'paused')) expect(s.run).toMatchObject({ endless: true, time: won[0].run!.time });
  await hide(false);
  for (const page of pages) await sayReady(page);
  const later = await both(pages, (s) => s.run!.endless && s.run!.time > won[0].run!.time + 35);
  for (const s of later) expect(s.runsStarted).toBe(1);

  await guest.evaluate(() => window.dispatchEvent(new Event('blur')));
  const stopped = await both(pages, (s) => s.screen === 'paused');
  await expect(async () => {
    if ((await snapshot(guest)).run) await guest.getByRole('button', { name: /^End Run/ }).click({ timeout: 500 });
    expect((await snapshot(guest)).run).toBeUndefined();
  }).toPass({ intervals: [200] });
  await both(pages, (s) => s.screen === 'nearby' && !s.run && s.nearby.phase === 'open');
  const total = Math.floor(stopped[0].run!.time / 30) + 25;
  expect(total).toBeGreaterThan(earned);
  const saves = await Promise.all(pages.map(stored));
  expect(saves[0]).toMatchObject({ sardines: 5 + total, unlocks: ['hat:party'], settings: { invertY: false } });
  expect(saves[1]).toMatchObject({ sardines: 200 + total, unlocks: ['item:slam'], settings: { invertY: true } });

  // The next Run starts without new codes, from nothing, and pays on top.
  await startShared(host, guest);
  const fresh = await both(pages, (s) => s.runsStarted === 2 && s.run!.time > 0.2);
  for (const s of fresh) expect(s.run).toMatchObject({ endless: false, bossesBeaten: 0 });
  await both(pages, (s) => s.run!.time > 31);
  for (const [i, before] of [5 + total, 200 + total].entries()) expect((await stored(pages[i])).sardines).toBe(before + 1);
  for (const page of pages) {
    await page.reload();
    expect((await snapshot(page)).run).toBeUndefined();
  }
  expect((await snapshot(guest)).save.sardines).toBe(200 + total + 1);
  expect(errors.flat()).toEqual([]);
});

test('a Guest who comes back is not paid twice, and a Host that dies costs nobody their Sardines', async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, guest, errors } = await twoDevices(browser, './?seed=3&speed=10');
  const pages = [host, guest];
  await pair(host, guest);
  await startShared(host, guest);
  for (const [seat, page] of pages.entries()) await chooseAlways(page, seat);
  await both(pages, (s) => s.run!.time > 31);
  await guest.reload();
  await until(host, (s) => s.nearby.mending && s.nearby.phase === 'waiting');
  await pasteCode(host, await answer(guest, await copyCode(host)));
  const back = await both(pages, (s) => !!s.run && s.screen === 'paused' && s.nearby.phase === 'open' && s.run.time > 31, 30_000);
  expect(back.map((s) => s.save.sardines)).toEqual([1, 1]);
  await chooseAlways(guest, 1);
  for (const page of pages) await sayReady(page);
  await both(pages, (s) => s.run!.time > 61);

  // The whole page is gone at once, so nothing can say goodbye or save at the last moment.
  const cdp = await host.context().newCDPSession(host);
  void cdp.send('Page.crash').catch(() => {});
  const left = await until(guest, (s) => s.screen === 'paused' && !s.nearby.run!.over);
  const earned = Math.floor(left.run!.time / 30);
  expect((await stored(guest)).sardines).toBe(earned);

  // The Host opens the game again. The Run died with the page, its Sardines did not.
  const again = await host.context().newPage();
  await again.goto('./?seed=3&speed=10');
  const reopened = await snapshot(again);
  expect(reopened.run).toBeUndefined();
  expect(reopened.save.sardines).toBeGreaterThanOrEqual(2);
  const invite = await createLobby(again);
  await expect(async () => {
    const { nearby } = await snapshot(guest);
    if (!nearby.mending) await guest.getByRole('button', { name: /^Connect again/ }).click({ timeout: 500 });
    expect((await snapshot(guest)).nearby.mending).toBe(true);
  }).toPass({ intervals: [200], timeout: 40_000 });
  await pasteCode(guest, invite);
  await until(guest, (s) => s.nearby.phase === 'waiting');
  await pasteCode(again, await copyCode(guest));
  await both([again, guest], (s) => s.screen === 'nearby' && !s.run && !s.nearby.run && !!s.nearby.lobby?.theirs, 30_000);
  expect((await snapshot(guest)).save.sardines).toBe(earned);

  await startShared(again, guest);
  await both([again, guest], (s) => s.run!.time > 0.2 && s.screen === 'playing');
  expect(errors.flat()).toEqual([]);
});
