import { expect, test, type Page } from '@playwright/test';
import { Run } from '../../src/sim/run.ts';
import { closeDevices, pair, startShared, twoDevices } from './nearby.ts';
import { snapshot, until, type Snapshot } from './helpers.ts';
import { connect, hold, installPads, tap } from './pads.ts';

closeDevices();

const SEED = 19;
const Y = 3;
type Lab = { openBonk: { snapshot(): Snapshot }; fakePads: { set(i: number, s: { axes?: number[] }): void }; orders: string[]; late: (() => void)[] | null };

/** Lets the test keep snapshots back on their way in, and see the orders that go over the connection. */
const watchChannel = (page: Page) =>
  page.addInitScript(() => {
    const w = window as unknown as Lab;
    w.orders = [];
    w.late = null;
    const channel = RTCDataChannel.prototype;
    const { set } = Object.getOwnPropertyDescriptor(channel, 'onmessage')!;
    const note = (data: unknown) => typeof data === 'string' && JSON.parse(data).t === 'buy' && w.orders.push(data);
    Object.defineProperty(channel, 'onmessage', {
      set(read: (e: MessageEvent) => void) {
        set!.call(this, (e: MessageEvent) => {
          note(e.data);
          if (w.late && typeof e.data !== 'string') w.late.push(() => read(e));
          else read(e);
        });
      },
    });
    const { send } = channel;
    channel.send = function (this: RTCDataChannel, data: string) {
      note(data);
      send.call(this, data as never);
    } as typeof send;
  });
const lab = <T>(page: Page, read: (w: Lab) => T) => page.evaluate(`(${read})(window)`) as Promise<T>;

/** Circles a Chest until there is enough to spend, and then waits next to it. Takes the first Upgrade each time. */
const earnAt = (page: Page, seat: number, chest: { x: number; z: number }) =>
  page.evaluate(({ seat, chest }) => {
    const { openBonk, fakePads } = window as unknown as Lab;
    setInterval(() => document.querySelector<HTMLButtonElement>(`[data-pick="${seat}:0"]:not(:disabled)`)?.click(), 250);
    let rich = false;
    const steer = () => {
      const { run, views } = openBonk.snapshot();
      if (!run) return void requestAnimationFrame(steer);
      const me = run.players[seat];
      rich ||= run.currency >= 199;
      const distance = Math.hypot(me.x - chest.x, me.z - chest.z);
      if (rich && distance < 1) return fakePads.set(0, {});
      requestAnimationFrame(steer);
      const around = Math.atan2(me.x - chest.x, me.z - chest.z) + 0.375;
      const reach = rich ? 0 : 8;
      const angle = Math.atan2(chest.x + Math.sin(around) * reach - me.x, chest.z + Math.cos(around) * reach - me.z) - views[0].yaw;
      const speed = rich ? Math.min(1, 0.2 + distance / 7) : 1;
      fakePads.set(0, { axes: [-Math.sin(angle) * speed, -Math.cos(angle) * speed, 0, 0] });
    };
    steer();
  }, { seat, chest });

const chooseCat = async (page: Page, cat: string) => {
  await expect(async () => {
    if ((await snapshot(page)).nearby.lobby!.mine.loadout.cat !== cat) await page.getByRole('button', { name: 'Next cat' }).click();
    expect((await snapshot(page)).nearby.lobby!.mine.loadout.cat).toBe(cat);
  }).toPass({ intervals: [50] });
};

test('a Guest who still sees the old price of a Chest is refused, and buys it once at the new one', async ({ browser }) => {
  test.setTimeout(240_000);
  const { host, guest, errors } = await twoDevices(browser, `./?seed=${SEED}&speed=2`);
  const pages = [host, guest];
  for (const page of pages) {
    await installPads(page);
    await watchChannel(page);
    await page.reload();
    await connect(page, 0);
  }
  await pair(host, guest);
  for (const page of pages) await chooseCat(page, 'wallenna');
  await until(host, (s) => s.nearby.lobby!.theirs?.loadout.cat === 'wallenna');

  const rules = new Run({ seed: SEED, players: [{ character: 'wallenna' }, { character: 'wallenna' }], modifiers: [] });
  const targets = rules.discoveries.list.filter((d) => d.chest?.name === 'Random Chest').sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z)).slice(0, 2);
  await Promise.all(pages.map((page, seat) => earnAt(page, seat, targets[seat])));
  await startShared(host, guest);

  /** The shared purse and the two Chests. Every defeated enemy pays 1, so what is missing was spent. */
  const deal = ({ run }: Snapshot) => ({
    spent: run!.kills - run!.currency,
    purchases: run!.purchases,
    opened: targets.map(({ id }) => run!.discoveries.find((d) => d.id === id)?.done),
    loot: run!.players.map((p) => p.loot),
  });
  const offers = pages.map((page) => page.locator('.offer'));
  const buys = (price: number) => new RegExp(`Buy Random Chest\\s*·\\s*${price}$`);
  const release = () =>
    lab(guest, (w) => {
      const { late } = w;
      w.late = null;
      late?.forEach((read) => read());
    });
  let first: ReturnType<typeof deal>;
  await expect(async () => {
    // Both see their own Chest at 70 with enough for either price, and the next Level-up is not near.
    const { run, screen } = await snapshot(host);
    rules.level = run!.level;
    expect(screen === 'playing' && run!.currency >= 199 && run!.progress < rules.experienceNeeded / 2).toBe(true);
    for (const offer of offers) await expect(offer).toHaveText(buys(70), { timeout: 100 });
    // From here on the Guest hears nothing new, and the Host buys. Until that worked nothing is spent.
    await lab(guest, (w) => void (w.late = []));
    await tap(host, 0, Y);
    first = deal(await snapshot(host));
    if (first.purchases) return;
    await release();
    throw new Error('not yet');
  }).toPass({ timeout: 150_000, intervals: [50] });
  first = first!;
  expect(first).toMatchObject({ spent: 70, opened: [true, false] });
  // The Guest deliberately presses Buy at 70. A silence of 1.5 s would pause the Run, so nothing else happens here.
  await hold(guest, 0, { buttons: [Y] });
  await expect.poll(() => lab(host, (w) => w.orders.length), { intervals: [20] }).toBe(1);
  await release();
  await hold(guest, 0, {});

  // The news arrives. It shows the new price, and spends nothing without a new press.
  await expect(offers[1]).toHaveText(buys(129));
  await guest.screenshot({ path: 'test-results/shared-chest-new-price.png' });
  const { time } = (await snapshot(host)).run!;
  for (const page of pages) {
    const now = await until(page, (s) => s.run!.time > time + 0.1);
    expect(deal(now)).toEqual(first);
    expect(now.nearby.run!.paused).toBe(false);
  }
  expect(await lab(guest, (w) => w.orders.map((o) => JSON.parse(o).price))).toEqual([70]);

  for (let i = 0; i < 3; i++) await tap(guest, 0, Y);
  await hold(guest, 0, {});
  for (const page of pages) await until(page, (s) => s.run!.purchases === 2);
  const [mine, theirs] = await Promise.all(pages.map(async (page) => deal(await snapshot(page))));
  expect(mine).toMatchObject({ spent: 199, purchases: 2, opened: [true, true] });
  expect(theirs).toEqual(mine);
  for (const loot of mine.loot) expect(Object.values(loot).reduce((a, b) => a + b, 0)).toBe(2);
  expect(errors.flat()).toEqual([]);
});
