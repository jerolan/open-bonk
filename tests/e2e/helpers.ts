import { expect, type Page } from '@playwright/test';
import type { Diagnostics } from '../../src/main.ts';

export type Snapshot = ReturnType<Diagnostics['snapshot']>;

export const snapshot = (page: Page): Promise<Snapshot> =>
  page.evaluate(() => (window as unknown as { openBonk: Diagnostics }).openBonk.snapshot());

/** From the title into a solo Run. */
export async function startSolo(page: Page, cat = 'Taiga'): Promise<void> {
  await page.getByRole('button', { name: 'Solo Run' }).click();
  await page.getByRole('button', { name: new RegExp(`^${cat}`) }).click();
}

export async function until(page: Page, check: (s: Snapshot) => boolean, timeout = 60_000): Promise<Snapshot> {
  let last: Snapshot | undefined;
  await expect
    .poll(async () => check((last = await snapshot(page))), { timeout, intervals: [100] })
    .toBe(true);
  return last!;
}

/** Plays to the end without moving, taking the highlighted Upgrade for whoever has not chosen. */
export async function untilResult(page: Page, confirm: (player: number) => Promise<void>, timeout = 150_000): Promise<Snapshot> {
  return until(
    page,
    (s) => {
      if (s.screen === 'levelup') s.run!.offers.forEach((o, i) => o.picked < 0 && void confirm(i).catch(() => {}));
      return s.screen === 'result';
    },
    timeout,
  );
}

/** Fails the test on any page error or missing asset. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  return errors;
}
