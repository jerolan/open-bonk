import { expect, test, type Page } from '@playwright/test';
import { startShared, twoDevices, pair, press, closeDevices } from './nearby.ts';
import { snapshot, until, untilResult, type Snapshot } from './helpers.ts';
import { connect, installPads } from './pads.ts';

closeDevices();

const both = (pages: Page[], check: (s: Snapshot) => boolean) => Promise.all(pages.map((page) => until(page, check)));

/** What two players must agree on while the Run stands still. */
const shared = ({ run }: Snapshot) => {
  const { phase, time, xp, level, kills, currency, offers, modifiers, crowd, players } = run!;
  return { phase, time, xp, level, kills, currency, offers, modifiers, crowd, builds: players.map(({ character, weapons, passives, loot, downed }) => ({ character, weapons, passives, loot, downed })) };
};
const upgrades = (s: Snapshot, player: number) => {
  const { weapons, passives } = s.run!.players[player];
  return weapons.reduce((n, w) => n + w.level, 0) + Object.values(passives).reduce((a, b) => a + b, 0);
};

/** Takes the first card for this device's own player whenever there is a choice, until told to stop. */
const chooseAlways = (page: Page, seat: number) =>
  page.evaluate((seat) => {
    setInterval(() => document.querySelector<HTMLButtonElement>(`[data-pick="${seat}:0"]:not(:disabled)`)?.click(), 250);
  }, seat);

type Moments = { downed: number; helped: number; revivedHp: number };
/** Remembers what this device showed of a player's fall and revival; at this speed they pass between two looks. */
const remember = (page: Page, player: number) =>
  page.evaluate((player) => {
    const w = window as unknown as { openBonk: { snapshot(): Snapshot }; moments: Moments };
    const moments = (w.moments = { downed: 0, helped: 0, revivedHp: 0 });
    const look = () => {
      requestAnimationFrame(look);
      const p = w.openBonk.snapshot().run?.players[player];
      if (!p) return;
      if (p.downed) moments.downed++;
      if (p.downed) moments.helped = Math.max(moments.helped, p.revival);
      else if (moments.downed) moments.revivedHp ||= p.hp;
    };
    look();
  }, player);
const moments = (page: Page) => page.evaluate(() => (window as unknown as { moments: Moments }).moments);

/** Circles the partner at a distance, and stays close to one who is Downed. */
const guard = (page: Page) =>
  page.evaluate(() => {
    const { openBonk, fakePads } = window as unknown as { openBonk: { snapshot(): Snapshot }; fakePads: { set(i: number, s: { axes: number[] }): void } };
    const steer = () => {
      requestAnimationFrame(steer);
      const { run, views } = openBonk.snapshot();
      if (!run) return;
      const [me, partner] = run.players;
      const reach = partner.downed ? 1.5 : 14;
      const around = Math.atan2(me.x - partner.x, me.z - partner.z) + Math.min(1.2, 1.8 / reach);
      const angle = Math.atan2(partner.x + Math.sin(around) * reach - me.x, partner.z + Math.cos(around) * reach - me.z) - views[0].yaw;
      fakePads.set(0, { axes: [-Math.sin(angle), -Math.cos(angle), 0, 0] });
    };
    steer();
  });

