import { writeFile } from 'node:fs/promises';
import { LOOT } from '../../src/sim/loot.ts';
import { expect, test, type Page } from '@playwright/test';
import { snapshot, startSolo, until, watchErrors, type Snapshot } from './helpers.ts';
import { connect, hold, installPads, tap } from './pads.ts';

const A = 0;
const Y = 3;

// Steer on rendered frames so fast-forward cannot skip the Chest between polls.
async function approach(page: Page, index: number, reach = 1) {
  await page.evaluate(({ index, reach }) => new Promise<void>((resolve) => {
    const { openBonk, fakePads } = window as unknown as {
      openBonk: { snapshot(): Snapshot };
      fakePads: { set(i: number, state: { axes?: number[] }): void };
    };
    const target = openBonk.snapshot().run!.discoveries[index];
    function steer() {
      const s = openBonk.snapshot();
      let arrived = true;
      s.run!.players.forEach((p, i) => {
        const distance = Math.hypot(target.x - p.x, target.z - p.z);
        const angle = Math.atan2(target.x - p.x, target.z - p.z) - s.views[i].yaw;
        const speed = Math.min(1, 0.2 + distance / 7);
        if (distance > reach) arrived = false;
        fakePads.set(i, distance <= reach ? {} : { axes: [-speed * Math.sin(angle), -speed * Math.cos(angle), 0, 0] });
      });
      if (arrived) resolve();
      else requestAnimationFrame(steer);
    }
    steer();
  }), { index, reach });
}

async function bothBuy(page: Page) {
  await page.evaluate(() => {
    const { fakePads } = window as unknown as { fakePads: { set(i: number, state: { buttons: number[] }): void } };
    for (const i of [0, 1]) fakePads.set(i, { buttons: [3] });
  });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  for (const i of [0, 1]) await hold(page, i, {});
}

