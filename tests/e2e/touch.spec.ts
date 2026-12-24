import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';
import { snapshot, until, watchErrors } from './helpers.ts';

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
  const center = async (name: string) => {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    return [box.x + box.width / 2, box.y + box.height / 2] as const;
  };
  const jump = await center('Jump');
  const dodge = await center('Dodge');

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
