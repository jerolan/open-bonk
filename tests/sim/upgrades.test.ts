import { expect, test } from 'vitest';
import { PASSIVES, WEAPONS } from '../../src/sim/content.ts';
import type { Run } from '../../src/sim/run.ts';
import type { UpgradeId } from '../../src/sim/types.ts';
import { act, newRun, reachLevelUp } from './helpers.ts';

const idsFor = (run: Run, player: number) => run.offers[player].options.map((o) => o.id);

/** Levels up until each player has taken what they want, choosing only from real offers. */
function build(run: Run, ...wishes: UpgradeId[][]): void {
  const left = wishes.map((w) => [...w]);
  for (let n = 0; n < 200 && left.some((w) => w.length); n++) {
    reachLevelUp(run);
    left.forEach((wish, i) => {
      const ids = idsFor(run, i);
      const at = ids.findIndex((id) => wish.includes(id));
      if (at >= 0) wish.splice(wish.indexOf(ids[at]), 1);
      // Otherwise takes something no wish mentions, to keep the Builds distinct.
      run.choose(i, at >= 0 ? at : Math.max(0, ids.findIndex((id) => !wishes.flat().includes(id))));
    });
  }
  expect(left.flat()).toEqual([]);
  run.enemies.length = 0;
}

test('Experience picked up by either player advances one shared level exactly once', () => {
  for (const collector of [0, 1]) {
    const run = newRun(1, 'taiga', 'taiga');
    const p = run.players[collector];
    run.dropExperience(p.x, p.z, 3);
    for (let i = 0; i < 90; i++) run.step([]);
    expect([run.xp, run.progress, run.level]).toEqual([3, 3, 1]);
    expect(run.gems).toHaveLength(0);
    reachLevelUp(run, collector);
    expect([run.phase, run.level, run.offers.length]).toEqual(['levelup', 2, 2]);
  }
});

test('one pickup between two players is counted once', () => {
  const run = newRun(1, 'taiga', 'taiga');
  run.players[1].x = run.players[0].x;
  run.dropExperience(run.players[0].x, 0, 2);
  for (let i = 0; i < 90; i++) run.step([]);
  expect(run.xp).toBe(2);
  expect(run.events.filter((e) => e.type === 'pickup')).toHaveLength(1);
});

test('a Level-up offers each player three different eligible Upgrades, reproducible by seed', () => {
  const offersOf = (seed: number) => {
    const run = newRun(seed, 'taiga', 'taiga');
    reachLevelUp(run);
    return [idsFor(run, 0), idsFor(run, 1)];
  };
  for (const ids of offersOf(5)) {
    expect(new Set(ids).size).toBe(3);
    for (const id of ids) expect(id in WEAPONS || id in PASSIVES).toBe(true);
  }
  expect(offersOf(5)).toEqual(offersOf(5));
  expect(new Set([1, 2, 3, 4, 5, 6].map((s) => offersOf(s).join('|'))).size).toBeGreaterThan(3);
});

test('the world waits until both players choose, and each choice changes only their own Build', () => {
  const run = newRun(5, 'taiga', 'taiga');
  run.spawnEnemy('rat', 12, 12);
  reachLevelUp(run);
  const frozen = () => JSON.stringify([run.time, run.enemies, run.players.map((p) => [p.x, p.z])]);
  const before = frozen();
  for (let i = 0; i < 600; i++) run.step([act({ moveX: 1 }), act({ jump: true })]);
  expect(frozen()).toBe(before);

  const partner = JSON.stringify([run.players[1].weapons, run.players[1].passives, run.players[1].stats]);
  expect(run.choose(0, 1)).toBe(true);
  expect(run.choose(0, 2)).toBe(false);
  expect(run.phase).toBe('levelup');
  expect(JSON.stringify([run.players[1].weapons, run.players[1].passives, run.players[1].stats])).toBe(partner);
  run.step([]);
  expect(frozen()).toBe(before);

  expect(run.choose(1, 0)).toBe(true);
  expect(run.choose(1, 0)).toBe(false);
  expect(run.phase).toBe('active');
  for (const p of run.players) {
    const levels = p.weapons.reduce((sum, w) => sum + w.level, 0) + Object.values(p.passives).reduce((a, b) => a + b, 0);
    expect(levels).toBe(2);
  }
  run.step([]);
  expect(run.time).toBeGreaterThan(0);
});

