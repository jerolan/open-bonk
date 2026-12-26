import { describe, expect, it } from 'vitest';
import { bites } from '../../src/sim/behaviors.ts';
import { ENEMIES } from '../../src/sim/content.ts';
import type { Run } from '../../src/sim/run.ts';
import type { EnemyId, RunEvent } from '../../src/sim/types.ts';
import { OFFICIAL } from '../../src/sim/balance.ts';
import { act, newRun, pickAny } from './helpers.ts';

const BOSS_TIME = OFFICIAL.progression.bossTime;

const waves = (run: Run) => run.events.filter((e): e is Extract<RunEvent, { type: 'wave' }> => e.type === 'wave').map((e) => e.what);

/** Lets the clock run with players who cannot fall and a crowd that keeps being swept away. */
function until(run: Run, seconds: number, onStep: () => void = () => {}): void {
  while (run.time < seconds) {
    pickAny(run);
    for (const p of run.players) p.hp = p.stats.maxHp;
    run.step([]);
    onStep();
    if (run.enemies.length > 60) {
      const rest = run.enemies.filter((e) => e.type !== 'vacuum').slice(0, 30);
      run.enemies.splice(0, run.enemies.length, ...run.enemies.filter((e) => e.type === 'vacuum'), ...rest);
    }
    run.gems.length = 0;
  }
}

/** Skips straight to the last seconds before the boss, with the surges already behind. */
function nearBoss(...cats: Parameters<typeof newRun>[1][]): Run {
  const run = newRun(5, ...cats);
  run.time = BOSS_TIME - 13;
  for (let i = 0; i < 30; i++) run.step([]);
  run.enemies.length = 0;
  run.events.length = 0;
  return run;
}

function beat(run: Run): void {
  run.hurtEnemy(run.boss!, 1e9, run.players[0], 0, 0, 0);
  run.step([]);
}

/** The only cat is bitten for the last time in the very step the boss breaks down. */
function fallWithBoss(run: Run): void {
  const [p] = run.players;
  pickAny(run);
  Object.assign(p, { hp: 0.1, invulnerable: 0, dodgeTime: 0 });
  p.weapons.length = 0;
  for (let i = 0; i < 6; i++) run.spawnEnemy('rat', p.x, p.z);
  beat(run);
  expect(p.downed).toBe(true);
}

/** Drops everyone in one hit from an ordinary bite. */
function overwhelm(run: Run): void {
  run.gems.length = 0;
  for (let i = 0; i < 600 && run.phase !== 'defeat'; i++) {
    pickAny(run);
    for (const p of run.players) {
      p.hp = Math.min(p.hp, 0.1);
      if (!p.downed && i % 30 === 0) run.spawnEnemy('rat', p.x, p.z);
    }
    run.step([]);
  }
}

describe('pressure over a Run', () => {
  it('brings new enemies in order and announces every surge', () => {
    const run = newRun(3);
    const first = new Map<EnemyId, number>();
    until(run, 10 * 60, () => {
      for (const e of run.enemies) if (!first.has(e.type)) first.set(e.type, run.time / 60);
    });
    expect([...first.keys()]).toEqual(['rat', 'bunny', 'toadstool', 'bear']);
    expect(first.get('bunny')).toBeGreaterThanOrEqual(2);
    expect(first.get('toadstool')).toBeGreaterThanOrEqual(5.4);
    expect(first.get('bear')).toBeGreaterThanOrEqual(9.4);
    expect(waves(run)).toEqual(['bunnies', 'stampede', 'toadstools', 'stampede', 'bears']);
  });

  it('depends on the clock and the seed, never on how strong the players are', () => {
    const arrivals = (strong: boolean) => {
      const run = newRun(9);
      const p = run.players[0];
      if (strong) for (const id of ['yarn', 'post', 'catnip', 'paws'] as const) run.give(p, id);
      const seen: string[] = [];
      let last = 0;
      until(run, 150, () => {
        // Nobody fights here: only who arrives, when, and how tough.
        run.shots.length = 0;
        for (const w of p.weapons) w.cooldown = 99;
        for (const e of run.enemies) {
          if (e.id > last) seen.push(`${run.time.toFixed(2)} ${e.type} ${e.maxHp.toFixed(2)}`);
          last = Math.max(last, e.id);
        }
      });
      return seen;
    };
    const fresh = arrivals(false);
    expect(fresh.length).toBeGreaterThan(50);
    expect(arrivals(true)).toEqual(fresh);
  });

  it('hardens enemies as time passes', () => {
    const run = newRun(1);
    const early = run.spawnEnemy('rat', 30, 0).maxHp;
    run.time = 15 * 60;
    expect(run.spawnEnemy('rat', 30, 0).maxHp).toBeGreaterThan(early * 5);
  });
});

describe('enemy attacks', () => {
  it('a bunny announces its charge, commits to a line and is harmless while dizzy', () => {
    const run = newRun(1);
    run.enemies.length = 0;
    const p = run.players[0];
    p.weapons.length = 0;
    const e = run.spawnEnemy('bunny', p.x + 8, p.z);
    e.timer = 0;
    run.step([]);
    expect([e.act, bites(e)]).toEqual(['windup', false]);
    while (e.act === 'windup') run.step([]);
    expect([e.act, bites(e)]).toEqual(['charge', true]);
    const line = e.facing;
    p.z += 12;
    while (e.act === 'charge') run.step([]);
    expect(e.facing).toBe(line);
    expect([e.act, bites(e)]).toEqual(['rest', false]);
    expect(p.hp).toBe(p.stats.maxHp);
  });

  it.each([['standing still', false, true], ['jumping over it', true, false]])('a bear stomp against someone %s', (_, jump, hurts) => {
    const run = newRun(1);
    run.enemies.length = 0;
    const p = run.players[0];
    p.weapons.length = 0;
    const e = run.spawnEnemy('bear', p.x + 4.4, p.z);
    e.timer = 0;
    run.step([]);
    expect(run.hazards).toHaveLength(1);
    while (run.hazards.length) {
      const left = run.hazards[0].total - run.hazards[0].age;
      run.step([act({ jump: jump && left < 0.25 && p.grounded })]);
      run.enemies.splice(1);
    }
    expect(p.hp < p.stats.maxHp).toBe(hurts);
  });
});

