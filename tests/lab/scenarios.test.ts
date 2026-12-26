import { describe, expect, it } from 'vitest';
import { drive } from '../../lab/pilot.ts';
import { scenarioOf, SCENARIOS, type ScenarioId } from '../../lab/scenarios.ts';
import { createRun, type Setup } from '../../lab/setup.ts';
import { OFFICIAL } from '../../src/sim/balance.ts';
import { IDLE } from '../../src/sim/types.ts';
import { newRun } from '../sim/new-run.ts';

const IDS = Object.keys(SCENARIOS) as ScenarioId[];
const start = (scenario: ScenarioId, more: Partial<Setup> = {}) => createRun({ character: 'taiga', seed: 6, scenario, overrides: {}, ...more });
const seeds = Array.from({ length: 40 }, (_, i) => i);

describe('every scenario', () => {
  it.each(IDS)('%s begins and continues the same for the same setup', (id) => {
    const [a, b] = [start(id), start(id)];
    expect(a.players).toEqual(b.players);
    expect(a.enemies).toEqual(b.enemies);
    expect(drive(a, 'strategic', 20)).toEqual(drive(b, 'strategic', 20));
    expect(a.players).toEqual(b.players);
    expect(start(id, { seed: 7 }).discoveries.list).not.toEqual(b.discoveries.list);
  });

  it.each(IDS)('%s is set up, not played', (id) => {
    const run = start(id);
    const { clock, level, chests } = scenarioOf(id);
    expect(run).toMatchObject({ time: clock(OFFICIAL), level, purchases: chests, phase: 'active', kills: 0, xp: 0, events: [], endless: false });
    const [p] = run.players;
    expect(p).toMatchObject({ hp: p.stats.maxHp, kills: 0, damageDealt: 0, downed: false });
    expect(Object.values(p.loot).reduce((sum, n) => sum + n, 0)).toBe(chests);
  });

  it('leaves nothing behind for the next ordinary Run', () => {
    const before = JSON.stringify(newRun(6).players);
    for (const id of IDS) drive(start(id), 'strategic', 5);
    expect(JSON.stringify(newRun(6).players)).toBe(before);
  });

  // Twenty simulated minutes take about one on a busy machine.
  it('declares about as much progress as the pilot makes in a whole Run', { timeout: 180_000 }, () => {
    const run = newRun(6, 'taiga');
    for (const id of ['chest', 'crowd', 'boss'] as const) {
      const { clock, level, chests } = scenarioOf(id);
      drive(run, 'strategic', clock(OFFICIAL) - run.time);
      expect(Math.abs(run.level - level), `${id}: level ${run.level}`).toBeLessThanOrEqual(5);
      expect(Math.abs(run.purchases - chests), `${id}: ${run.purchases} Chests`).toBeLessThanOrEqual(2);
    }
  });
});

describe('the scenario', () => {
  const wait = (run: ReturnType<typeof start>, seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) run.step([IDLE]);
  };

  it('boss brings the boss after three seconds, without the crowds of earlier minutes', () => {
    const run = start('boss');
    wait(run, 2.9);
    expect(run.boss).toBeUndefined();
    expect(run.events.filter((e) => e.type === 'wave')).toEqual([{ type: 'wave', what: 'boss-soon' }]);
    wait(run, 0.2);
    expect(run.boss?.maxHp).toBe(OFFICIAL.enemies.vacuum.hp);
  });

  it('boss follows an experimental boss time', () => {
    const run = start('boss', { overrides: { 'progression.bossTime': 90 } });
    expect(run.time).toBe(87);
    wait(run, 3.1);
    expect(run.boss).toBeDefined();
  });

  it('crowd brings its stampede and no earlier one', () => {
    const run = start('crowd');
    run.step([IDLE]);
    expect(run.events.filter((e) => e.type === 'wave')).toEqual([{ type: 'wave', what: 'stampede' }]);
    expect(run.enemies.filter((e) => !e.asleep).length).toBeGreaterThan(125);
  });

  it('chest can be walked to and bought once, for every seed', () => {
    for (const seed of seeds) {
      const run = start('chest', { seed });
      const { purchases, currency } = run;
      for (let i = 0; i < 90 && !run.discoveries.offer(run.players[0]); i++) run.step([{ ...IDLE, moveZ: -1 }]);
      const offer = run.discoveries.offer(run.players[0]);
      expect(offer, `seed ${seed}`).toMatchObject({ name: 'Random Chest', price: currency });
      expect(run.purchases).toBe(purchases);
      run.step([{ ...IDLE, buy: true }]);
      expect(run.purchases).toBe(purchases + 1);
      expect(run.currency).toBeLessThan(offer!.price);
      expect(run.events.filter((e) => e.type === 'reward')).toHaveLength(1);
    }
  });
});
