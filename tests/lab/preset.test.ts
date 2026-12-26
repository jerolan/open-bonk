import { describe, expect, it } from 'vitest';
import { InvalidSetup, PARAMETERS, read } from '../../lab/catalog.ts';
import { toSetup, valuesOf } from '../../lab/draft.ts';
import { drive } from '../../lab/pilot.ts';
import { change, fromPreset, observe, toPreset } from '../../lab/preset.ts';
import { createRun, type Setup } from '../../lab/setup.ts';
import { OFFICIAL } from '../../src/sim/balance.ts';
import { retune } from '../../lab/tune.ts';

const setup: Setup = { character: 'wallenna', seed: 91, scenario: 'boss', overrides: { 'progression.bossTime': 400, 'weapons.slam.damage': 0.0000005, 'economy.perDefeat': 3 } };
const problems = (text: string): readonly string[] => {
  try {
    fromPreset(text, 'a');
  } catch (e) {
    if (e instanceof InvalidSetup) return e.problems;
    throw e;
  }
  return [];
};
const altered = (change: Record<string, unknown>) => problems(JSON.stringify({ ...JSON.parse(toPreset(setup, 'a')), ...change }));

describe('a preset', () => {
  it('brings back the setup, and the same Run begins and continues from it', () => {
    const { setup: back, notes } = fromPreset(toPreset(setup, 'a'), 'a');
    expect(back).toEqual(setup);
    expect(notes).toEqual([]);
    const [a, b] = [createRun(setup), createRun(back)];
    expect(b.players).toEqual(a.players);
    expect(b.enemies).toEqual(a.enemies);
    expect(drive(b, 'strategic', 15)).toEqual(drive(a, 'strategic', 15));
    // Passing through the fields of the lab loses nothing either.
    expect(toSetup({ character: back.character, seed: String(back.seed), scenario: back.scenario, values: valuesOf(back.overrides) })).toEqual(setup);
  });

  it('begins as the Run began, and only lists what was tuned since', () => {
    const run = createRun(setup);
    const startedAt = run.time;
    drive(run, 'idle', 1);
    const at = run.time;
    const tuned = retune(run, setup, { 'progression.bossTime': 60, 'weapons.slam.damage': 0.0000005 });
    const text = toPreset(setup, 'a', observe(run, startedAt, { asked: 2, reached: 1.987 }, [change(at, setup.overrides, tuned.setup.overrides)], tuned.waiting));
    expect(JSON.parse(text)).toMatchObject({
      format: 'open-bonk-lab', version: 1, build: 'a', character: 'wallenna', seed: 91, scenario: { id: 'boss', version: 1 }, overrides: setup.overrides,
      about: expect.stringContaining('not a replay'),
      observed: {
        clock: 398, played: 1, level: 48, chestsBought: 10, speed: { asked: 2, reached: 1.99 },
        // The reset one shows the official number again.
        changes: [{ at: 398, values: { 'progression.bossTime': 60, 'economy.perDefeat': OFFICIAL.economy.perDefeat } }], waitingForRestart: ['Boss arrival'],
      },
    });
    const { setup: back, notes } = fromPreset(text, 'a');
    expect(createRun(back).time).toBe(startedAt);
    expect(notes).toEqual([expect.stringContaining('changed while that Run was played')]);
  });

  it('can always be read back, however often the Run was tuned', () => {
    const all = (factor: number) => Object.fromEntries(PARAMETERS.filter((p) => !p.integer).map((p) => [p.path, read(OFFICIAL, p.path) * factor]));
    const [a, b] = [all(0.987654321), all(0.98765432)];
    const changes = Array.from({ length: 5000 }, (_, i) => change(i, i % 2 ? b : a, i % 2 ? a : b));
    const text = toPreset(setup, 'a', observe(createRun(setup), 0, { asked: 1 }, changes, []));
    expect(fromPreset(text, 'a').setup).toEqual(setup);
    const { observed } = JSON.parse(text);
    expect(observed.changes.at(-1).at).toBe(4999);
    expect(observed.changes.length).toBeGreaterThan(1);
    expect(observed.changes.length + observed.earlierChangesLeftOut).toBe(5000);
  });

  it('keeps the smallest numbers through the fields of the lab', () => {
    for (const value of [1e-22, 1.25e-7, 5e-324, 0.1, 1000]) {
      const overrides = { 'rarity.random.Common': value };
      expect(toSetup({ character: 'taiga', seed: '1', scenario: 'baseline', values: valuesOf(overrides) }).overrides).toEqual(overrides);
    }
  });

  it('says when the build or the official numbers were others', () => {
    const { notes } = fromPreset(JSON.stringify({ ...JSON.parse(toPreset(setup, 'old')), rules: '0' }), 'new');
    expect(notes).toEqual([expect.stringContaining('Official numbers have changed'), expect.stringContaining('build old, and this is new')]);
  });

  it('is refused whole when it is cut, foreign or from another version', () => {
    const whole = toPreset(setup, 'a');
    for (const text of ['', whole.slice(0, -3), '{', 'x'.repeat(60_000)]) expect(problems(text)).toHaveLength(1);
    for (const text of ['null', '[]', '7', '{}', '{"coins":99}']) expect(problems(text)).toEqual(['This is not a preset of the Debug Lab.']);
    expect(altered({ version: 2 })).toEqual(['This preset has version 2, and this lab reads version 1.']);
    expect(altered({ scenario: { id: 'boss', version: 9 } })).toEqual(['This preset needs version 9 of the Boss scenario, and this lab has version 1.']);
  });

  it('is refused whole when any part has the wrong type or range', () => {
    expect(altered({ scenario: ['boss'] })).toEqual(['The scenario is malformed.']);
    expect(altered({ scenario: { id: 'toString', version: 1 } })).toEqual(['Unknown scenario "toString".']);
    expect(altered({ seed: '91', character: 'dog', overrides: { 'economy.perDefeat': '3' } })).toEqual([
      'Unknown Character "dog".', 'Seed must be a whole number between 0 and 2147483647.', 'Run Currency per defeat must be a number.',
    ]);
    for (const overrides of [null, [], 'x', undefined]) expect(altered({ overrides })).toEqual(['The parameters must be a list of names and numbers.']);
    expect(altered({ overrides: { 'progression.bossTime': 1 } })).toEqual(['Boss arrival must be between 15 and 3600 s.']);
    expect(altered({ overrides: { 'progression.calmSeconds': 90 } })).toEqual(['Calm part cannot last longer than Pressure cycle.']);
    expect(problems(toPreset(setup, 'a').replace('"economy.perDefeat"', '"__proto__"'))).toEqual(['Unknown parameter "__proto__".']);
    expect(altered({ save: {} })).toEqual(['Unknown field "save".']);
    for (const build of [5, '', 'a\n# Heading', 'x'.repeat(81)]) expect(altered({ build })).toEqual(['The preset does not say which build and rules it came from.']);
    for (const character of [{ toString: 1 }, null, ['taiga']]) expect(altered({ character })).toContain('The Character is malformed.');
    for (const version of ['{"toString":1}', '['.repeat(9000) + ']'.repeat(9000)]) {
      expect(problems(toPreset(setup, 'a').replace('"version": 1', `"version": ${version}`))).toEqual(['This preset has a malformed version, and this lab reads version 1.']);
    }
    expect(altered({ observed: 5 })).toEqual(['The observations are malformed.']);
  });
});
