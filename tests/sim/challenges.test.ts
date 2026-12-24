import { describe, expect, it } from 'vitest';
import { CHARACTERS } from '../../src/sim/content.ts';
import { Run } from '../../src/sim/run.ts';
import type { CharacterId, ModifierId } from '../../src/sim/types.ts';
import { rewardFor, UNLOCKS } from '../../src/unlocks.ts';
import { pickAny } from './helpers.ts';

const start = (...modifiers: ModifierId[]) => new Run({ seed: 7, players: [{ character: 'taiga' }], modifiers });

/** Counts who arrives in the first minutes around a cat that neither fights nor falls. */
function arrivals(run: Run, seconds: number): number {
  const seen = new Set<number>();
  run.players[0].weapons.length = 0;
  while (run.time < seconds) {
    pickAny(run);
    run.players[0].hp = run.players[0].stats.maxHp;
    run.step([]);
    for (const e of run.enemies) seen.add(e.id);
    run.enemies.length = 0;
    run.gems.length = 0;
  }
  return seen.size;
}

const rat = (run: Run) => run.spawnEnemy('rat', 10, 10)!;

describe('Challenge Modifiers', () => {
  it('leave a Run alone unless chosen', () => {
    const [plain, same] = [new Run({ seed: 7, players: [{ character: 'taiga' }] }), start()];
    expect(same.challenge).toEqual({ quantity: 1, speed: 1, might: 1 });
    expect(rat(same)).toEqual(rat(plain));
  });

  it('Rat Convention brings about half again as many enemies, no tougher', () => {
    const more = arrivals(start('crowded'), 90) / arrivals(start(), 90);
    expect(more).toBeGreaterThan(1.35);
    expect(more).toBeLessThan(1.65);
    expect(rat(start('crowded')).hp).toBe(rat(start()).hp);
  });

  it('Espresso Spill makes enemies cover more ground', () => {
    const travelled = (run: Run) => {
      const e = rat(run);
      const { x, z } = e;
      for (let i = 0; i < 30; i++) run.step([]);
      return Math.hypot(e.x - x, e.z - z);
    };
    expect(travelled(start('espresso')) / travelled(start())).toBeCloseTo(1.3, 1);
  });

  it('Leg Day makes enemies tougher and their bites worse', () => {
    expect(rat(start('legday')).hp / rat(start()).hp).toBeCloseTo(1.5);
    const bite = (run: Run) => {
      const [p] = run.players;
      p.weapons.length = 0;
      run.spawnEnemy('rat', p.x, p.z);
      for (let i = 0; i < 120 && p.hp === p.stats.maxHp; i++) run.step([]);
      return p.stats.maxHp - p.hp;
    };
    expect(bite(start('legday')) / bite(start())).toBeCloseTo(1.5, 1);
  });

  it('can be combined, and count once each', () => {
    expect(start('crowded', 'legday', 'crowded')).toMatchObject({ modifiers: ['crowded', 'legday'], challenge: { quantity: 1.5, speed: 1, might: 1.5 } });
  });
});

describe('Sardines', () => {
  const after = (time: number, bossesBeaten: number, ...modifiers: ModifierId[]) => rewardFor({ time, modifiers, waves: { bossesBeaten } });

  it('reward every Run for the time survived and the bosses beaten', () => {
    expect(after(29, 0)).toEqual({ survival: 0, bosses: 0, bonus: 0, total: 0 });
    expect(after(300, 0).total).toBe(10);
    expect(after(1260, 1)).toEqual({ survival: 42, bosses: 25, bonus: 0, total: 67 });
  });

  it('pay extra only for the Challenge Modifiers that were on', () => {
    expect(after(1200, 0, 'crowded')).toMatchObject({ bonus: 20, total: 60 });
    expect(after(1200, 0, 'crowded', 'espresso', 'legday')).toMatchObject({ bonus: 60, total: 100 });
  });

  it('never shrink while a Run goes on', () => {
    let last = 0;
    for (let t = 0; t < 2000; t += 7) {
      const { total } = after(t, t > 1250 ? 1 : 0, 'legday');
      expect(total).toBeGreaterThanOrEqual(last);
      last = total;
    }
  });
});

describe('Unlocks', () => {
  it('start a Run with another item and nothing stronger', () => {
    for (const { item } of UNLOCKS) {
      if (!item) continue;
      for (const character of Object.keys(CHARACTERS) as CharacterId[]) {
        const own = new Run({ seed: 1, players: [{ character }] }).players[0];
        const other = new Run({ seed: 1, players: [{ character, item }] }).players[0];
        expect(other.weapons).toMatchObject([{ id: item, level: 1 }]);
        expect(other.stats).toEqual(own.stats);
      }
    }
  });
});
