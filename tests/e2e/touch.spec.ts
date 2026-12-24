import { devices, expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { restart, snapshot, until, untilResult, watchErrors } from './helpers.ts';
import { connect, disconnect, hold, installPads, tap } from './pads.ts';

/** Real browser touches, several at a time, through the browser's own input pipeline. */
export class Fingers {
  private readonly down = new Map<number, { x: number; y: number }>();
  private constructor(private readonly cdp: CDPSession) {}

  static async on(page: Page): Promise<Fingers> {
    return new Fingers(await page.context().newCDPSession(page));
  }

  private send(type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel', fingers = this.down): Promise<unknown> {
    const touchPoints = [...fingers].map(([id, p]) => ({ id, ...p }));
    return this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  }

  async press(id: number, x: number, y: number): Promise<void> {
    this.down.set(id, { x, y });
    await this.send('touchStart');
  }

  async move(id: number, x: number, y: number): Promise<void> {
    this.down.set(id, { x, y });
    await this.send('touchMove');
  }

  async lift(id: number): Promise<void> {
    // An end names the fingers that leave, not the ones that stay.
    const leaving = new Map([[id, this.down.get(id)!]]);
    this.down.delete(id);
    await this.send('touchEnd', leaving);
  }

  /** What the system does when it takes the screen away from the page. */
  async cancel(): Promise<void> {
    this.down.clear();
    await this.send('touchCancel');
  }
}

const { userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['iPhone 15 Pro landscape'];
const LANDSCAPE = { width: 734, height: 343 };
const PORTRAIT = { width: 402, height: 760 };

test.use({ userAgent, deviceScaleFactor, isMobile, hasTouch, viewport: LANDSCAPE });

async function tapSolo(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Solo Run' }).tap();
  await page.getByRole('button', { name: /^Taiga/ }).tap();
  await until(page, (s) => s.screen === 'playing');
}

const place = (s: Awaited<ReturnType<typeof snapshot>>) => s.run!.players[0];
const between = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

const center = async (target: Locator) => {
  const box = (await target.boundingBox())!;
  return [box.x + box.width / 2, box.y + box.height / 2] as const;
};

/** The cat stands still: two looks some frames apart find it in one place. */
async function expectStill(page: Page): Promise<void> {
  await expect(async () => {
    const before = place(await snapshot(page));
    await page.waitForTimeout(300);
    expect(between(before, place(await snapshot(page)))).toBeLessThan(0.01);
  }).toPass({ timeout: 10_000 });
}

test('touch: portrait asks to rotate, then thumbs start a Run, move and stop', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize(PORTRAIT);
  await page.goto('?seed=3');
  const gate = page.getByRole('alertdialog', { name: 'Turn your device' });
  await expect(gate).toBeVisible();
  await page.keyboard.press('Enter');
  expect((await snapshot(page)).screen).toBe('title');
  await page.setViewportSize(LANDSCAPE);
  await expect(gate).toBeHidden();

  await tapSolo(page);
  expect((await snapshot(page)).slots).toEqual(['touch']);
  const fingers = await Fingers.on(page);
  const start = place(await snapshot(page));
  await fingers.press(1, 150, 220);
  await expect(page.locator('.stick')).toBeVisible();
  await expectStill(page);
  await fingers.move(1, 150, 120);
  await until(page, (s) => between(place(s), start) > 2);
  await fingers.lift(1);
  await expectStill(page);
  await expect(page.locator('.stick')).toBeHidden();

  // The system taking the touch away stops the cat too.
  const before = place(await snapshot(page));
  await fingers.press(2, 100, 200);
  await fingers.move(2, 200, 200);
  await until(page, (s) => between(place(s), before) > 1);
  await fingers.cancel();
  await expectStill(page);
  expect(await page.evaluate(() => [scrollX, scrollY, visualViewport!.scale])).toEqual([0, 0, 1]);
  expect(errors).toEqual([]);
});

test('touch: the frame report is opt-in, and describes play without the pauses', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const report = page.getByRole('button', { name: 'Frame report' });
  const pauseRun = async () => {
    await page.getByRole('button', { name: 'Pause' }).tap();
    await until(page, (s) => s.screen === 'paused');
  };
  await page.goto('?seed=3');
  await tapSolo(page);
  await pauseRun();
  await expect(report).toHaveCount(0);

  await page.goto('?seed=3&report');
  await expect(report).toBeHidden();
  await tapSolo(page);
  await expect(report).toBeHidden();
  await until(page, (s) => s.frames.frames > 20);
  await pauseRun();
  const { frames, run } = await snapshot(page);
  await report.tap();
  await expect(page.locator('#report').getByRole('status')).toHaveText(/^Copied/);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^Open Bonk [0-9a-f]{7,}/);
  for (const part of ['iPhone', 'seed 3, speed 1x, taiga, played by touch', `${run!.enemies} enemies`, 'Graphics: auto', `${frames.frames} frames`, `${frames.fps} FPS`, `p99 ${frames.interval.p99}`]) {
    expect(text).toContain(part);
  }
  await page.getByRole('button', { name: 'Close' }).tap();

  // Waiting in the pause adds nothing to the sample, and playing on hides the report.
  await page.waitForTimeout(500);
  expect((await snapshot(page)).frames).toEqual(frames);
  await page.getByRole('button', { name: 'Resume' }).tap();
  await expect(report).toBeHidden();
});

