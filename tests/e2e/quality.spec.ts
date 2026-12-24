import { expect, test } from '@playwright/test';
import { startSolo, until, watchErrors, type Snapshot } from './helpers.ts';

test('graphics quality changes the picture, survives a reload and never changes the Run', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('?seed=3&speed=4');
  const graphics = page.getByRole('button', { name: /^Graphics/ });

  /** The same Run without any input, up to its first Level-up. */
  const untilLevelUp = async (): Promise<Snapshot> => {
    await startSolo(page);
    return until(page, (s) => s.screen === 'levelup');
  };
  await page.getByRole('button', { name: /^Settings/ }).click();
  await expect(graphics).toContainText('Auto');
  await graphics.click();
  await expect(graphics).toContainText('High');
  await page.getByRole('button', { name: 'Back' }).click();
  const high = await untilLevelUp();

  await page.reload();
  await page.getByRole('button', { name: /^Settings/ }).click();
  await expect(graphics).toContainText('High');
  await graphics.click();
  await expect(graphics).toContainText('Low');
  await page.getByRole('button', { name: 'Back' }).click();
  const low = await untilLevelUp();

  expect(high.detail).toBe(0);
  expect(low.canvas[1]).toBeLessThan(high.canvas[1] * 0.7);
  expect(low.canvas[0] / low.canvas[1]).toBeCloseTo(high.canvas[0] / high.canvas[1], 1);
  expect(low.run!.kills).toBeGreaterThan(0);
  expect(low.run).toEqual(high.run);
  expect(errors).toEqual([]);
});
