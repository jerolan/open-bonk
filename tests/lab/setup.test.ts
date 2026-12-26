import { describe, expect, it } from 'vitest';
import { InvalidSetup } from '../../lab/catalog.ts';
import { toSetup } from '../../lab/draft.ts';
import { createRun, type Setup } from '../../lab/setup.ts';
import { OFFICIAL } from '../../src/sim/balance.ts';
import { Run } from '../../src/sim/run.ts';
import { drive } from '../../lab/pilot.ts';

const problems = (setup: unknown): readonly string[] => {
  try {
    createRun(setup as Setup);
  } catch (e) {
    if (e instanceof InvalidSetup) return e.problems;
    throw e;
  }
  return [];
};

describe('an experiment', () => {
  it('without changes plays exactly like the released game', () => {
    const ordinary = new Run({ seed: 12, players: [{ character: 'kobe' }] });
    const experiment = createRun({ character: 'kobe', seed: 12, scenario: 'baseline', overrides: {} });
    expect(drive(experiment, 'strategic', 90)).toEqual(drive(ordinary, 'strategic', 90));
    expect(experiment.enemies).toEqual(ordinary.enemies);
    expect(experiment.players).toEqual(ordinary.players);
  });

  it('names every problem of a setup and starts nothing', () => {
    expect(problems({ character: 'dog', seed: -1, scenario: 'moon', overrides: { 'progression.bossTime': 1 } })).toEqual([
      'Unknown Character "dog".',
      'Seed must be a whole number between 0 and 2147483647.',
      'Unknown scenario "moon".',
      'Boss arrival must be between 15 and 3600 s.',
    ]);
  });
});

describe('what was typed', () => {
  const typed = (value: string) => toSetup({ character: 'taiga', seed: '7', scenario: 'boss', values: { 'progression.bossTime': value } });

  it('becomes a setup that holds only the changes', () => {
    expect(typed(' 90 ')).toEqual({ character: 'taiga', seed: 7, scenario: 'boss', overrides: { 'progression.bossTime': 90 } });
    expect(typed(String(OFFICIAL.progression.bossTime)).overrides).toEqual({});
  });

  it('never guesses a number', () => {
    for (const value of ['', ' ', '90s', '1e2', '0x5a', '9 0', 'Infinity', '9,5']) expect(problems(typed(value))).toEqual(['Boss arrival must be a number.']);
    expect(problems(toSetup({ character: 'taiga', seed: '', scenario: 'baseline', values: {} }))).toEqual(['Seed must be a whole number between 0 and 2147483647.']);
  });
});