test('two devices level up together, one choice each', async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, guest, errors } = await twoDevices(browser, './?seed=3&speed=4');
  const pages = [host, guest];
  await pair(host, guest);
  await startShared(host, guest);

  const offered = await both(pages, (s) => s.screen === 'levelup');
  expect(shared(offered[1])).toEqual(shared(offered[0]));
  // Each device offers cards to its own player only.
  for (const [i, page] of pages.entries()) {
    await expect(page.getByRole('dialog', { name: `Level-up, player ${i + 1}` }).getByRole('button')).toHaveCount(3);
    await expect(page.getByRole('dialog')).toHaveCount(1);
  }

  // The Guest chooses, and mashes on. That takes nothing else and decides nothing for the Host.
  await guest.keyboard.down('w');
  await expect(async () => {
    await guest.locator('[data-pick="1:1"]').click({ timeout: 500 });
    expect((await snapshot(guest)).run!.offers[1].picked).toBe(1);
  }).toPass({ intervals: [200] });
  await guest.evaluate(() => document.querySelectorAll<HTMLElement>('[data-pick]').forEach((card) => card.click()));
  for (const key of ['Enter', 'Enter', 'ArrowDown', 'Enter']) await guest.keyboard.press(key);
  await expect(guest.getByRole('status').filter({ hasText: 'Waiting for your partner' })).toBeVisible();
  await expect(host.getByRole('status').filter({ hasText: 'Your partner is waiting' })).toBeVisible();
  const half = await both(pages, (s) => s.run!.offers[1]?.picked === 1);
  expect(half[0].run!.offers.map((o) => o.picked)).toEqual([-1, 1]);
  expect(half[0].run!.time).toBe(offered[0].run!.time);
  await guest.keyboard.up('w');

  await host.locator('[data-pick="0:0"]').click();
  const after = await both(pages, (s) => s.screen === 'playing' && s.run!.time > offered[0].run!.time);
  for (const s of after) {
    expect([s.run!.level, upgrades(s, 0), upgrades(s, 1)]).toEqual([2, 2, 2]);
    for (const player of [0, 1]) {
      const { id, level } = offered[0].run!.offers[player].options[player];
      const { weapons, passives } = s.run!.players[player];
      expect(weapons.find((w) => w.id === id)?.level ?? passives[id as keyof typeof passives]).toBe(level);
    }
  }
  expect(errors.flat()).toEqual([]);
});

test('one player gets the other back up, and both devices show it', async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, guest, errors } = await twoDevices(browser, './?seed=3&speed=4');
  const pages = [host, guest];
  await installPads(host);
  await host.reload();
  await connect(host, 0);
  await pair(host, guest);
  // Fast, strong enemies bring the idle Guest down early, while the Host can still get through.
  for (const name of [/^Espresso Spill/, /^Leg Day/]) await press(host, name);
  await until(guest, (s) => s.nearby.lobby!.modifiers.length === 2);
  // The Guest stands still until Downed. The Host keeps away from trouble, then comes back for them.
  await Promise.all(pages.map((page) => remember(page, 1)));
  await chooseAlways(host, 0);
  await chooseAlways(guest, 1);
  await guard(host);
  await startShared(host, guest);
  for (const page of pages) {
    await expect.poll(async () => (await moments(page)).revivedHp, { timeout: 120_000, intervals: [100] }).toBeGreaterThan(0);
    expect((await moments(page)).helped).toBeGreaterThan(0.5);
  }
  expect(errors.flat()).toEqual([]);
});

test('the Challenges of the Host count for both, and the Run ends when both are Downed', async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, guest, errors } = await twoDevices(browser, './?seed=23&speed=20');
  const pages = [host, guest];
  await pair(host, guest);
  await press(host, /^Rat Convention/);
  await until(guest, (s) => s.nearby.lobby!.modifiers.length === 1);
  await startShared(host, guest);
  await both(pages, (s) => s.run!.time > 0.1);
  await chooseAlways(host, 0);
  await chooseAlways(guest, 1);
  const ended = await Promise.all(pages.map((page) => untilResult(page, async () => {})));
  expect(shared(ended[1])).toEqual(shared(ended[0]));
  expect(shared(ended[0])).toMatchObject({ phase: 'defeat', builds: [{ downed: true }, { downed: true }] });
  expect(ended[0].run!.modifiers).toHaveLength(1);
  for (const page of pages) await expect(page.getByRole('dialog', { name: 'Defeat' })).toBeVisible();
  expect(errors.flat()).toEqual([]);
});
