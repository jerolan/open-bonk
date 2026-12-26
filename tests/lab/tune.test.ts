import { describe, expect, it } from 'vitest';
import { InvalidSetup, type Overrides } from '../../lab/catalog.ts';
import { drive } from '../../lab/pilot.ts';
import { createRun, type Setup } from '../../lab/setup.ts';
import { SpeedMeter } from '../../lab/speed.ts';
import { retune } from '../../lab/tune.ts';
import { OFFICIAL } from '../../src/sim/balance.ts';
import { IDLE } from '../../src/sim/types.ts';

const setup = (overrides: Overrides = {}): Setup => ({ character: 'taiga', seed: 6, scenario: 'chest', overrides });
const wait = (run: ReturnType<typeof createRun>, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) run.step([IDLE]);
};

describe('changing a Run in progress', () => {
  it('changes what happens next and nothing that already happened', () => {
    const run = createRun(setup());
    wait(run, 1);
    const { time, currency, enemies: { length }, players: [{ hp, stats }] } = run;
    const { waiting } = retune(run, setup(), { 'economy.perDefeat': 10, 'characters.taiga.damage': 50, 'progression.spawnBase': 0, 'progression.spawnGrowth': 0 });
    expect(waiting).toEqual([]);
    expect(run).toMatchObject({ time, currency, players: [{ hp }] });
    expect(run.enemies).toHaveLength(length);
    expect(run.players[0].stats.damage / stats.damage).toBeCloseTo(50 / OFFICIAL.characters.taiga.damage);

    const target = run.enemies.reduce((near, e) => (Math.hypot(e.x - run.players[0].x, e.z - run.players[0].z) < Math.hypot(near.x - run.players[0].x, near.z - run.players[0].z) ? e : near));
    run.hurtEnemy(target, 1e6, run.players[0], 0, 0, 0);
    expect(run.currency).toBe(currency + 10);
    const seen = Math.max(...run.enemies.map((e) => e.id));
    wait(run, 5);
    expect(run.enemies.every((e) => e.id <= seen)).toBe(true);
  });

  it('keeps what is decided at the start until the next Run', () => {
    const run = createRun(setup());
    const { maxHp } = run.players[0].stats;
    const tuned = retune(run, setup(), { 'progression.bossTime': 181, 'characters.taiga.maxHp': 500, 'economy.perDefeat': 3 });
    expect(tuned.waiting).toEqual(['Taiga: maximum health', 'Boss arrival']);
    expect(run.balance).toMatchObject({ progression: { bossTime: 1200 }, economy: { perDefeat: 3 } });
    expect(run.players[0].stats.maxHp).toBe(maxHp);
    wait(run, 2);
    expect(run.boss).toBeUndefined();

    const next = createRun(tuned.setup);
    expect(next.balance).toMatchObject({ progression: { bossTime: 181 }, economy: { perDefeat: 3 }, characters: { taiga: { maxHp: 500 } } });
    expect(next.players[0].stats.maxHp).toBeGreaterThan(maxHp);
    // Asking again for what already runs leaves nothing waiting.
    expect(retune(next, tuned.setup, tuned.setup.overrides).waiting).toEqual([]);
  });

  it('refuses all of it when any of it is wrong', () => {
    const run = createRun(setup({ 'economy.perDefeat': 4 }));
    const { balance } = run;
    const stats = structuredClone(run.players[0].stats);
    const wrong: Overrides[] = [
      { 'economy.perDefeat': 9, 'progression.calmSeconds': 599 },
      { 'characters.taiga.damage': 9, 'characters.taiga.speed': -1 },
      { 'characters.taiga.damage': 9, 'progression.bossTime': 1 },
      { 'characters.taiga.damage': NaN },
    ];
    for (const overrides of wrong) expect(() => retune(run, setup(), overrides)).toThrow(InvalidSetup);
    expect(run.balance).toBe(balance);
    expect(run.players[0].stats).toEqual(stats);
  });

  it('returns to the official rules, one by one or all together', () => {
    const changed = { 'economy.perDefeat': 4, 'characters.taiga.damage': 9 };
    const run = createRun(setup(changed));
    const one = retune(run, setup(changed), { 'economy.perDefeat': 4 });
    expect(run.balance.characters).toEqual(OFFICIAL.characters);
    expect(run.balance.economy.perDefeat).toBe(4);
    retune(run, one.setup, {});
    expect(run.balance).toBe(OFFICIAL);
    const official = createRun(setup());
    expect(run.players).toEqual(official.players);
    expect(drive(run, 'strategic', 20)).toEqual(drive(official, 'strategic', 20));
  });
});

describe('the reached speed', () => {
  it('comes from the steps that were taken, not from the frames that were shown', () => {
    const meter = new SpeedMeter();
    meter.record(16, 1);
    expect(meter.reached).toBeUndefined();
    // 20 frames per second, 15 steps in each of them.
    for (let i = 0; i < 40; i++) meter.record(50, 15);
    expect(meter.reached!.speed).toBeCloseTo(5);
    expect(meter.reached!.stepsPerSecond).toBeCloseTo(300);
    // A device that only manages 12 of them is slower, whatever was asked.
    for (let i = 0; i < 40; i++) meter.record(50, 12);
    expect(meter.reached!.speed).toBeCloseTo(4);
    meter.reset();
    expect(meter.reached).toBeUndefined();
  });
});