test.use({ hasTouch: true });
for (const device of ['keyboard', 'pad', 'touch', 'coop', 'gong', 'legendary']) {
  const gong = device === 'gong';
  const legendary = device === 'legendary';
  const index = legendary ? 1 : gong ? 2 : 0;
  const seed = legendary ? 329 : gong ? 3 : device === 'pad' || device === 'coop' ? 12 : 11;
  test(`${device}: follow the finder, refuse, earn and buy a Chest (seed ${seed})`, async ({ page }) => {
    const errors = watchErrors(page);
    const coop = legendary || device === 'coop';
    if (device === 'touch') await page.setViewportSize({ width: 640, height: 320 });
    await installPads(page);
    await page.goto(`?seed=${seed}&speed=4`);
    await connect(page, 0);
    if (coop) {
      await connect(page, 1);
      await page.getByRole('button', { name: /Local Co-op/ }).click();
      await tap(page, 0, A);
      await tap(page, 1, A);
      await tap(page, 0, A);
    } else if (device === 'touch') {
      await page.getByRole('button', { name: 'Solo Run' }).tap();
      await page.getByRole('button', { name: /^Wallenna/ }).tap();
    } else await startSolo(page, 'Wallenna');
    await expect(page.locator('[data-finder]').first()).toContainText(/\d+ m/);
    await expect(page.locator('.thumb.buy')).toBeHidden();
    if (legendary) {
      await page.screenshot({ path: 'test-results/legendary-distance.png' });
      await approach(page, index, 10);
      await expect(page.locator('[data-finder]').first()).toContainText('Legendary Chest');
      await page.screenshot({ path: 'test-results/legendary-finder.png' });
    }
    await approach(page, index);
    const play = async () => {
      const s = await snapshot(page);
      if (s.screen === 'levelup') {
        for (const [i, o] of s.run!.offers.entries()) if (o.picked < 0) await tap(page, i, A);
      }
      return s;
    };
    if (gong) {
      await expect(page.locator('[data-finder]').first()).toContainText('Pack:');
      await expect.poll(async () => (await play()).run!.discoveries[index].fromGong, { timeout: 30000 }).toBe(true);
    }
    const prompt = page.locator('.offer').first();
    const select = async () => {
      if (device === 'keyboard') {
        await page.keyboard.down('q');
        await until(page, (s) => s.slots[0] === 'keyboard');
        await page.keyboard.up('q');
      }
      if (device === 'touch') {
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 360, y: 160 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 390, y: 160 }] });
        await until(page, (s) => s.slots[0] === 'touch', 3000);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await cdp.detach();
        await expect(page.locator('.thumb.buy')).toBeVisible();
      }
      await expect(prompt).toContainText(device === 'keyboard' ? 'F · Buy' : device === 'touch' ? 'Buy' : 'Y · Buy');
    };
    const buy = () => coop ? bothBuy(page) : device === 'keyboard' ? page.keyboard.press('f') :
      device === 'touch' ? page.locator('.thumb.buy').tap() : tap(page, 0, Y);
    await select();
    await expect(prompt).toContainText(legendary ? /Legendary Chest ·\s+\d+ — Need/ : gong ? /Random Chest \(better odds\) ·\s+\d+ — Need/ : /Random Chest · \d+ — Need/);
    const price = Number((await prompt.innerText()).match(/·\s+(\d+)/)![1]);
    await buy();
    await expect(prompt).toContainText('Need');
    await page.screenshot({ path: `test-results/${device}-refused.png` });
    const refused = (await snapshot(page)).run!;
    expect(refused.purchases).toBe(0);
    expect(refused.currency).toBe(refused.kills);
    await expect.poll(async () => {
      const s = await play();
      // Keep the jump demo clear of the opening XP pauses.
      return s.screen === 'playing' && s.run!.currency >= price && (!legendary || s.run!.level >= 5);
    }, { timeout: 85000, intervals: [100] }).toBe(true);
    await select();
    const ready = new RegExp(`Buy .+\\s*·\\s*${price}$`);
    await expect(page.locator('.offer:visible')).toHaveText(coop ? [ready, ready] : [ready]);
    await buy();
    await expect(page.locator('.toast.loot')).toHaveCount(coop ? 2 : 1);
    const bought = (await snapshot(page)).run!;
    for (const [i, p] of bought.players.entries()) {
      const item = LOOT.find((item) => p.loot[item.id] === 1)!;
      if (legendary) expect(item.rarity).toBe('Legendary');
      const mark = { Common: '◇', Rare: '◆', Epic: '✦', Legendary: '★' }[item.rarity];
      const toast = page.locator('.toast.loot').nth(i);
      await expect(toast.locator('b')).toHaveText(`${mark} ${item.rarity} · ${item.name} ×1`);
      await expect(toast).toContainText(item.effect);
      if (device === 'keyboard') expect(item.id).toBe('ripple');
    }
    expect(bought.phase).toBe('active');
    expect(bought.purchases).toBe(1);
    expect(bought.currency).toBe(bought.kills - price);
    expect(bought.discoveries[index].done).toBe(true);
    await expect(page.locator('.thumb.buy')).toBeHidden();
    await page.screenshot({ path: `test-results/${device}-bought.png` });
    await until(page, (s) => s.run!.time > bought.time);
    if (legendary) {
      expect(bought.players[0].loot.quill).toBe(1);
      // At 4x speed a screenshot round trip can miss the entire volley.
      const volley = await page.evaluate(async (jump) => {
        const { openBonk, fakePads } = window as unknown as {
          openBonk: { snapshot(): Snapshot };
          fakePads: { set(i: number, state: { buttons?: number[] }): void };
        };
        fakePads.set(0, { buttons: [jump] });
        const start = openBonk.snapshot().run!.time;
        let run;
        do {
          await new Promise(requestAnimationFrame);
          run = openBonk.snapshot().run!;
        } while (run.phase === 'active' && run.time - start < 0.18);
        fakePads.set(0, {});
        return { run, image: document.querySelector('canvas')!.toDataURL() };
      }, A);
      expect(volley.run.players[0].grounded).toBe(false);
      expect(volley.run.shots).toBeGreaterThanOrEqual(8);
      await writeFile('test-results/sky-quill.png', Buffer.from(volley.image.split(',')[1], 'base64'));
    }
    expect(errors).toEqual([]);
  });
}
