import { Rng } from './rng.ts';
import type { Run } from './run.ts';
import { STEP, type Enemy, type EnemyId, type WaveMoment } from './types.ts';

/** A sudden crowd, announced to the players. */
interface Surge {
  minute: number;
  what: WaveMoment;
  crowd: Partial<Record<EnemyId, number>>;
}

/** Something new every couple of minutes, before players get too comfortable. */
const SURGES: Surge[] = [
  { minute: 2, what: 'bunnies', crowd: { bunny: 3 } },
  { minute: 3.75, what: 'stampede', crowd: { rat: 24 } },
  { minute: 5.5, what: 'toadstools', crowd: { toadstool: 6 } },
  { minute: 7.5, what: 'stampede', crowd: { rat: 42, bunny: 10 } },
  { minute: 9.5, what: 'bears', crowd: { bear: 3, bunny: 6 } },
  { minute: 11.5, what: 'siege', crowd: { toadstool: 11, bunny: 16 } },
  { minute: 13.5, what: 'stampede', crowd: { rat: 60, bunny: 12, bear: 1 } },
  { minute: 15.5, what: 'siege', crowd: { bear: 3, toadstool: 6 } },
  { minute: 17.5, what: 'siege', crowd: { bear: 4, bunny: 16, toadstool: 4 } },
];

/** Who joins the ordinary crowd, from which minute and up to how many at once. */
const MIX: { type: 'bear' | 'toadstool' | 'bunny'; from: number; most: number }[] = [
  { type: 'bear', from: 9.5, most: 12 },
  { type: 'toadstool', from: 5.5, most: 14 },
  { type: 'bunny', from: 2, most: 60 },
];

/** Endless Mode never runs out: every surge is bigger than the last. */
const endlessSurge = (n: number, minute: number): Surge => ({
  minute,
  what: n % 2 ? 'stampede' : 'siege',
  crowd: n % 2 ? { rat: 50 + n * 8, bunny: 14 + n * 3 } : { bear: 5 + n, toadstool: 8 + n, bunny: 12 + n * 2 },
});

/** Decides who arrives and when. It looks at the clock and the chosen Challenge Modifiers, never at how strong the players are. */
export class Waves {
  bossesBeaten = 0;
  private readonly rng: Rng;
  /** Starts with a couple of rats so the first fight arrives within seconds. */
  private budget = 2;
  private nextSurge: number;
  private nextBoss: number;
  private warned = false;
  /** Minute at which Endless Mode began, and when its next surge is due. */
  private endlessFrom = 0;
  private endlessDue = 0;

  constructor(
    private readonly run: Run,
    seed: number,
  ) {
    this.rng = Rng.stream(seed, 'spawn');
    this.nextBoss = run.balance.progression.bossTime;
    this.nextSurge = SURGES.filter((s) => s.minute * 60 < run.time).length;
  }

  update(): void {
    const { run } = this;
    const minutes = run.time / 60;
    this.trickle(minutes);
    const surge = SURGES[this.nextSurge] ?? (run.endless && !run.boss ? endlessSurge(this.nextSurge - SURGES.length, this.endlessDue) : undefined);
    if (surge && minutes >= surge.minute) {
      this.nextSurge++;
      // Counted from now, so surges held back by a boss never arrive all at once.
      this.endlessDue = minutes + 1.75;
      this.surge(surge.what, surge.crowd);
    }
    if (run.boss) return;
    if (!this.warned && run.time >= this.nextBoss - 12) {
      this.warned = true;
      run.events.push({ type: 'wave', what: 'boss-soon' });
    }
    if (run.time >= this.nextBoss) {
      this.bringBoss();
    }
  }

  /** The next one, if there is a next one, takes a while to be delivered. */
  bossBeaten(): void {
    this.bossesBeaten++;
    this.nextBoss = this.run.time + this.run.balance.progression.bossReturns;
    this.warned = false;
  }

  /** Who a chest guard or pack member is at this point of the Run; `roll` is 0..1. */
  recruit(roll: number): EnemyId {
    const minutes = this.run.time / 60;
    const { enemies } = this.run.balance;
    for (const { type, from } of MIX) if (minutes >= from && (roll -= enemies[type].share * 2) < 0) return type;
    return 'rat';
  }