describe('the boss', () => {
  it.each([[1, ['taiga']], [1.6, ['taiga', 'kobe']]] as const)('arrives once at 20 minutes, close enough to fight (x%d)', (tougher, cats) => {
    const run = nearBoss(...cats);
    until(run, BOSS_TIME - 0.1);
    expect(run.boss).toBeUndefined();
    expect(waves(run)).toEqual(['boss-soon']);
    until(run, BOSS_TIME + 0.1);
    expect(waves(run)).toEqual(['boss-soon', 'boss']);
    const boss = run.boss!;
    expect(boss.maxHp).toBeCloseTo(ENEMIES.vacuum.hp * tougher);
    expect(Math.min(...run.players.map((p) => Math.hypot(p.x - boss.x, p.z - boss.z)))).toBeLessThan(26);
    until(run, BOSS_TIME + 5);
    expect(run.enemies.filter((e) => e.type === 'vacuum')).toHaveLength(1);
  });

  it('uses all three attacks in turn', () => {
    const run = nearBoss();
    run.players[0].weapons.length = 0;
    const used = new Set<string>();
    until(run, BOSS_TIME + 25, () => {
      if (run.boss?.act === 'charge') used.add('charge');
      if (run.boss?.act === 'suck') used.add('suck');
      if (run.hazards.some((h) => h.kind === 'dust')) used.add('dust');
    });
    expect([...used].sort()).toEqual(['charge', 'dust', 'suck']);
  });

  it('beating it wins the Run and stops the clock until the players decide', () => {
    const run = nearBoss();
    until(run, BOSS_TIME + 1);
    beat(run);
    expect(run.phase).toBe('victory');
    const { time } = run;
    run.step([]);
    expect(run.time).toBe(time);
  });

  it('a last hit still wins when the last cat falls in the same moment', () => {
    const run = nearBoss();
    until(run, BOSS_TIME + 1);
    fallWithBoss(run);
    expect(run.phase).toBe('victory');
    // Nobody is left standing, so the Run ends there.
    run.continueEndless();
    expect(run).toMatchObject({ phase: 'victory', canContinue: false, endless: false });
  });
});

describe('Endless Mode', () => {
  function endless(...cats: Parameters<typeof newRun>[1][]): Run {
    const run = nearBoss(...cats);
    until(run, BOSS_TIME + 1);
    beat(run);
    run.continueEndless();
    return run;
  }

  it('only starts from a victory', () => {
    const run = newRun(1);
    run.continueEndless();
    expect(run.endless).toBe(false);
  });

  it('keeps the Build and brings a fallen partner back', () => {
    const run = nearBoss('taiga', 'kobe');
    run.give(run.players[0], 'yarn');
    until(run, BOSS_TIME + 1);
    run.players[1].downed = true;
    beat(run);
    run.continueEndless();
    expect([run.phase, run.endless]).toEqual(['active', true]);
    expect(run.players[0].weapons.map((w) => w.id)).toContain('yarn');
    expect(run.players[1].downed).toBe(false);
    expect(run.players[1].hp).toBeGreaterThan(0);
  });

  it('keeps escalating: bigger surges and a tougher boss every time', () => {
    const run = endless();
    run.events.length = 0;
    const surges: number[] = [];
    let newest = 0;
    let said = 0;
    until(run, BOSS_TIME + 4.5 * 60, () => {
      const now = waves(run).filter((w) => w !== 'boss-soon').length;
      if (now > said) surges.push(run.enemies.filter((e) => e.id > newest).length);
      said = now;
      newest = Math.max(newest, ...run.enemies.map((e) => e.id));
    });
    // Sieges and stampedes take turns, so the third compares with the first.
    expect(surges).toHaveLength(3);
    expect(surges[2]).toBeGreaterThan(surges[0]);
    until(run, BOSS_TIME + 5 * 60 + 3);
    expect(run.boss!.maxHp).toBeCloseTo(ENEMIES.vacuum.hp * 1.8);
    beat(run);
    // No second victory screen: the Run simply goes on.
    pickAny(run);
    expect(run.phase).toBe('active');
    expect(run.waves.bossesBeaten).toBe(2);
  });

  it('ends when the last cat falls together with a returning boss', () => {
    const run = endless();
    until(run, BOSS_TIME + 5 * 60 + 3);
    fallWithBoss(run);
    expect(run.phase).toBe('defeat');
  });

  it.each([[['taiga']], [['taiga', 'kobe']]] as const)('ends in defeat like any other Run (%s)', (cats) => {
    const run = endless(...cats);
    overwhelm(run);
    expect(run.phase).toBe('defeat');
  });
});

describe('Experience on a crowded forest floor', () => {
  it('never strands new Experience far away once the ground is full', () => {
    const run = newRun(1);
    for (let i = 0; i < 350; i++) run.dropExperience(60, 60, 1);
    for (let i = 0; i < 50; i++) run.dropExperience(4, 4, 1);
    expect(run.gems.length).toBeLessThanOrEqual(350);
    expect(run.gems.filter((g) => g.x === 4)).toHaveLength(50);
    expect(run.gems.reduce((sum, g) => sum + g.value, 0)).toBe(400);
  });
});