test('touch: turning the phone upright pauses the Run and drops the stick', async ({ page }) => {
  await page.goto('?seed=3');
  await tapSolo(page);
  const fingers = await Fingers.on(page);
  await fingers.press(1, 150, 220);
  await fingers.move(1, 150, 120);
  await until(page, (s) => s.run!.time > 0.3);
  await page.setViewportSize(PORTRAIT);
  const paused = await until(page, (s) => s.screen === 'paused');
  await page.setViewportSize(LANDSCAPE);
  await page.waitForTimeout(400);
  expect((await snapshot(page)).run!.time).toBe(paused.run!.time);
  await page.getByRole('button', { name: 'Resume' }).tap();
  await until(page, (s) => s.run!.time > paused.run!.time);
  await expectStill(page);
});

test('touch: looking, jumping and dodging never interrupt the moving thumb', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('?seed=3');
  await tapSolo(page);
  const fingers = await Fingers.on(page);
  const jump = await center(page.getByRole('button', { name: 'Jump' }));
  const dodge = await center(page.getByRole('button', { name: 'Dodge' }));

  // Straight ahead, so camera assist leaves the camera to the other thumb.
  await fingers.press(1, 150, 220);
  await fingers.move(1, 150, 120);
  const before = (await snapshot(page)).views[0];
  await fingers.press(2, 420, 150);
  await fingers.move(2, 500, 130);
  const turned = (await until(page, (s) => s.views[0].yaw < before.yaw - 0.3)).views[0];
  expect(turned.pitch).toBeLessThan(before.pitch);
  await fingers.lift(2);
  const { x, z } = place(await snapshot(page));
  await until(page, (s) => between(place(s), { x, z }) > 1);

  // Held down, each button acts once.
  await fingers.press(3, ...jump);
  await until(page, (s) => !place(s).grounded);
  await until(page, (s) => place(s).grounded);
  await page.waitForTimeout(400);
  expect(place(await snapshot(page)).grounded).toBe(true);
  await fingers.lift(3);
  await fingers.press(4, ...dodge);
  await until(page, (s) => place(s).dodgeTime > 0);
  await expect(page.locator('.thumb.dodge')).toHaveClass(/waiting/);
  await expect(page.locator('.thumb.dodge')).not.toHaveClass(/waiting/);
  await page.waitForTimeout(300);
  expect(place(await snapshot(page)).dodgeTime).toBe(0);
  // Sliding off a button does not turn the camera.
  const { yaw } = (await snapshot(page)).views[0];
  await fingers.move(4, 400, 100);
  await page.waitForTimeout(200);
  expect((await snapshot(page)).views[0].yaw).toBeCloseTo(yaw);
  await fingers.cancel();
  await expectStill(page);
  expect(errors).toEqual([]);
});