  startEndless(): void {
    this.endlessFrom = this.run.time / 60;
    this.endlessDue = this.endlessFrom + 0.75;
  }

  /** Moves an enemy left far behind to where it matters again. */
  bringBack(e: Enemy): void {
    const { x, z } = this.edgeOfSight();
    const y = this.run.world.height(x, z);
    Object.assign(e, { x, y, z, prevX: x, prevY: y, prevZ: z, kx: 0, kz: 0, age: 0, act: 'walk', timer: 1.5 });
  }

  private trickle(minutes: number): void {
    const { run } = this;
    const { cycleSeconds, calmSeconds, calmPressure, peakPressure, bossPressure, spawnBase, spawnGrowth, maxEnemies } = run.balance.progression;
    const calm = run.time % cycleSeconds < calmSeconds;
    // The opening stays gentle, and the boss deserves some room.
    const rhythm = minutes < 1 ? 1 : run.boss ? bossPressure : calm ? calmPressure : peakPressure;
    const endless = run.endless ? 1 + (minutes - this.endlessFrom) * 0.12 : 1;
    this.budget += (spawnBase + minutes * spawnGrowth) * rhythm * endless * (run.players.length > 1 ? 1.6 : 1) * run.challenge.quantity * STEP;
    while (this.budget >= 1) {
      this.budget -= 1;
      if (run.enemies.length >= maxEnemies) continue;
      const { x, z } = this.edgeOfSight();
      run.spawnEnemy(this.pick(minutes), x, z);
    }
  }

  private pick(minutes: number): EnemyId {
    let roll = this.rng.next();
    for (const { type, from, most } of MIX) {
      if (minutes < from) continue;
      roll -= this.run.balance.enemies[type].share;
      if (roll < 0) return this.run.enemies.reduce((n, e) => n + +(e.type === type), 0) < most ? type : 'rat';
    }
    return 'rat';
  }

  /** The whole crowd comes from one side, so there is always a way out. */
  private surge(what: WaveMoment, crowd: Surge['crowd']): void {
    const { run } = this;
    const around = this.rng.pick(run.players.filter((p) => !p.downed));
    const from = this.rng.range(0, Math.PI * 2);
    for (const [type, count] of Object.entries(crowd) as [EnemyId, number][]) {
      const total = Math.round(count * (run.players.length > 1 ? 1.5 : 1) * run.challenge.quantity);
      for (let i = 0; i < total && run.enemies.length < run.balance.progression.maxEnemies; i++) {
        const a = from + this.rng.range(-0.75, 0.75);
        const { x, z } = this.inside(around, a, this.rng.range(18, 27));
        run.spawnEnemy(type, x, z);
      }
    }
    run.events.push({ type: 'wave', what });
  }

  private bringBoss(): void {
    const { run } = this;
    const around = this.rng.pick(run.players.filter((p) => !p.downed));
    const { x, z } = this.inside(around, this.rng.range(0, Math.PI * 2), 20);
    const boss = run.spawnEnemy('vacuum', x, z);
    boss.hp = boss.maxHp = run.balance.enemies.vacuum.hp * (run.players.length > 1 ? 1.6 : 1) * run.balance.progression.bossGrowth ** this.bossesBeaten * run.challenge.might;
    boss.timer = 2.5;
    run.events.push({ type: 'wave', what: 'boss' });
  }

  /** Just out of view. Half the time ahead of a running player, so running alone is no escape. */
  private edgeOfSight(): { x: number; z: number } {
    const around = this.rng.pick(this.run.players.filter((p) => !p.downed));
    const ahead = around.moving && this.rng.chance(0.5);
    const angle = ahead ? around.facing + this.rng.range(-0.9, 0.9) : this.rng.range(0, Math.PI * 2);
    return this.inside(around, angle, this.rng.range(17, 24));
  }

  private inside(around: { x: number; z: number }, angle: number, distance: number): { x: number; z: number } {
    const at = (side: number) => ({ x: around.x + Math.sin(angle) * distance * side, z: around.z + Math.cos(angle) * distance * side });
    const spot = at(1);
    // Mirror through the player instead of stacking enemies on the border.
    return Math.hypot(spot.x, spot.z) > this.run.world.radius - 2 ? at(-1) : spot;
  }
}