test('a big pickup grants every level it pays for, one choice at a time', () => {
  const run = newRun(2);
  run.dropExperience(0, 0, 20);
  for (let i = 0; i < 120 && run.phase === 'active'; i++) run.step([]);
  let choices = 0;
  while (run.phase === 'levelup' && choices < 20) {
    run.choose(0, 0);
    choices++;
  }
  expect(choices).toBe(run.level - 1);
  expect(choices).toBeGreaterThan(1);
  expect(run.progress).toBeLessThan(run.experienceNeeded);
});

test('a finished Build is still offered three useful options', () => {
  const run = newRun(3);
  for (let i = 0; i < 60; i++) {
    reachLevelUp(run);
    expect(new Set(idsFor(run, 0)).size).toBe(3);
    run.choose(0, 0);
    run.enemies.length = 0;
  }
  for (const w of run.players[0].weapons) expect(w.level).toBeLessThanOrEqual(WEAPONS[w.id].levels.length);
  reachLevelUp(run);
  run.players[0].hp = 10;
  run.choose(0, idsFor(run, 0).indexOf('snack'));
  expect(run.players[0].hp).toBe(60);
});

test('two Builds in one Run play differently: one cuts a crowd down, the other gathers and escapes', () => {
  const run = newRun(4, 'taiga', 'taiga');
  build(run, ['claws', 'claws', 'paws', 'paws'], ['zoomies', 'zoomies', 'whiskers', 'whiskers']);
  const [fighter, runner] = run.players;
  fighter.x = -40;
  runner.x = 40;

  // The fighter reaches rats on both sides that the runner's claws cannot.
  const hitsBy = (p: typeof fighter) => {
    run.enemies.length = 0;
    for (const side of [-1, 1]) run.spawnEnemy('rat', p.x + side * 4.6, p.z);
    p.weapons[0].cooldown = 0;
    const from = run.events.length;
    run.step([]);
    return run.events.slice(from).filter((e) => e.type === 'hit').length;
  };
  expect(hitsBy(fighter)).toBe(2);
  expect(hitsBy(runner)).toBe(0);

  // The runner bonks by dodging through enemies; the fighter's dodge only moves.
  const dodgeHits = (p: typeof fighter) => {
    run.enemies.length = 0;
    p.weapons[0].cooldown = 9;
    p.dodgeCooldown = 0;
    run.spawnEnemy('rat', p.x + 2, p.z);
    const from = p.damageDealt;
    run.step(run.players.map((o) => act(o === p ? { moveX: 1, dodge: true } : {})));
    for (let i = 0; i < 14; i++) run.step([]);
    return p.damageDealt - from;
  };
  expect(dodgeHits(runner)).toBeGreaterThan(0);
  expect(dodgeHits(fighter)).toBe(0);

  // And collects Experience from where the fighter leaves it lying.
  run.enemies.length = 0;
  for (const p of [runner, fighter]) run.dropExperience(p.x + 5, p.z, 1);
  const from = run.events.length;
  for (let i = 0; i < 90; i++) run.step([]);
  const collectors = run.events.slice(from).flatMap((e) => (e.type === 'pickup' ? [e.player] : []));
  expect(collectors).toContain(runner.id);
  expect(collectors).not.toContain(fighter.id);
});

test('Hiss answers a bite by blasting the crowd away', () => {
  const run = newRun(6);
  build(run, ['hiss']);
  const p = run.players[0];
  p.weapons[0].cooldown = 9;
  p.invulnerable = 0;
  for (const [x, z] of [[1, 0], [-2, 0], [0, 2.5]]) run.spawnEnemy('rat', p.x + x, p.z + z);
  const crowd = [...run.enemies];
  for (let i = 0; i < 90 && !run.events.some((e) => e.type === 'blast'); i++) run.step([]);
  expect(run.events.some((e) => e.type === 'blast')).toBe(true);
  for (let i = 0; i < 12; i++) run.step([]);
  for (const e of crowd) expect(Math.hypot(e.x - p.x, e.z - p.z)).toBeGreaterThan(2.5);
});
