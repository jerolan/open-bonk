import { expect, test } from '@playwright/test';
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
  expect(setup).toEqual({ character: 'kobe', seed: 42, overrides: {} });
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
