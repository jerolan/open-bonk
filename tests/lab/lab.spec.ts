import { expect, test, type Page } from '@playwright/test';
import { createRun } from '../../lab/setup.ts';
import { freshSave, parseSave, SAVE_KEY } from '../../src/save.ts';
import { ENEMIES, MODIFIERS } from '../../src/sim/content.ts';
import { hatUnlock, itemUnlock } from '../../src/unlocks.ts';
import { watchErrors } from '../e2e/helpers.ts';
import { parameter, playUntil, snapshot, until } from './lab.ts';

test('a seeded Run with official rules starts from the lab', async ({ page }) => {
  const errors = watchErrors(page);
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
  expect(errors).toEqual([]);
});

test('a save on the same origin is neither read nor written, not even by a victory', async ({ page, context }) => {
  // Made up, and recognizable wherever it would show.
  const save = JSON.stringify({
    ...freshSave(), sardines: 98_765, unlocks: [itemUnlock('slam'), hatUnlock('crown')], modifiers: Object.keys(MODIFIERS),
    settings: { ...freshSave().settings, largeText: true, invertY: true },
    loadouts: [{ cat: 'wallenna', item: 'slam', hat: 'crown' }, { cat: 'cabesita', item: null, hat: null }],
  });
  // The game would accept all of it.
  expect(parseSave(save, freshSave())).toEqual({ data: JSON.parse(save), damaged: false });
  const before = [[SAVE_KEY, save]];
  const visitor = await context.newPage();
  await visitor.goto('./');
  await visitor.evaluate(([[key, value]]) => localStorage.setItem(key, value), before);
  await visitor.close();

  // Even reaching for the storage counts, whatever is done with it.
  await page.addInitScript(() => {
    const real = window.localStorage;
    const touched: string[] = [];
    Object.assign(window, { touched, stored: () => Object.entries(real) });
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB'] as const) {
      const { get } = Object.getOwnPropertyDescriptor(window, name)!;
      Object.defineProperty(window, name, { get() {
        touched.push(name);
        return get!.call(window);
      } });
    }
  });
  type Watched = { touched: string[]; stored(): [string, string][] };
  const errors = watchErrors(page);
  await page.goto('./');
  expect(await page.evaluate(() => (window as unknown as Watched).stored())).toEqual(before);
  await expect(page.getByRole('button', { name: 'Taiga' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Start Run' }).click();
  const fresh = await until(page, (s) => (s.run?.time ?? 0) > 0);
  const ordinary = createRun({ character: 'taiga', seed: fresh.setup!.seed, scenario: 'baseline', overrides: {} });
  expect(fresh.run!.players[0].weapons.map((w) => w.id)).toEqual(ordinary.players[0].weapons.map((w) => w.id));
  expect(fresh.run!.players[0].stats).toEqual(ordinary.players[0].stats);

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Change setup' }).click();
  await page.getByRole('button', { name: 'Boss', exact: true }).click();
  await page.getByRole('searchbox', { name: 'Parameters' }).fill(`${ENEMIES.vacuum.name} health`);
  await parameter(page, `${ENEMIES.vacuum.name}: health`).fill('1');
  await page.getByRole('button', { name: 'Start Run' }).click();
  const won = await playUntil(page, (s) => s.screen === 'result');
  expect(won.run).toMatchObject({ phase: 'victory', balance: { enemies: { vacuum: { hp: 1 } } } });
  await expect(page.locator('body')).not.toContainText(/98.?765|Sardine/);
  const untouched = async () => {
    const after = await page.evaluate(() => ({ stored: (window as unknown as Watched).stored(), touched: (window as unknown as Watched).touched }));
    expect(after).toEqual({ stored: before, touched: [] });
  };
  await untouched();
  // The game settles an unfinished Run when its page closes. The lab has nothing to settle.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start Run' })).toBeVisible();
  await untouched();
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
  expect(await context.cookies()).toEqual([]);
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

test('a Run in progress is tuned, refused, reset and started over', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Start Run' }).click();
  await until(page, (s) => (s.run?.time ?? 0) > 0.5);
  const tune = async () => {
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Change parameters' }).click();
  };
  const search = page.getByRole('searchbox', { name: 'Parameters' });
  await tune();
  const before = (await snapshot(page)).run!;
  await search.pressSequentially('taiga runs');
  await expect(page.getByText('of 158 parameters')).toHaveText('1 of 158 parameters');
  await parameter(page, 'Taiga: speed').fill('99');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Taiga: speed must be between 1 and 30 m/s.');
  expect((await snapshot(page)).run).toEqual(before);

  // Live: the same key now covers more ground.
  await parameter(page, 'Taiga: speed').fill('20');
  await parameter(page, 'Taiga: speed').press('Enter');
  const { run } = await until(page, (s) => s.screen === 'playing');
  expect(run!.players[0].stats.speed).toBe(20);
  expect(run!.time).toBeGreaterThanOrEqual(before.time);

  // Restart-only: nothing changes until a new Run begins.
  await tune();
  await search.fill('boss arrival');
  await expect(page.getByText('Needs a new Run')).toBeVisible();
  await parameter(page, 'Boss arrival').fill('60');
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(page.getByLabel('Paused').getByRole('status')).toHaveText('Applied. Start over to use: Boss arrival.');
  expect((await snapshot(page)).run!.balance.progression.bossTime).toBe(1200);
  const shared = async () => {
    await page.getByRole('button', { name: 'Share preset' }).click();
    const preset = JSON.parse(await page.getByRole('textbox', { name: 'Preset' }).inputValue());
    await page.getByRole('button', { name: 'Back' }).click();
    return preset;
  };
  // Shared now, it begins as this Run began. Shared after starting over, with the changes.
  expect(await shared()).toMatchObject({ overrides: {}, observed: { changes: [{ values: { 'characters.taiga.speed': 20 } }, { values: { 'progression.bossTime': 60 } }], waitingForRestart: ['Boss arrival'] } });
  await page.getByRole('button', { name: 'Start over' }).click();
  const second = await until(page, (s) => s.runsStarted === 2);
  await page.keyboard.press('Escape');
  const again = await shared();
  expect(again.overrides).toEqual({ 'characters.taiga.speed': 20, 'progression.bossTime': 60 });
  expect(again.observed).not.toHaveProperty('changes');
  await page.getByRole('button', { name: 'Resume' }).click();
  expect(second.run!.balance).toMatchObject({ progression: { bossTime: 60 }, characters: { taiga: { speed: 20 } } });

  await tune();
  await search.fill('');
  await page.getByRole('button', { name: 'Reset all parameters' }).click();
  await page.getByRole('button', { name: 'Back without applying' }).click();
  expect((await snapshot(page)).run!.players[0].stats.speed).toBe(20);
  await page.getByRole('button', { name: 'Change parameters' }).click();
  await page.getByRole('button', { name: 'Reset all parameters' }).click();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  expect((await snapshot(page)).run!.players[0].stats.speed).toBe(before.players[0].stats.speed);
  expect((await snapshot(page)).setup!.overrides).toEqual({});
});

test('a higher speed takes more steps of the same length and tells what it reached', async ({ page }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Start Run' }).click();
  await until(page, (s) => (s.run?.time ?? 0) > 0.2);
  const rate = async (asked: number) => {
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: `${asked}×` }).click();
    await expect(page.getByRole('button', { name: `${asked}×` })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Resume' }).click();
    const { run, speed } = await until(page, (s) => s.speed.reached !== undefined || s.screen === 'levelup');
    // Whole steps of 1/60 s, at any speed.
    expect(Math.abs(run!.time * 60 - Math.round(run!.time * 60))).toBeLessThan(1e-6);
    expect(speed.asked).toBe(asked);
    await expect(page.locator('#speed')).toContainText(`Speed ${asked}× asked, `);
    return speed.reached!;
  };
  const ordinary = await rate(1);
  expect(ordinary).toBeLessThan(1.1);
  // What was measured at 1× says nothing about 5×.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '5×' }).click();
  await page.getByRole('button', { name: 'Share preset' }).click();
  expect(JSON.parse(await page.getByRole('textbox', { name: 'Preset' }).inputValue()).observed.speed).toEqual({ asked: 5 });
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Resume' }).click();
  const fast = await rate(5);
  expect(fast).toBeLessThan(5.5);
  expect(fast).toBeGreaterThan(ordinary * 1.5);
});

test('a preset carries an experiment to another browser, and a wrong one changes nothing', async ({ page, browser }) => {
  await page.goto('./');
  await page.getByRole('button', { name: 'Kobe' }).click();
  await page.getByRole('button', { name: 'Chest', exact: true }).click();
  await page.getByLabel('Seed', { exact: true }).fill('77');
  await page.getByRole('searchbox', { name: 'Parameters' }).fill('per defeat');
  await parameter(page, 'Run Currency per defeat').fill('5');
  await page.getByRole('button', { name: 'Start Run' }).click();
  await until(page, (s) => (s.run?.time ?? 0) > s.startedAt);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Share preset' }).click();
  await expect(page.getByLabel('Share preset')).toContainText('It does not replay what you did in it.');
  // A browser without a clipboard leaves the text selected, or copies it the old way.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    document.execCommand = () => false;
  });
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByLabel('Share preset').getByRole('status')).toContainText('copy it yourself');
  const preset = await page.evaluate(() => document.querySelector('textarea')!.value.slice(document.querySelector('textarea')!.selectionStart, document.querySelector('textarea')!.selectionEnd));
  expect(JSON.parse(preset)).toMatchObject({ character: 'kobe', seed: 77, scenario: { id: 'chest', version: 1 }, overrides: { 'economy.perDefeat': 5 }, observed: { phase: 'active', level: 9 } });
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('Paused')).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await other.goto(page.url());
  await other.getByRole('button', { name: 'Use a preset' }).click();
  const field = other.getByRole('textbox', { name: 'Preset' });
  await field.fill(preset.replace('"version": 1', '"version": 3'));
  await other.getByRole('button', { name: 'Use preset' }).click();
  await expect(other.getByRole('alert')).toContainText('has version 3');
  await other.getByRole('button', { name: 'Back' }).click();
  await expect(other.getByLabel('Seed', { exact: true })).toHaveValue('1');
  await expect(other.getByRole('button', { name: 'Taiga' })).toHaveAttribute('aria-pressed', 'true');

  await other.getByRole('button', { name: 'Use a preset' }).click();
  await field.fill(preset);
  await other.getByRole('button', { name: 'Use preset' }).click();
  await expect(other.getByLabel('Debug Lab').getByRole('status')).toHaveText('Preset ready.');
  await other.getByRole('button', { name: 'Start Run' }).click();
  const [a, b] = [(await snapshot(page)).setup, (await until(other, (s) => s.screen === 'playing')).setup];
  expect(b).toEqual(a);
  await other.keyboard.press('Escape');
  await other.getByRole('button', { name: 'Change setup' }).click();
  await other.getByRole('button', { name: 'Reset all parameters' }).click();
  await other.getByRole('button', { name: 'Start Run' }).click();
  expect((await until(other, (s) => s.runsStarted === 2)).setup).toEqual({ ...a!, overrides: {} });
  await other.context().close();
});

