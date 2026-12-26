import { writeFile } from 'node:fs/promises';
import { OFFICIAL } from '../../src/sim/balance.ts';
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
    let pickedWithBuy = false;
    const play = async (price = Infinity) => {
      const s = await snapshot(page);
      if (device === 'keyboard' && s.screen === 'levelup' && s.run!.currency >= price) {
        // An F tap and a mouse choice in the same frame must leave no gameplay press behind.
        await page.evaluate(() => {
          for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyF' }));
          document.querySelector<HTMLButtonElement>('[data-pick="0:0"]')!.click();
        });
        pickedWithBuy = true;
      } else if (device === 'touch' && s.screen === 'levelup') {
        // A pad would take the seat, and with it the button to buy. The card may close first.
        await page.locator('[data-pick="0:0"]').tap({ timeout: 1000 }).catch(() => {});
      } else if (s.screen === 'levelup') {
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
        await expect(async () => {
          await play();
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 360, y: 160 }] });
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 390, y: 160 }] });
          try {
            await until(page, (s) => s.slots[0] === 'touch', 1000);
          } finally {
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          }
          await expect(page.locator('.thumb.buy')).toBeVisible({ timeout: 500 });
        }).toPass({ timeout: 15_000 });
        await cdp.detach();
      }
      // XP still in flight can open a Level-up, which pauses the Run and hides the offer.
      await expect.poll(async () => {
        if (device !== 'keyboard') await play();
        return prompt.textContent();
      }).toContain(device === 'keyboard' ? 'F · Buy' : device === 'touch' ? 'Buy' : 'Y · Buy');
    };
    // XP still in flight can open a Level-up right under the finger.
    const tapBuy = () => expect(async () => {
      await play();
      await page.locator('.thumb.buy').tap({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    const buy = () => coop ? bothBuy(page) : device === 'keyboard' ? page.keyboard.press('f') :
      device === 'touch' ? tapBuy() : tap(page, 0, Y);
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
      const s = await play(price);
      // Keep the jump demo clear of the opening XP pauses.
      return (device !== 'keyboard' || pickedWithBuy) && s.screen === 'playing' && s.run!.currency >= price && (!legendary || s.run!.level >= 5);
    }, { timeout: 85000, intervals: [100] }).toBe(true);
    expect((await snapshot(page)).run!.purchases).toBe(0);
    await select();
    const ready = new RegExp(`Buy .+\\s*·\\s*${price}$`);
    // The same late Level-up can also open after the seat was taken.
    await expect(async () => {
      if (device !== 'keyboard') await play();
      else if ((await snapshot(page)).screen === 'levelup') await page.keyboard.press('Enter');
      await expect(page.locator('.offer:visible')).toHaveText(coop ? [ready, ready] : [ready], { timeout: 500 });
    }).toPass({ timeout: 15_000 });
    if (device === 'pad') {
      // Pause and Buy in the same sample. A release behind the menu must not spend on Resume.
      await hold(page, 0, { buttons: [9, Y] });
      await until(page, s => s.screen === 'paused');
      await hold(page, 0, {});
      await page.getByRole('button', { name: 'Resume' }).click();
      await until(page, s => s.screen === 'playing');
      expect((await snapshot(page)).run!.purchases).toBe(0);
    }
    if (device === 'touch') {
      await page.locator('.thumb.buy').evaluate(button => {
        for (const type of ['pointerdown', 'pointercancel']) button.dispatchEvent(new PointerEvent(type, { pointerId: 42, pointerType: 'touch' }));
      });
      const now = (await snapshot(page)).run!.time;
      await until(page, s => s.run!.time > now);
      expect((await snapshot(page)).run!.purchases).toBe(0);
      await page.setViewportSize({ width: 320, height: 640 });
      await expect(page.getByRole('alertdialog')).toBeVisible();
      await page.keyboard.press('f');
      await page.setViewportSize({ width: 640, height: 320 });
      await expect(page.getByRole('alertdialog')).toBeHidden();
      await page.getByRole('button', { name: 'Resume' }).tap();
      // XP still in flight can open a Level-up right after the pause.
      await expect.poll(async () => (await play()).screen).toBe('playing');
      expect((await snapshot(page)).run!.purchases).toBe(0);
    }
    if (device === 'keyboard') {
      await page.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' }));
        window.dispatchEvent(new Event('blur'));
      });
      await page.getByRole('button', { name: 'Resume' }).click();
      await until(page, s => s.screen === 'playing');
      expect((await snapshot(page)).run!.purchases).toBe(0);
    }
    const { level } = (await snapshot(page)).run!;
    await buy();
    await expect(page.locator('.toast.loot')).toHaveCount(coop ? 2 : 1);
    const bought = (await snapshot(page)).run!;
    for (const [i, p] of bought.players.entries()) {
      const item = LOOT.find((item) => p.loot[item.id] === 1)!;
      if (legendary) expect(item.rarity).toBe('Legendary');
      const mark = { Common: '◇', Rare: '◆', Epic: '✦', Legendary: '★' }[item.rarity];
      const toast = page.locator('.toast.loot').nth(i);
      await expect(toast.locator('b')).toHaveText(`${mark} ${item.rarity} · ${item.name} ×1`);
      await expect(toast).toContainText(item.effect(OFFICIAL.loot));
      if (device === 'keyboard') expect(item.id).toBe('ripple');
    }
    // Buying never pauses the Run; only XP that lands meanwhile may.
    if (bought.level === level) expect(bought.phase).toBe('active');
    expect(bought.purchases).toBe(1);
    expect(bought.currency).toBe(bought.kills - price);
    expect(bought.discoveries[index].done).toBe(true);
    await expect(page.locator('.thumb.buy')).toBeHidden();
    await page.screenshot({ path: `test-results/${device}-bought.png` });
    await expect.poll(async () => (await play()).run!.time).toBeGreaterThan(bought.time);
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
    if (device === 'touch' || device === 'coop') {
      await page.keyboard.press('p');
      const paused = page.getByRole('dialog', { name: 'Paused' });
      for (const [i, p] of bought.players.entries()) {
        const item = LOOT.find(item => p.loot[item.id] === 1)!;
        const list = paused.getByRole('list', { name: `Player ${i + 1} loot` });
        await expect(list).toContainText(`${item.name} ×1`);
        await expect(list).toContainText(item.effect(OFFICIAL.loot));
      }
    }
    expect(errors).toEqual([]);
  });
}
