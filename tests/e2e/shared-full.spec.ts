import fs from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { until, type Snapshot } from './helpers.ts';
import { closeDevices, cut, holdWires, pair, pairAgain, sayReady, snapshot, startShared, twoDevices } from './nearby.ts';
import { connect, installPads } from './pads.ts';
import { LANDMARKS } from '../../src/sim/world.ts';

/**
 * A whole natural Run on two devices, boss included. It takes 20 minutes at normal speed,
 * so it only runs when asked for:
 *
 *   FULL_RUN=1 GAME_URL=https://jerolan.github.io/open-bonk/ npx playwright test shared-full
 *
 * SPEED makes it shorter, but then its frame times say nothing about real play.
 */
test.skip(!process.env.FULL_RUN, 'only on request');
closeDevices();

const seed = Number(process.env.SEED ?? 3);
const speed = Number(process.env.SPEED ?? 1);
const both = (pages: Page[], check: (s: Snapshot) => boolean, timeout?: number) => Promise.all(pages.map((p) => until(p, check, timeout)));
const stored = (page: Page) => page.evaluate(() => (JSON.parse(localStorage.getItem('open-bonk/save')!) as Snapshot['save']).sardines);

type Seen = { downs: number[]; revives: number[]; mostEnemies: number; purchases: number };
type Bot = { openBonk: { snapshot(): Snapshot }; fakePads: { set(i: number, s: object): void }; seen: Seen };

/** Plays one seat with a synthetic controller: circles, dodges, buys Chests and helps a Downed partner. */
const playAlone = (page: Page, seat: number) =>
  page.evaluate(({ seat, places }) => {
    const w = window as unknown as Bot;
    const best = ['fortune', 'meteors', 'tornado', 'catnip', 'post', 'tuna', 'amulet', 'bell', 'paws', 'slam', 'claws', 'springs', 'zoomies', 'yarn', 'jabs', 'hairball', 'whiskers', 'copycat', 'hiss', 'snack', 'boo', 'shiny'];
    const rank = (id: string) => (best.indexOf(id) + best.length + 1) % (best.length + 1);
    const seen = (w.seen = { downs: [0, 0], revives: [0, 0], mostEnemies: 0, purchases: 0 });
    const was = [false, false];
    let beat = 0;
    let last = { x: 0, z: 0 };
    let aside = 0;
    setInterval(() => {
      const { run, views, screen } = w.openBonk.snapshot();
      if (!run) return;
      run.players.forEach((p, i) => {
        if (p.downed && !was[i]) seen.downs[i]++;
        if (!p.downed && was[i]) seen.revives[i]++;
        was[i] = p.downed;
      });
      seen.mostEnemies = Math.max(seen.mostEnemies, run.enemies);
      seen.purchases = run.purchases;
      if (screen === 'levelup') {
        const offer = run.offers[seat];
        if (!offer || offer.picked >= 0) return;
        const ranks = offer.options.map((o) => rank(o.id));
        return document.querySelector<HTMLButtonElement>(`[data-pick="${seat}:${ranks.indexOf(Math.min(...ranks))}"]:not(:disabled)`)?.click();
      }
      if (screen !== 'playing') return;
      const me = run.players[seat];
      const partner = run.players[1 - seat];
      const far = (p: { x: number; z: number }) => Math.hypot(p.x - me.x, p.z - me.z);
      const price = 70 + 35 * run.purchases + 24 * run.purchases ** 2;
      const chest = run.discoveries.filter((d) => d.chest && !d.done && far(d) < 30 && run.currency >= price + (d.chest === 'Legendary Chest' ? 25 : 0)).sort((a, b) => far(a) - far(b))[0];
      const angle = Math.atan2(me.z, me.x) + 0.42;
      const reach = run.time < 130 ? 4 : 9 + 2 * Math.sin(run.time / 9);
      // With money for a Chest but none in sight, it goes looking for one.
      const scout = !chest && run.currency >= price && places[Math.floor(run.time / 15) % places.length];
      const goal = partner.downed ? partner : chest || scout || { x: reach * Math.cos(angle), z: reach * Math.sin(angle) };
      // Against a tree it steps aside for a moment.
      if (far(last) < 0.05 && far(goal) > 2.5) aside = 5;
      last = { x: me.x, z: me.z };
      const turn = Math.atan2(goal.x - me.x, goal.z - me.z) - views[0].yaw + (aside-- > 0 ? 1.2 : 0);
      const push = Math.min(1, 0.2 + far(goal) / 2);
      // Buttons only count when they go down, so they alternate.
      const press = ++beat % 2 ? [...(partner.downed ? [] : [2]), ...(chest && far(chest) < 2.5 ? [3] : [])] : [];
      w.fakePads.set(0, { axes: [-Math.sin(turn) * push, -Math.cos(turn) * push, 0, 0], buttons: press });
    }, 100);
  }, { seat, places: LANDMARKS.slice(1).map(({ x, z }) => ({ x, z })) });

