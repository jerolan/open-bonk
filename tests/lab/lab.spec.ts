import { expect, test, type Page } from '@playwright/test';
import { watchErrors } from '../e2e/helpers.ts';
import { parameter, playUntil, snapshot, until } from './lab.ts';

test('a seeded Run with official rules starts from the lab and leaves the save of the player alone', async ({ page }) => {
  const errors = watchErrors(page);
  // Any use of the save would show, even one that puts the same text back.
  await page.addInitScript(() => {
    const touched: string[] = [];
    Object.assign(window, { touched });
    for (const name of ['getItem', 'setItem', 'removeItem', 'clear'] as const) {
      const original = Storage.prototype[name] as (...args: unknown[]) => unknown;
      Storage.prototype[name] = function (this: Storage, ...args: unknown[]) {
        touched.push(name);
        return original.apply(this, args);
      } as never;
    }
  });
  await page.goto('./');
  await page.getByRole('button', { name: 'Kobe' }).click();
  await page.getByLabel('Seed', { exact: true }).fill('42');
  await page.getByRole('button', { name: 'Start Run' }).click();
  await page.keyboard.down('KeyD');
  const { run, setup } = await until(page, (s) => (s.run?.time ?? 0) > 1.5 && Math.abs(s.run!.players[0].x) + Math.abs(s.run!.players[0].z) > 2);
  await page.keyboard.up('KeyD');
  expect(setup).toEqual({ character: 'kobe', seed: 42, scenario: 'baseline', overrides: {} });
  expect(run).toMatchObject({ seed: 42, phase: 'active', balance: { progression: { bossTime: 1200 } }, players: [{ character: 'kobe' }] });

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Change setup' }).click();
  await expect(page.getByLabel('Seed', { exact: true })).toHaveValue('42');
  expect(await page.evaluate(() => (window as unknown as { touched: string[] }).touched)).toEqual([]);
  expect(errors).toEqual([]);
});

test('an invalid boss time starts nothing, and a valid one brings the boss early', async ({ page }) => {
  await page.goto('./');
  const bossTime = parameter(page, 'Boss arrival');
  await bossTime.fill('5');
  await bossTime.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Boss arrival must be between 15 and 3600 s.');
  expect(await snapshot(page)).toMatchObject({ screen: 'setup', runsStarted: 0 });
  await expect(bossTime).toHaveValue('5');

  await bossTime.fill('');
  await bossTime.pressSequentially('15');
  await bossTime.press('Enter');
  const { run } = await playUntil(page, (s) => !!s.run?.boss);
  expect(run!.time).toBeGreaterThan(14.9);
  expect(run!.boss!.maxHp).toBe(26_000);

  // Starting over keeps the experiment; resetting returns to the official rules.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Start over' }).click();
  expect((await until(page, (s) => s.runsStarted === 2)).run!.balance.progression.bossTime).toBe(15);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Change setup' }).click();
  await page.getByRole('button', { name: 'Reset all parameters' }).click();
  await expect(bossTime).toHaveValue('1200');
  await page.getByRole('button', { name: 'Start Run' }).click();
  expect((await until(page, (s) => s.runsStarted === 3)).run!.balance.progression.bossTime).toBe(1200);
});

test('numbers of every domain can be found, changed together and refused together', async ({ page }) => {
  await page.goto('./');
  const domain = (name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) });
  await domain('Weapons').click();
  await domain('Enemies').click();
  await expect(domain('Weapons')).toHaveAttribute('aria-expanded', 'true');
  await parameter(page, 'Claws: damage').fill('48');
  await parameter(page, 'Gym Rat: health').fill('3');
  await parameter(page, 'Calm part').fill('90');
  await page.getByRole('button', { name: 'Start Run' }).click();
  await expect(page.getByRole('alert')).toHaveText('Calm part cannot last longer than Pressure cycle.');
  expect(await snapshot(page)).toMatchObject({ screen: 'setup', runsStarted: 0 });

  await page.getByRole('button', { name: 'Reset Calm part' }).click();
  await expect(parameter(page, 'Claws: damage')).toHaveValue('48');
  await expect(domain('Weapons')).toContainText('1 changed');
  await page.getByRole('button', { name: 'Start Run' }).click();
  const { setup, run } = await until(page, (s) => s.runsStarted === 1);
  expect(setup!.overrides).toEqual({ 'weapons.claws.damage': 48, 'enemies.rat.hp': 3 });
  expect(run!.balance).toMatchObject({ weapons: { claws: { damage: 48 } }, enemies: { rat: { hp: 3 } }, progression: { calmSeconds: 36 } });
});

test.describe('a scenario starts at once and is really played', () => {
  const start = async (page: Page, name: string) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Cabesita' }).click();
    await page.getByRole('button', { name, exact: true }).click();
    await page.getByLabel('Seed', { exact: true }).fill('5');
    await page.getByRole('button', { name: 'Start Run' }).click();
    return until(page, (s) => (s.run?.time ?? 0) > s.startedAt);
  };

  test('boss', async ({ page }) => {
    const { run, startedAt, setup } = await start(page, 'Boss');
    expect(setup).toEqual({ character: 'cabesita', seed: 5, scenario: 'boss', overrides: {} });
    expect(startedAt).toBe(1197);
    expect(run).toMatchObject({ level: 48, purchases: 10 });
    const hurt = await playUntil(page, (s) => !!s.run?.boss && s.run.boss.hp < s.run.boss.maxHp);
    expect(hurt.run!.boss!.maxHp).toBe(26_000);
    await page.keyboard.press('Escape');
    await expect(page.getByLabel('Paused')).toContainText('seed 5, Boss scenario set up at 19:57.');
  });

  test('crowd', async ({ page }) => {
    await start(page, 'Crowd');
    const { run } = await playUntil(page, (s) => (s.run?.kills ?? 0) >= 20);
    expect(run!.enemies).toBeGreaterThan(60);
  });

  test('chest', async ({ page }) => {
    await start(page, 'Chest');
    await page.keyboard.down('KeyW');
    const near = await until(page, (s) => s.run?.offer !== undefined);
    await page.keyboard.up('KeyW');
    // Standing there buys nothing.
    await page.waitForTimeout(500);
    expect((await snapshot(page)).run).toMatchObject({ purchases: 2 });
    expect(near.run!.currency).toBeGreaterThanOrEqual(near.run!.offer!);
    await page.keyboard.press('KeyF', { delay: 60 });
    const paid = await until(page, (s) => s.run!.purchases === 3);
    const loot = (s: typeof paid) => Object.values(s.run!.players[0].loot).reduce((sum, n) => sum + n, 0);
    expect(loot(paid)).toBe(3);
    expect(paid.run!.currency).toBeLessThan(near.run!.offer!);
  });
});
