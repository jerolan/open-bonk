import { describe, expect, it } from 'vitest';
import { OFFICIAL } from '../../src/sim/balance.ts';
import { configure, InvalidSetup, PARAMETERS, read, type Overrides } from '../../lab/catalog.ts';
import { Run } from '../../src/sim/run.ts';
import { drive } from '../sim/pilot.ts';

const taiga = (overrides: Overrides = {}) => new Run({ seed: 4, players: [{ character: 'taiga' }], balance: configure(overrides) });

const problems = (overrides: unknown): readonly string[] => {
  try {
    configure(overrides as Overrides);
  } catch (e) {
    if (e instanceof InvalidSetup) return e.problems;
    throw e;
  }
  return [];
};

describe('the balance of a Run', () => {
  it('is the official one unless something is replaced', () => {
    expect(configure({})).toBe(OFFICIAL);
    expect(new Run({ seed: 1, players: [{ character: 'taiga' }] }).balance).toBe(OFFICIAL);
  });

  it('replaces only what was asked for, and only for that Run', () => {
    const changed = taiga({ 'progression.bossTime': 90 });
    expect(changed.balance.progression.bossTime).toBe(90);
    expect(taiga().balance.progression.bossTime).toBe(1200);
    expect(OFFICIAL.progression.bossTime).toBe(1200);
  });

  it('cannot be edited in place', () => {
    for (const balance of [OFFICIAL, configure({ 'progression.bossTime': 90 })]) {
      expect(() => Object.assign(balance.progression, { bossTime: 1 })).toThrow(TypeError);
    }
  });

  it('keeps every official value within its own limits', () => {
    expect(problems(Object.fromEntries(PARAMETERS.map((p) => [p.path, read(OFFICIAL, p.path)])))).toEqual([]);
  });

  it('rejects a configuration as a whole and says everything that is wrong', () => {
    expect(problems({ 'progression.bossTime': 5, 'progression.moonPhase': 3 })).toEqual([
      'Boss arrival must be between 15 and 3600 s.',
      'Unknown parameter "progression.moonPhase".',
    ]);
    for (const value of [NaN, Infinity, '90', null, undefined]) {
      expect(problems({ 'progression.bossTime': value })).toEqual(['Boss arrival must be a number.']);
    }
    for (const path of ['__proto__.polluted', 'constructor', 'progression', '']) {
      expect(problems(Object.fromEntries([[path, 90]]))).toEqual([`Unknown parameter "${path}".`]);
    }
    expect(OFFICIAL.progression.bossTime).toBe(1200);
  });
});

describe('boss arrival', () => {
  /** Everything observable up to a moment, apart from the boss itself and its warning. */
  function until(run: Run, seconds: number) {
    const moments: string[] = [];
    drive(run, 'strategic', seconds, () => {
      for (const e of run.events) if (e.type === 'wave') moments.push(`${e.what} at ${Math.round(run.time)}`);
    });
    return { moments, time: run.time, level: run.level, xp: run.xp, kills: run.kills, needed: run.experienceNeeded, boss: run.boss, enemies: run.enemies.map((e) => [e.type, e.x, e.z, e.hp]) };
  }

  it('leaves everything before it exactly as it was', () => {
    expect(until(taiga({ 'progression.bossTime': 150 }), 137)).toEqual(until(taiga(), 137));
  });

  it('brings the boss at that time, with the health it always has', () => {
    const early = taiga({ 'progression.bossTime': 60 });
    drive(early, 'strategic', 59);
    expect(early.boss).toBeUndefined();
    drive(early, 'strategic', 2);
    expect(early.boss?.maxHp).toBe(26_000);
    // An ordinary newcomer is as tough as the clock says, not as it would be next to a normal boss.
    expect(early.spawnEnemy('rat', 0, 0).maxHp).toBeCloseTo(20 * (1 + 0.3 * (early.time / 60) + 0.04 * (early.time / 60) ** 2));
  });
});