test('touch: a Level-up takes one deliberate tap, even with a thumb still on the stick', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('?seed=3&speed=4');
  await tapSolo(page);
  const fingers = await Fingers.on(page);
  await fingers.press(1, 150, 220);
  await fingers.move(1, 150, 120);
  const offered = await until(page, (s) => s.screen === 'levelup', 120_000);
  const cards = page.getByRole('dialog', { name: 'Level-up, player 1' }).getByRole('button');
  // This finger came down for the fight, so lifting it late is no answer.
  await page.evaluate(() => {
    // Opens the choice anew, because this test may already be later than its guard.
    window.dispatchEvent(new Event('blur'));
    document.querySelector<HTMLElement>('[data-action="resume"]')!.click();
    const card = document.querySelector('[data-pick="0:0"]')!;
    const early = new Touch({ identifier: 90, target: card, clientX: 300, clientY: 150 });
    card.dispatchEvent(new TouchEvent('touchstart', { changedTouches: [early], bubbles: true }));
    setTimeout(() => {
      card.dispatchEvent(new TouchEvent('touchend', { changedTouches: [early], bubbles: true, cancelable: true }));
      document.body.dataset.lifted = 'yes';
    }, 900);
  });
  await expect(page.locator('body')).toHaveAttribute('data-lifted', 'yes');
  const waiting = await snapshot(page);
  expect(waiting.screen).toBe('levelup');
  expect(waiting.run).toEqual(offered.run);

  const second = await center(cards.nth(1));
  await fingers.press(2, ...second);
  await fingers.lift(2);
  const after = await until(page, (s) => s.screen === 'playing');
  const option = offered.run!.offers[0].options[1];
  const { weapons, passives } = after.run!.players[0];
  const levels: Record<string, number> = { ...passives, ...Object.fromEntries(weapons.map((w) => [w.id, w.level])) };
  expect(levels[option.id]).toBe(option.level);
  expect(Object.values(levels).reduce((a, b) => a + b, 0)).toBe(2);
  // The thumb that never left does not steer again until it touches anew.
  await expectStill(page);
  expect(errors).toEqual([]);
});

test('touch: Pause, interruptions, Settings, Restart and Quit work with taps only', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('?seed=3');
  await tapSolo(page);
  const fingers = await Fingers.on(page);
  const run = async () => {
    await fingers.press(1, 150, 220);
    await fingers.move(1, 150, 120);
    const from = place(await snapshot(page));
    await until(page, (s) => between(place(s), from) > 1);
  };
  /** Nothing may happen until the player says so. */
  const frozen = async () => {
    const { run: before } = await until(page, (s) => s.screen === 'paused');
    await expect(page.locator('#touch')).toBeHidden();
    await page.waitForTimeout(300);
    const now = await snapshot(page);
    expect(now.screen).toBe('paused');
    expect(now.run).toEqual(before);
  };
  const resume = async () => {
    await page.getByRole('button', { name: 'Resume' }).tap();
    await until(page, (s) => s.screen === 'playing');
    await expectStill(page);
  };

  await run();
  const pause = await center(page.getByRole('button', { name: 'Pause' }));
  await fingers.press(2, ...pause);
  await frozen();
  await fingers.lift(2);
  await fingers.lift(1);
  await page.getByRole('button', { name: 'Settings' }).tap();
  await page.getByRole('button', { name: /^Invert vertical look: Off/ }).tap();
  await expect(page.getByRole('button', { name: /^Invert vertical look: On/ })).toBeVisible();
  await page.getByRole('button', { name: 'Back' }).tap();
  await resume();

  for (const interruption of ['blur', 'hidden'] as const) {
    await run();
    await page.evaluate((what) => {
      if (what === 'blur') return void window.dispatchEvent(new Event('blur'));
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
      delete (document as { hidden?: boolean }).hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    }, interruption);
    await frozen();
    await fingers.lift(1);
    await resume();
  }

  expect((await snapshot(page)).runsStarted).toBe(1);
  await page.getByRole('button', { name: 'Pause' }).tap();
  await page.getByRole('button', { name: 'Restart Run' }).tap();
  expect((await until(page, (s) => s.screen === 'playing')).runsStarted).toBe(2);
  await page.getByRole('button', { name: 'Pause' }).tap();
  await page.getByRole('button', { name: 'Quit to title' }).tap();
  await expect(page.getByRole('button', { name: 'Solo Run' })).toBeVisible();
  expect((await snapshot(page)).run).toBeUndefined();
  expect(errors).toEqual([]);
});

