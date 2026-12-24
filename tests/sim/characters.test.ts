import { expect, test } from 'vitest';
import { CHARACTERS, WEAPONS } from '../../src/sim/content.ts';
import type { CharacterId, WeaponId } from '../../src/sim/types.ts';
import { act, newRun, reachLevelUp } from './helpers.ts';

const CATS = Object.keys(CHARACTERS) as CharacterId[];
const each = <T>(measure: (id: CharacterId) => T) => Object.fromEntries(CATS.map((id) => [id, measure(id)])) as Record<CharacterId, T>;

/** Fights a ring of sturdy dummies that never bite, and reports what the attacks did. */
function spar(id: CharacterId, seconds: number, distance: number) {
  const run = newRun(1, id);
  const [p] = run.players;
  const amounts: number[] = [];
  let attacks = 0;
  for (let i = 0; i < seconds * 60; i++) {
    run.enemies.length = 0;
    for (let n = 0; n < 6; n++) {
      const a = (n / 6) * Math.PI * 2;
      run.spawnEnemy('rat', p.x + Math.sin(a) * distance, p.z + Math.cos(a) * distance).attack = 9;
    }
    for (const e of run.enemies) e.hp = 1e6;
    run.events.length = 0;
    run.step([]);
    const hits = run.events.flatMap((e) => (e.type === 'hit' && !e.crit ? [e.amount] : []));
    if (hits.length) attacks++;
    amounts.push(...hits);
  }
  return { attacks, hits: amounts.length, strongest: Math.max(0, ...amounts) };
}

test('each cat fights in its own way from the first second', () => {
  const close = each((id) => spar(id, 12, 2.5));
  for (const id of CATS) expect(close[id].hits, id).toBeGreaterThan(5);
  // Kobe lands many weak hits, Wallenna few heavy ones; Taiga sits in between.
  expect(close.kobe.attacks).toBeGreaterThan(close.taiga.attacks * 2);
  expect(close.taiga.attacks).toBeGreaterThan(close.wallenna.attacks);
  expect(close.kobe.strongest).toBeLessThan(close.taiga.strongest);
  expect(close.wallenna.strongest).toBeGreaterThan(close.taiga.strongest * 1.8);
  // Wallenna flattens several enemies at once.
  expect(close.wallenna.hits / close.wallenna.attacks).toBeGreaterThan(2);

  const far = each((id) => spar(id, 6, 7));
  expect(far.cabesita.hits).toBeGreaterThan(0);
  expect(far.kobe.hits).toBeGreaterThan(0);
  expect([far.taiga.hits, far.wallenna.hits]).toEqual([0, 0]);
});

test("Cabesita's coin bounces from one enemy to the next", () => {
  const run = newRun(1, 'cabesita');
  const targets = [6, 8, 10].map((z) => run.spawnEnemy('rat', 0, z));
  for (const e of targets) e.hp = 1e6;
  for (let i = 0; i < 110; i++) run.step([]);
  for (const e of targets) expect(e.hp).toBeLessThan(1e6);
});

test('Kobe outruns everyone and Wallenna shrugs off more bites', () => {
  const distance = each((id) => {
    const run = newRun(1, id);
    for (let i = 0; i < 60; i++) run.step([act({ moveX: 1 })]);
    return run.players[0].x;
  });
  expect(distance.kobe).toBeGreaterThan(distance.taiga * 1.15);
  expect(distance.wallenna).toBeLessThan(distance.taiga);
  expect(distance.cabesita).toBeCloseTo(distance.taiga);

  const bites = each((id) => {
    const run = newRun(1, id);
    const [p] = run.players;
    let count = 0;
    for (let i = 0; i < 60 * 120 && !p.downed; i++) {
      // One rat always at the throat, and no chance to fight back.
      p.weapons[0].cooldown = 9;
      run.gems.length = 0;
      run.enemies.length = 0;
      run.spawnEnemy('rat', p.x + 0.8, p.z);
      run.events.length = 0;
      run.step([]);
      count += run.events.filter((e) => e.type === 'hurt').length;
    }
    return count;
  });
  expect(bites.wallenna).toBeGreaterThan(bites.taiga * 1.25);
  expect(bites.kobe).toBeLessThan(bites.taiga);
});

test('the same kills leave Cabesita more Experience', () => {
  const loot = (id: CharacterId) => {
    const run = newRun(9, id);
    for (let i = 0; i < 300; i++) run.hurtEnemy(run.spawnEnemy('rat', 30, 30), 1e6, run.players[0], 0, 0, 0);
    return run.gems.reduce((sum, g) => sum + g.value, 0);
  };
  expect(loot('taiga')).toBeGreaterThan(300);
  expect(loot('cabesita')).toBeGreaterThan(loot('taiga') * 1.1);
});

test.each(CATS)('%s can pick up and use every other Weapon', (id) => {
  const missing = new Set(Object.keys(WEAPONS) as WeaponId[]);
  // A Build holds four Weapons, so it takes more than one Run to try them all.
  for (let seed = 1; seed <= 8 && missing.size; seed++) {
    const run = newRun(seed, id, 'taiga');
    const [p] = run.players;
    for (let n = 0; n < 60 && p.weapons.length < 4; n++) {
      reachLevelUp(run);
      const fresh = run.offers[0].options.findIndex((o) => missing.has(o.id as WeaponId) && !p.weapons.some((w) => w.id === o.id));
      run.choose(0, Math.max(0, fresh));
      run.choose(1, 0);
      run.enemies.length = 0;
    }
    expect(run.players[1].character).toBe('taiga');

    // Each one hurts something when it is the only one ready.
    for (const w of p.weapons) {
      run.enemies.length = 0;
      run.shots.length = 0;
      for (const o of p.weapons) Object.assign(o, { cooldown: o === w ? 0 : 99, echoes: 0 });
      run.players[1].x = -40;
      run.players[1].z = -40;
      for (const o of run.players[1].weapons) o.cooldown = 99;
      const e = run.spawnEnemy('rat', p.x + 2, p.z);
      e.hp = 1e6;
      for (let i = 0; i < 90; i++) run.step([]);
      expect(e.hp, w.id).toBeLessThan(1e6);
      missing.delete(w.id);
    }
  }
  expect([...missing]).toEqual([]);
});

test('co-op players keep their own starting profile, even with the same cat', () => {
  const mixed = newRun(1, 'wallenna', 'kobe');
  expect(mixed.players.map((p) => [p.character, p.weapons[0].id])).toEqual([
    ['wallenna', CHARACTERS.wallenna.startingItem],
    ['kobe', CHARACTERS.kobe.startingItem],
  ]);
  const twins = newRun(1, 'kobe', 'kobe');
  reachLevelUp(twins);
  twins.choose(0, 0);
  twins.choose(1, 1);
  expect(twins.players[0].weapons).not.toBe(twins.players[1].weapons);
  expect(twins.players[0].stats).not.toBe(twins.players[1].stats);
});
