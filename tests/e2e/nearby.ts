import { test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { snapshot, until, watchErrors } from './helpers.ts';

const open: BrowserContext[] = [];
/** Call once per file: devices left running would slow down every later test. */
export const closeDevices = () => test.afterEach(async () => void (await Promise.all(open.splice(0).map((c) => c.close()))));

/** Another device: its own storage, its own page. */
export async function device(browser: Browser, url = './'): Promise<Page> {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4173/open-bonk/', viewport: { width: 844, height: 390 } });
  open.push(context);
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

export async function twoDevices(browser: Browser, url?: string) {
  const [host, guest] = [await device(browser, url), await device(browser, url)];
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

export { snapshot };