test('touch: a controller takes over and gives back the same Run', async ({ page }) => {
  const errors = watchErrors(page);
  await installPads(page);
  await page.goto('?seed=3');
  await tapSolo(page);
  const fingers = await Fingers.on(page);
  const controls = page.locator('#touch');
  await connect(page, 0);
  await page.waitForTimeout(200);
  expect((await snapshot(page)).slots).toEqual(['touch']);
  await hold(page, 0, { axes: [0, -1, 0, 0] });
  await until(page, (s) => s.slots[0]!.startsWith('pad'));
  await expect(controls).toBeHidden();
  await hold(page, 0, {});

  await fingers.press(1, 150, 220);
  await fingers.move(1, 150, 120);
  await until(page, (s) => s.slots[0] === 'touch');
  await expect(controls).toBeVisible();
  await fingers.lift(1);

  // The controller runs out of battery in the middle of the fight.
  await hold(page, 0, { axes: [0, -1, 0, 0] });
  await until(page, (s) => s.slots[0]!.startsWith('pad'));
  await disconnect(page, 0);
  await expect(page.getByRole('alert')).toContainText('lost their controller');
  await page.getByRole('button', { name: 'Continue anyway' }).tap();
  await expect(controls).toBeVisible();
  const now = await snapshot(page);
  expect(now).toMatchObject({ slots: ['touch'], runsStarted: 1 });
  expect(now.run!.time).toBeGreaterThan(0.3);
  expect(errors).toEqual([]);
});

test('touch: a finger never takes a co-op slot', async ({ page }) => {
  await installPads(page);
  await page.goto('?seed=3');
  await connect(page, 0);
  await connect(page, 1);
  await page.getByRole('button', { name: /Local Co-op/ }).tap();
  await tap(page, 0, 0);
  await tap(page, 1, 0);
  const { slots } = await snapshot(page);
  await page.getByRole('button', { name: 'Start Run' }).tap();
  const start = await until(page, (s) => s.screen === 'playing');
  const fingers = await Fingers.on(page);
  await fingers.press(1, 150, 220);
  await fingers.move(1, 150, 120);
  await page.waitForTimeout(500);
  const later = await snapshot(page);
  expect(later.slots).toEqual(slots);
  later.run!.players.forEach((p, i) => expect(between(p, start.run!.players[i])).toBeLessThan(0.5));
  await expect(page.locator('#touch')).toBeHidden();
});

test('touch: a whole Run from the first Level-up to its Sardines, and another one', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('?seed=3&speed=20');
  await tapSolo(page);
  const ended = await untilResult(page, () => page.locator('[data-pick="0:0"]').tap({ timeout: 1000 }));
  expect(ended.run!.level).toBeGreaterThan(1);
  await expect(page.getByRole('dialog', { name: 'Defeat' })).toContainText(`+${ended.save.sardines} Sardines`);
  await restart(page, () => page.getByRole('button', { name: 'Try again' }).tap(), 2);
  await untilResult(page, () => page.locator('[data-pick="0:0"]').tap({ timeout: 1000 }));
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: 'Back to title' }).tap();
  const { sardines } = (await snapshot(page)).save;
  expect(sardines).toBeGreaterThan(ended.save.sardines);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Unlocks/ })).toContainText(`${sardines} Sardines`);
  expect(errors).toEqual([]);
});
