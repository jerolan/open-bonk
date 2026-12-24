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
  // One press at a time: overlapping ones would look like a button that is never let go.
  const pressing = new Set<number>();
  return until(
    page,
    (s) => {
      if (s.screen === 'levelup') {
        s.run!.offers.forEach((o, i) => {
          if (o.picked >= 0 || pressing.has(i)) return;
          pressing.add(i);
          void confirm(i)
            .catch(() => {})
            .finally(() => pressing.delete(i));
        });
      }
      return s.screen === 'result';
    },
    timeout,
  );
}

/** Leaves the result screen, which ignores presses for a moment, by pressing until one counts. */
export async function restart(page: Page, press: () => Promise<void>, runsStarted: number): Promise<Snapshot> {
  await expect(async () => {
    if ((await snapshot(page)).runsStarted < runsStarted) await press();
    expect((await snapshot(page)).runsStarted).toBe(runsStarted);
  }).toPass({ timeout: 30_000, intervals: [200] });
  return snapshot(page);
}

/** Fails the test on any page error or missing asset. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  return errors;
}