test.describe('on an emulated phone in landscape', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test('a Run starts, is tuned and speeds up by touch alone', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('button', { name: 'Crowd', exact: true }).tap();
    await page.getByRole('button', { name: 'Start Run' }).tap();
    await until(page, (s) => s.screen === 'playing');
    await page.getByRole('button', { name: /pause/i }).tap();
    await page.getByRole('button', { name: '2×' }).tap();
    await page.getByRole('button', { name: 'Change parameters' }).tap();
    await page.getByRole('searchbox', { name: 'Parameters' }).tap();
    await page.keyboard.type('per defeat');
    const field = parameter(page, 'Run Currency per defeat');
    await field.tap();
    await field.fill('7');
    // Nothing needed is out of reach or narrower than a fingertip.
    for (const button of await page.locator('#overlay button').all()) {
      await button.scrollIntoViewIfNeeded();
      const box = (await button.boundingBox())!;
      expect(Math.min(box.width, box.height), (await button.textContent())!).toBeGreaterThanOrEqual(28);
      expect(box.x + box.width).toBeLessThanOrEqual(844);
      expect(box.y + box.height).toBeLessThanOrEqual(390);
    }
    await page.screenshot({ path: test.info().outputPath('tune.png') });
    await page.getByRole('button', { name: 'Apply', exact: true }).tap();
    const { run, speed } = await until(page, (s) => s.screen === 'playing');
    expect(run!.balance.economy.perDefeat).toBe(7);
    expect(speed.asked).toBe(2);
    await page.screenshot({ path: test.info().outputPath('play.png') });

    // Starting over makes the change part of the beginning, which is what a preset holds.
    await page.getByRole('button', { name: /pause/i }).tap();
    await page.screenshot({ path: test.info().outputPath('pause.png') });
    await page.getByRole('button', { name: 'Start over' }).tap();
    await until(page, (s) => s.runsStarted === 2 && s.screen === 'playing');
    await page.getByRole('button', { name: /pause/i }).tap();
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.getByRole('button', { name: 'Share preset' }).tap();
    await page.getByRole('button', { name: 'Copy' }).tap();
    await expect(page.getByLabel('Share preset').getByRole('status')).toHaveText('Copied.');
    await page.screenshot({ path: test.info().outputPath('share.png') });
    await page.getByRole('button', { name: 'Back' }).tap();
    await page.getByRole('button', { name: 'Change setup' }).tap();
    await page.getByRole('button', { name: 'Use a preset' }).tap();
    await page.getByRole('button', { name: 'Paste' }).tap();
    await expect(page.getByRole('textbox', { name: 'Preset' })).toHaveValue(/open-bonk-lab/);
    await page.getByRole('button', { name: 'Use preset' }).tap();
    await page.getByRole('button', { name: 'Start Run' }).tap();
    expect((await until(page, (s) => s.runsStarted === 3)).setup).toMatchObject({ scenario: 'crowd', overrides: { 'economy.perDefeat': 7 } });
  });
});
