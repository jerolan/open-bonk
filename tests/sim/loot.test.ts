import { expect, it } from 'vitest';
import { OFFICIAL } from '../../src/sim/balance.ts';
import { deriveStats } from '../../src/sim/upgrades.ts';
import { LOOT, type Loot } from '../../src/sim/loot.ts';
import { act, advance, newRun } from './helpers.ts';

function equipped(loot: Loot) {
  const run = newRun();
  run.enemies.length = 0;
  const p = run.players[0];
  p.loot = loot;
  p.stats = deriveStats(p, OFFICIAL);
  return { run, p };
}

it('Lint Tuft draws in another metre of Experience per stack', () => {
  for (const tuft of [0, 1, 2, 3]) {
    const { run } = equipped({ tuft });
    for (const x of [3, 4, 5, 6]) run.dropExperience(x, 0, 1);
    advance(run, 0.8);
    expect(run.xp).toBe(tuft);
  }
});

it('Glass Claw turns more of the same hits into critical hits with each stack', () => {
  let previous = 0;
  for (const glass of [0, 1, 2, 3]) {
    const { run, p } = equipped({ glass });
    const bear = run.spawnEnemy('bear', 2, 0);
    bear.hp = 10000;
    for (let i = 0; i < 500; i++) run.hurtEnemy(bear, 1, p, 0, 0, 0);
    const crits = run.events.filter((e) => e.type === 'hit' && e.crit).length;
    expect(crits).toBeGreaterThan(previous);
    previous = crits;
  }
});

it('Ripple Fur extends the reach of each swipe', () => {
  for (const ripple of [0, 1, 2, 3]) {
    const { run, p } = equipped({ ripple });
    p.weapons[0].cooldown = 0;
    run.spawnEnemy('bear', 2, 0);
    run.step([]);
    expect(run.events.find((e) => e.type === 'slash')?.reach).toBeCloseTo(3.4 * (1 + ripple * 0.16));
  }
});

it('Skid Wax lets a cat dodge sooner with each stack', () => {
  for (const wax of [0, 1, 2, 3]) {
    const { run } = equipped({ wax });
    let ticks = 0;
    do {
      run.step([act({ dodge: true })]);
      ticks++;
    } while (ticks < 130 && run.events.filter((e) => e.type === 'dodge').length < 2);
    expect(Math.abs(ticks - 1 - 108 * (1 - wax * 0.12))).toBeLessThanOrEqual(1);
  }
});

it('Frost Bib slows the pack once per wound without paying for live foes', () => {
  for (const frost of [1, 2, 3]) {
    const { run, p } = equipped({ frost });
    run.spawnEnemy('rat', 0.3, 0);
    const near = run.spawnEnemy('rat', 4, 0);
    const far = run.spawnEnemy('rat', 10, 0);
    run.step([]);
    expect(p.hp).toBeLessThan(p.stats.maxHp);
    expect(near.slowed).toBeCloseTo(0.5 * frost, 1);
    expect(far.slowed).toBe(0);
    advance(run, 0.2);
    expect(run.events.filter((e) => e.type === 'blast')).toHaveLength(1);
    expect(run.currency).toBe(0);
  }
});

it('Sky Quill fires a ring on every jump, including Springy Paws air jumps', () => {
  for (const quill of [0, 1, 2, 3]) {
    const run = newRun(1, 'taiga', 'kobe');
    run.enemies.length = 0;
    const owner = run.players[1];
    owner.loot = { quill };
    run.give(owner, 'springs');
    run.give(owner, 'springs');
    run.step([]);
    const jump = act({ jump: true });
    run.step([jump, jump]);
    expect(run.shots).toHaveLength(8 * quill);
    run.step([jump, jump]);
    expect(run.shots).toHaveLength(16 * quill);
    expect(run.shots.every((s) => s.player === owner.id)).toBe(true);
    owner.downed = true;
    owner.downs = 1;
    owner.grounded = true;
    run.step([jump, jump]);
    expect(run.shots).toHaveLength(16 * quill);
  }
});

it('a jump volley pierces a pack without triggering more shots or duplicate currency', () => {
  const { run } = equipped({ quill: 3, hive: 3, comet: 8 });
  for (let i = 0; i < 60; i++) run.spawnEnemy('rat', 0.3, 0).hp = 1;
  run.step([act({ jump: true })]);
  expect(run.kills).toBe(60);
  expect(run.currency).toBe(60);
  expect(run.shots).toHaveLength(4);
  expect(run.events.some((e) => e.type === 'blast')).toBe(false);
});

it('Wool Sock, Purr Coil and Moon Moss improve movement, attack cadence and healing together', () => {
  for (const n of [0, 1, 2, 3, 4]) {
    const sock = Math.min(n, 3);
    const { run, p } = equipped({ sock, coil: n, moss: n });
    p.hp = 50;
    p.weapons[0].cooldown = 0;
    run.spawnEnemy('rat', 3, 0);
    run.step([act({ moveX: 1 })]);
    expect(p.x).toBeCloseTo(7 * (1 + 0.09 * sock) / 60, 5);
    expect(p.weapons[0].cooldown).toBeCloseTo(0.85 / (1 + 0.18 * n));
    expect(p.hp).toBeCloseTo(50 + n / 60, 5);
  }
});

it('extra Paw Drums hit harder and each extra Yarn Halo adds one orbiter', () => {
  for (const n of [1, 2, 3]) {
    const { run, p } = equipped({ drum: n, halo: n });
    p.stats.critChance = 0;
    const bear = run.spawnEnemy('bear', 1, 0);
    bear.hp = 1000;
    run.step([act({ dodge: true })]);
    expect(run.shots.filter((s) => s.motion.kind === 'orbit')).toHaveLength(3 + n);
    expect(run.events.find((e) => e.type === 'hit')?.amount).toBe(28 * n);
  }
});

it('Buzz Box adds two seekers per stack and Star Tail adds damage to one blast', () => {
  for (const n of [1, 2, 3]) {
    const { run, p } = equipped({ hive: n, comet: n });
    p.stats.critChance = 0;
    const bear = run.spawnEnemy('bear', 3, 0);
    bear.hp = 1000;
    for (let i = 0; i < 3; i++) {
      p.weapons[0].cooldown = 0;
      run.step([]);
    }
    expect(run.events.filter((e) => e.type === 'hit' && e.amount === 38 * n)).toHaveLength(1);
    expect(run.shots.filter((s) => s.motion.kind === 'seek')).toHaveLength(2 * n);
  }
});

it('Star Tail follows a second long-range Amulet attack', () => {
  const run = newRun(1, 'cabesita');
  run.enemies.length = 0;
  const [p] = run.players;
  p.loot.comet = 1;
  run.give(p, 'paws');
  run.give(p, 'paws');
  const bear = run.spawnEnemy('bear', 16, 0);
  for (let i = 0; i < 2; i++) {
    p.weapons[0].cooldown = 0;
    run.step([]);
  }
  expect(run.events.filter(e => e.type === 'blast' && e.source === 'meteors')).toHaveLength(1);
  expect(bear.hp).toBeLessThan(bear.maxHp);
});

it('describes the per-Weapon counters and the limits on Frost Bib', () => {
  for (const id of ['hive', 'comet']) expect(LOOT.find(item => item.id === id)!.effect(OFFICIAL.loot)).toMatch(/weapon/i);
  expect(LOOT.find(item => item.id === 'frost')!.effect(OFFICIAL.loot)).toMatch(/survive.*non-boss/i);
});
