import { expect, type Page } from '@playwright/test';
import type { Lab } from '../../lab/main.ts';

export type LabSnapshot = ReturnType<Lab['snapshot']>;

export const snapshot = (page: Page): Promise<LabSnapshot> =>
  page.evaluate(() => (window as unknown as { openBonkLab: Lab }).openBonkLab.snapshot());

export async function until(page: Page, check: (s: LabSnapshot) => boolean, timeout = 60_000): Promise<LabSnapshot> {
  let last: LabSnapshot | undefined;
  await expect
    .poll(async () => check((last = await snapshot(page))), { timeout, intervals: [100] })
    .toBe(true);
  return last!;
}

/** The field where a parameter is typed. */
export const parameter = (page: Page, name: string) => page.getByRole('textbox', { name: new RegExp(`^${name}`) });

/** Stands still and takes the highlighted Upgrade whenever one is offered. */
export function playUntil(page: Page, check: (s: LabSnapshot) => boolean, timeout = 90_000): Promise<LabSnapshot> {
  let pressing = false;
  return until(
    page,
    (s) => {
      if (s.screen === 'levelup' && !pressing) {
        pressing = true;
        void page.keyboard.press('Enter', { delay: 50 }).finally(() => (pressing = false));
      }
      return check(s);
    },
    timeout,
  );
}
