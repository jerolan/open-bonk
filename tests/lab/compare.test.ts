import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Comparison } from '../../lab/compare.ts';
import { drive } from '../../lab/pilot.ts';
import { fromPreset } from '../../lab/preset.ts';
import { createRun } from '../../lab/setup.ts';
import { OFFICIAL } from '../../src/sim/balance.ts';

const FRAGILE = 'tests/lab/presets/fragile-boss.json';
const preset = readFileSync(FRAGILE, 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'bonk-compare-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const NODE = ['--experimental-transform-types', '--disable-warning=ExperimentalWarning', 'scripts/lab-compare.ts'];
const cli = (...args: string[]) => spawnSync(process.execPath, [...NODE, ...args], { encoding: 'utf8' });

describe('comparing a preset with the official rules', () => {
  it('writes the same report every time, with paired seeds and its own limits', () => {
    const [one, two] = ['one.json', 'two.json'].map((name) => {
      const json = join(dir, name);
      const text = execFileSync(process.execPath, [...NODE, '--preset', FRAGILE, '--seeds', '3-8', '--sample', '4', '--seconds', '60', '--json', json], { encoding: 'utf8', stdio: 'pipe' });
      return { text, json: readFileSync(json, 'utf8') };
    });
    expect(two).toEqual(one);
    const result: Comparison = JSON.parse(one.json);
    expect(result).toMatchObject({ seeds: [3, 4, 5, 6], character: 'taiga', policy: 'strategic', seconds: 60, scenario: { id: 'boss', version: 1 }, overrides: { 'enemies.vacuum.hp': 2000 } });
    for (const side of ['official', 'candidate'] as const) {
      expect(result.runs[side].map((r) => r.seed)).toEqual([3, 4, 5, 6]);
      const { victory, defeat, unfinished } = result.summary[side].outcomes;
      expect(victory + defeat + unfinished).toBe(4);
      for (const r of result.runs[side]) {
        expect(r.bossAt).toBeCloseTo(OFFICIAL.progression.bossTime, 0);
        expect(r.earned).toBe(r.defeats * OFFICIAL.economy.perDefeat);
        expect(Object.values(r.loot).reduce((a, b) => a + b)).toBe(r.chests);
      }
    }
    // A boss with a thirteenth of its health falls sooner in every pair.
    expect(result.metrics.bossBeatenAfter.change).toMatchObject({ pairs: 4, lower: 4 });
    expect(one.text).toContain('`enemies.vacuum.hp` = 2000 (official 26000)');
    expect(one.text).toContain('4 paired Runs');
    expect(one.text).toContain('does not show that a rule is fair or fun for people');
  }, 60_000);

  it('finds no difference where there is none', () => {
    const same = join(dir, 'same.json');
    writeFileSync(same, JSON.stringify({ ...JSON.parse(preset), overrides: {} }));
    const { status } = cli('--preset', same, '--sample', '2', '--seconds', '20', '--json', join(dir, 'aa.json'));
    expect(status).toBe(0);
    const { runs }: Comparison = JSON.parse(readFileSync(join(dir, 'aa.json'), 'utf8'));
    expect(runs.candidate).toEqual(runs.official);
  }, 60_000);

  it('refuses what is wrong before playing, and writes nothing', () => {
    const bad = join(dir, 'bad.json');
    writeFileSync(bad, preset.replace('2000', '-1'));
    const json = join(dir, 'never.json');
    const refused: [string[], string][] = [
      [[], '--preset is missing'],
      [['--preset', bad], 'health must be between'],
      [['--preset', join(dir, 'missing.json')], 'ENOENT'],
      [['--preset', FRAGILE, '--seeds', '5-2'], 'is not a range'],
      [['--preset', FRAGILE, '--seeds', '1,1'], 'listed twice'],
      [['--preset', FRAGILE, '--seeds', '1-3', '--sample', '9'], 'asks for 9 seeds'],
      [['--preset', FRAGILE, '--sample', '0'], '--sample must be'],
      [['--preset', FRAGILE, '--policy', 'genius'], '--policy must be'],
      [['--preset', FRAGILE, '--saves'], 'Unknown option'],
    ];
    for (const [args, reason] of refused) {
      const { status, stderr, stdout } = cli(...args, '--json', json);
      expect(stderr, args.join(' ')).toContain(reason);
      expect(status).toBe(1);
      expect(stdout).toBe('');
    }
    expect(existsSync(json)).toBe(false);
  }, 60_000);
});

// How a case found in the lab becomes a regression test: its preset, and what must happen.
describe('the shared preset with a fragile boss', () => {
  const { setup } = fromPreset(preset, 'any');

  it('makes this boss weaker and leaves how it arrives alone', () => {
    const run = createRun(setup);
    const official = createRun({ ...setup, overrides: {} });
    for (const r of [run, official]) drive(r, 'strategic', 3.5);
    expect(run.boss?.maxHp).toBe(2000);
    expect(official.boss?.maxHp).toBe(OFFICIAL.enemies.vacuum.hp);
    expect([run.boss?.x, run.boss?.z]).toEqual([official.boss?.x, official.boss?.z]);
  });
});
