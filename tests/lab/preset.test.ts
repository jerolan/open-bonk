import { describe, expect, it } from 'vitest';
import { InvalidSetup } from '../../lab/catalog.ts';
import { toSetup, valuesOf } from '../../lab/draft.ts';
import { drive } from '../../lab/pilot.ts';
import { fromPreset, observe, toPreset } from '../../lab/preset.ts';
import { createRun, type Setup } from '../../lab/setup.ts';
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

  it('describes a tuned Run without pretending that it began that way', () => {
    const run = createRun(setup);
    const startedAt = run.time;
    drive(run, 'idle', 1);
    const at = run.time;
    const tuned = retune(run, setup, { 'economy.perDefeat': 9 });
    const text = toPreset(tuned.setup, 'a', observe(run, startedAt, { asked: 2, reached: 1.987 }, setup.overrides, [{ at, overrides: tuned.setup.overrides }]));
    expect(JSON.parse(text)).toMatchObject({
      format: 'open-bonk-lab', version: 1, build: 'a', character: 'wallenna', seed: 91, scenario: { id: 'boss', version: 1 }, overrides: { 'economy.perDefeat': 9 },
      about: expect.stringContaining('not a replay'),
      observed: { clock: 398, played: 1, level: 48, chestsBought: 10, speed: { asked: 2, reached: 1.99 }, begunWith: setup.overrides, changes: [{ at: 398, overrides: { 'economy.perDefeat': 9 } }] },
    });
    expect(fromPreset(text, 'a').setup).toEqual(tuned.setup);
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
    expect(altered({ build: 5 })).toHaveLength(1);
    expect(altered({ observed: 5 })).toEqual(['The observations are malformed.']);
  });
});
