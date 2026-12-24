import { expect, test } from '@playwright/test';
import { snapshot, startSolo, watchErrors } from './helpers.ts';
import { connect, hold, installPads, tap } from './pads.ts';

const A = 0;

for (const seed of [11, 12]) {
  test(`a player follows the finder to a chest and gets its reward (seed ${seed})`, async ({ page }) => {
    const errors = watchErrors(page);
    await installPads(page);
    await page.goto(`?seed=${seed}`);
    await connect(page, 0);
    await startSolo(page, 'Kobe');
    const start = await snapshot(page);
    const player = start.run!.players[0];
    const target = start
      .run!.discoveries.filter((d) => d.kind === 'chest')
      .sort((a, b) => Math.hypot(a.x - player.x, a.z - player.z) - Math.hypot(b.x - player.x, b.z - player.z))[0];
    await expect(page.locator('[data-finder]')).toContainText(/\d+ m/);
    await expect
      .poll(
        async () => {
          const s = await snapshot(page);
          if (s.screen === 'levelup') await tap(page, 0, A);
          const p = s.run!.players[0];
          const angle = Math.atan2(target.x - p.x, target.z - p.z) - s.views[0].yaw;
          // Stick space: right is negative yaw, up is forward.
          await hold(page, 0, { axes: [-Math.sin(angle), -Math.cos(angle), 0, 0] });
          return s.run!.discoveries.find((d) => d.id === target.id)!.done;
        },
        { timeout: 40_000, intervals: [100] },
      )
      .toBe(true);
    await expect(page.locator('.toast').filter({ hasText: /chest/i })).toBeVisible();
    await expect(page.locator('.toast img')).not.toHaveCount(0);
    await page.screenshot({ path: `test-results/chest-${seed}.png` });
    expect(errors).toEqual([]);
  });
}