test('a whole Run on two devices: Upgrades, Chests, a break, the boss, Endless Mode, and another Run', async ({ browser }) => {
  test.setTimeout(45 * 60_000);
  const { host, guest, errors } = await twoDevices(browser, `./?seed=${seed}&speed=${speed}&report`);
  const pages = [host, guest];
  for (const page of pages) {
    await installPads(page);
    await holdWires(page);
    await connect(page, 0);
  }
  const log: Record<string, unknown> = { agents: await Promise.all(pages.map((p) => p.evaluate(() => navigator.userAgent))), speed };
  const note = async (name: string) => {
    const now = await Promise.all(pages.map(snapshot));
    log[name] = now.map(({ run, frames, nearby, detail, save }) => ({ time: run?.time, phase: run?.phase, level: run?.level, kills: run?.kills, enemies: run?.enemies, frames, detail, trip: nearby.trip, sent: nearby.sent, received: nearby.received, route: nearby.route, breaks: nearby.breaks, updates: nearby.run, sardines: save.sardines }));
    log.seen = await Promise.all(pages.map((p) => p.evaluate(() => (window as unknown as Bot).seen)));
    fs.mkdirSync('test-results', { recursive: true });
    fs.writeFileSync(`test-results/shared-full-${seed}.json`, JSON.stringify(log, null, 1));
  };
  await pair(host, guest);
  await startShared(host, guest);
  for (const [seat, page] of pages.entries()) await playAlone(page, seat);

  // The connection breaks in the middle of play. The same two pair again and go on.
  await both(pages, (s) => s.run!.time > 90, 10 * 60_000);
  await cut(host);
  const [held] = await both(pages, (s) => s.nearby.mending && s.screen === 'paused');
  await pairAgain(host, guest);
  for (const page of pages) await sayReady(page);
  expect((await snapshot(host)).run!.time - held.run!.time).toBeLessThan(5 * speed);

  for (const minute of [5, 10, 15, 19]) {
    await both(pages, (s) => s.run!.time > minute * 60 || s.run!.phase === 'defeat', 10 * 60_000);
    await note(`minute ${minute}`);
    for (const [i, page] of pages.entries()) await page.screenshot({ path: `test-results/shared-full-${seed}-${minute}-${i ? 'guest' : 'host'}.png` });
  }
  const won = await both(pages, (s) => s.screen === 'result', 10 * 60_000);
  await note('boss');
  for (const s of won) expect(s.run).toMatchObject({ phase: 'victory', bossesBeaten: 1, time: won[0].run!.time, kills: won[0].run!.kills, level: won[0].run!.level });
  for (const s of won) expect(s.run!.players.map((p) => [p.weapons, p.passives, p.loot])).toEqual(won[0].run!.players.map((p) => [p.weapons, p.passives, p.loot]));
  expect(won[0].run!.purchases).toBeGreaterThan(0);
  expect(won.map((s) => s.save.sardines)).toEqual(Array(2).fill(Math.floor(won[0].run!.time / 30) + 25));

  await expect(async () => {
    if ((await snapshot(host)).screen === 'result') await host.getByRole('button', { name: /^Endless/ }).click({ timeout: 500 });
    expect((await snapshot(host)).screen).not.toBe('result');
  }).toPass({ intervals: [200] });
  await both(pages, (s) => s.run!.endless && s.run!.time > won[0].run!.time + 60, 10 * 60_000);
  await note('endless');
  // Somebody went down on the way and was helped up, and both devices saw it.
  for (const seen of log.seen as Seen[]) expect(Math.max(...seen.revives)).toBeGreaterThan(0);

  // The Guest turns away and gives up. Both are paid, and start again without new codes.
  await guest.evaluate(() => window.dispatchEvent(new Event('blur')));
  const [stopped] = await both(pages, (s) => s.screen === 'paused' || s.screen === 'result');
  await expect(async () => {
    if ((await snapshot(guest)).run) await guest.getByRole('button', { name: /^(End Run|Back to the Lobby)/ }).click({ timeout: 500 });
    expect((await snapshot(guest)).run).toBeUndefined();
  }).toPass({ intervals: [200] });
  await both(pages, (s) => s.screen === 'nearby' && !s.run && s.nearby.phase === 'open');
  const total = Math.floor(stopped.run!.time / 30) + 25;
  await startShared(host, guest);
  await both(pages, (s) => s.runsStarted === 2 && s.run!.time > 1);
  for (const page of pages) expect(await stored(page)).toBe(total);
  await note('second Run');
  expect(errors.flat()).toEqual([]);
});
