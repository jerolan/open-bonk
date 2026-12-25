import { expect, test, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from '@playwright/test';
import { snapshot, until, watchErrors } from './helpers.ts';

const open: BrowserContext[] = [];
/** Call once per file: devices left running would slow down every later test. */
export const closeDevices = () => test.afterEach(async () => void (await Promise.all(open.splice(0).map((c) => c.close()))));

/** Another device: its own storage, its own page. */
export async function device(browser: Browser, url = './', options: BrowserContextOptions = {}): Promise<Page> {
  const context = await browser.newContext({ baseURL: process.env.GAME_URL ?? 'http://127.0.0.1:4173/open-bonk/', viewport: { width: 844, height: 390 }, ...options });
  open.push(context);
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

export async function twoDevices(browser: Browser, url?: string, options?: BrowserContextOptions) {
  const [host, guest] = [await device(browser, url, options), await device(browser, url, options)];
  return { host, guest, errors: [watchErrors(host), watchErrors(guest)] };
}

export const press = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).click();

/** Copies the code on screen the way a player does, without the shared system clipboard. */
export async function copyCode(page: Page): Promise<string> {
  await page.evaluate(() => {
    const w = window as unknown as { copied: string };
    w.copied = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (t: string) => void (w.copied = t) } });
  });
  await page.locator('[data-action="copy"]').click();
  return page.evaluate(() => (window as unknown as { copied: string }).copied);
}

export async function pasteCode(page: Page, text: string): Promise<void> {
  await page.getByRole('textbox').fill(text);
  await press(page, 'Paste');
}

export async function createLobby(host: Page): Promise<string> {
  await press(host, /^Nearby Co-op/);
  await press(host, /^Create a Lobby/);
  await until(host, (s) => s.nearby.phase === 'waiting');
  return copyCode(host);
}

export async function answer(guest: Page, invite: string): Promise<string> {
  await press(guest, /^Nearby Co-op/);
  await press(guest, /^Join a Lobby/);
  await pasteCode(guest, invite);
  await until(guest, (s) => s.nearby.phase === 'waiting');
  return copyCode(guest);
}

/** Pairs both devices with copied codes, up to the shared Lobby. */
export async function pair(host: Page, guest: Page): Promise<void> {
  const reply = await answer(guest, await createLobby(host));
  await pasteCode(host, reply);
  for (const page of [host, guest]) await until(page, (s) => !!s.nearby.lobby?.theirs, 30_000);
}

/** From the shared Lobby into a Run on both devices. */
export async function startShared(host: Page, guest: Page, how: 'click' | 'tap' = 'click'): Promise<void> {
  for (const page of [guest, host]) await page.getByRole('button', { name: 'Ready', exact: true })[how]();
  await host.locator('[data-action="start"]')[how]();
  for (const page of [host, guest]) await until(page, (s) => !!s.run);
}

/** Agrees to go on with a waiting Run. The pause ignores presses for a moment, so this presses until one counts. */
export async function sayReady(page: Page, how: 'click' | 'tap' = 'click'): Promise<void> {
  await expect(async () => {
    const { nearby, screen } = await snapshot(page);
    if (screen === 'playing' || nearby.run!.ready[nearby.run!.seat]) return;
    await page.getByRole('button', { name: 'Ready', exact: true })[how]({ timeout: 1000 });
    throw new Error('not yet');
  }).toPass({ intervals: [200], timeout: 15_000 });
}

/** Takes one card. A new Level-up ignores presses for a moment, and only the Host's answer counts. */
export async function takeCard(page: Page, seat: number, card: number): Promise<void> {
  await expect(async () => {
    const { run, screen } = await snapshot(page);
    if (screen === 'playing' || run!.offers[seat]?.picked === card) return;
    const button = page.locator(`[data-pick="${seat}:${card}"]`);
    if (await button.isEnabled({ timeout: 500 })) await button.click({ timeout: 500 });
    throw new Error('not yet');
  }).toPass({ intervals: [200], timeout: 15_000 });
}

/** Takes the first card for this device's own player whenever there is a choice, until told to stop. */
export const chooseAlways = (page: Page, seat: number) =>
  page.evaluate((seat) => {
    setInterval(() => document.querySelector<HTMLButtonElement>(`[data-pick="${seat}:0"]:not(:disabled)`)?.click(), 250);
  }, seat);

type Wires = { peers: RTCDataChannel[]; mute: boolean; said: string[]; pictures: number; locks: number };
/** Lets a test cut, silence or listen to the real connections of a page, and count what keeps its screen on. */
export async function holdWires(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Wires;
    Object.assign(w, { peers: [], said: [], pictures: 0, locks: 0 });
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        async request() {
          w.locks++;
          const lock = { released: false, release: async () => void (lock.released || ((lock.released = true), w.locks--)) };
          return lock;
        },
      },
    });
    const create = RTCPeerConnection.prototype.createDataChannel;
    RTCPeerConnection.prototype.createDataChannel = function (...args) {
      const channel = create.apply(this, args);
      w.peers.push(channel);
      channel.addEventListener('message', ({ data }) => (w.pictures += +(typeof data !== 'string')));
      const { send } = channel;
      channel.send = (data: never) => {
        if (typeof data === 'string') w.said.push(data);
        if (!w.mute) send.call(channel, data);
      };
      return channel;
    };
  });
  await page.reload();
}
export const cut = (page: Page) => page.evaluate(() => (window as unknown as Wires).peers.forEach((c) => c.close()));
/** What went over the connections of this page, and how many locks keep its screen on. */
export const wires = (page: Page) =>
  page.evaluate(() => {
    const { said, pictures, locks } = window as unknown as Wires;
    return { said, pictures, locks };
  });
export const mute = (page: Page, on: boolean) => page.evaluate((on) => void ((window as unknown as Wires).mute = on), on);

/** Both devices wait for each other. The Host shows a new invite, and the Guest answers it. */
export async function pairAgain(host: Page, guest: Page): Promise<void> {
  await until(host, (s) => s.nearby.phase === 'waiting');
  await until(guest, (s) => s.nearby.mending);
  await pasteCode(guest, await copyCode(host));
  await until(guest, (s) => s.nearby.phase === 'waiting');
  await pasteCode(host, await copyCode(guest));
  for (const page of [host, guest]) await until(page, (s) => s.nearby.phase === 'open' && !s.nearby.mending && s.screen === 'paused', 30_000);
}

export { snapshot };
