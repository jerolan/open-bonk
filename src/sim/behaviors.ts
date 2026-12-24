import { Rng } from './rng.ts';
import type { Run } from './run.ts';
import { STEP, type Enemy, type Player } from './types.ts';
import { ENEMIES } from './content.ts';

/** Bunnies and the boss cover this much ground per second while charging. */
export const CHARGE_SPEED = { bunny: 18, vacuum: 21 };
const BUNNY_CHARGE = 0.65;
const VACUUM_CHARGE = 0.95;
/** Slower than the slowest cat, so running away always works. */
const SUCTION = 4.4;
export const SUCTION_RANGE = 22;

const face = (e: Enemy, target: Player) => {
  e.facing = Math.atan2(target.x - e.x, target.z - e.z);
};

function begin(e: Enemy, act: Enemy['act'], seconds: number): void {
  e.act = act;
  e.timer = seconds;
}

/** How far a charge that is being announced will reach, or 0. */
export function chargeReach(e: Enemy): number {
  if (e.act !== 'windup') return 0;
  if (e.type === 'bunny') return CHARGE_SPEED.bunny * BUNNY_CHARGE;
  return e.type === 'vacuum' && e.next === 'charge' ? CHARGE_SPEED.vacuum * VACUUM_CHARGE : 0;
}

/** Whether touching this enemy hurts right now. Dizzy and announcing enemies are safe. */
export const bites = (e: Enemy) => e.act === 'walk' || e.act === 'charge' || e.act === 'suck';

/** Decides what an enemy does this step and returns its speed along its facing. */
export function behave(run: Run, e: Enemy, target: Player, distance: number): number {
  e.timer = Math.max(0, e.timer - STEP);
  const walk = ENEMIES[e.type].speed * run.haste;
  switch (e.type) {
    case 'rat':
      face(e, target);
      return distance > e.radius + 0.3 ? walk : 0;
    case 'bunny':
      return bunny(e, target, distance, walk);
    case 'toadstool':
      return toadstool(run, e, target, distance, walk);
    case 'bear':
      return bear(run, e, target, distance, walk);
    case 'vacuum':
      return vacuum(run, e, target, distance, walk);
  }
}

/** Winds up, rockets forward in a straight line and then needs a moment. */
function bunny(e: Enemy, target: Player, distance: number, walk: number): number {
  if (e.act === 'walk') {
    face(e, target);
    if (distance < 10 && e.timer === 0) begin(e, 'windup', 0.75);
    return distance > e.radius + 0.3 ? walk : 0;
  }
  if (e.act === 'windup') {
    if (e.timer === 0) begin(e, 'charge', BUNNY_CHARGE);
    return 0;
  }
  if (e.act === 'charge') {
    if (e.timer === 0) begin(e, 'rest', 1.2);
    return CHARGE_SPEED.bunny;
  }
  if (e.timer === 0) begin(e, 'walk', 1.4);
  return 0;
}

/** Keeps its distance and lobs spores at where the player is heading. */
function toadstool(run: Run, e: Enemy, target: Player, distance: number, walk: number): number {
  face(e, target);
  if (e.act === 'windup') {
    if (e.timer > 0) return 0;
    const lead = target.moving ? target.stats.speed * 0.6 : 0;
    run.threaten('spore', e, target.x + Math.sin(target.facing) * lead, target.z + Math.cos(target.facing) * lead, 2.3, 1.2);
    begin(e, 'walk', 3.4);
    return 0;
  }
  if (e.timer === 0 && distance < 17) begin(e, 'windup', 0.5);
  if (distance < 7) return -walk;
  return distance > 12 ? walk : 0;
}

/** Slow and nearly impossible to push. Its stomp can be outrun, dodged or jumped over. */
function bear(run: Run, e: Enemy, target: Player, distance: number, walk: number): number {
  if (e.act === 'walk') {
    face(e, target);
    if (distance < 4.6 && e.timer === 0) {
      run.threaten('stomp', e, e.x, e.z, 5.6, 0.95);
      begin(e, 'windup', 0.95);
    }
    return distance > e.radius + 0.3 ? walk : 0;
  }
  if (e.timer === 0) e.act === 'windup' ? begin(e, 'rest', 0.9) : begin(e, 'walk', 1.6);
  return 0;
}

const ATTACKS = ['charge', 'dust', 'suck'] as const;

/** The final boss: three announced attacks in turn, and all of them worse below half health. */
function vacuum(run: Run, e: Enemy, target: Player, distance: number, walk: number): number {
  const angry = e.hp < e.maxHp / 2;
  if (e.act === 'walk') {
    face(e, target);
    if (e.timer === 0) {
      e.next = ATTACKS[e.moves++ % ATTACKS.length];
      e.repeats = e.next === 'charge' && angry ? 2 : 0;
      begin(e, 'windup', 0.95);
    }
    return distance > e.radius ? walk * (angry ? 1.25 : 1) : 0;
  }
  if (e.act === 'windup') {
    // Follows the player at first, then commits to a direction.
    if (e.timer > 0.45) face(e, target);
    if (e.timer > 0) return 0;
    if (e.next === 'charge') begin(e, 'charge', VACUUM_CHARGE);
    else if (e.next === 'suck') begin(e, 'suck', 2.8);
    else {
      dustStorm(run, e, angry);
      begin(e, 'rest', 1.4);
    }
    return 0;
  }
  if (e.act === 'charge') {
    if (e.timer === 0) {
      if (e.repeats-- > 0) begin(e, 'windup', 0.7);
      else begin(e, 'rest', 1.3);
    }
    return CHARGE_SPEED.vacuum;
  }
  if (e.act === 'suck') {
    face(e, target);
    suck(run, e);
    if (e.timer === 0) begin(e, 'rest', 1.5);
    return 0;
  }
  if (e.timer === 0) begin(e, 'walk', angry ? 1.2 : 2);
  return 0;
}

/** One dust bomb per standing player, the rest around them. */
function dustStorm(run: Run, e: Enemy, angry: boolean): void {
  const rng = new Rng(run.seed + e.moves);
  for (const p of run.players) {
    if (p.downed) continue;
    run.threaten('dust', e, p.x, p.z, 2.7, 1.1);
    const extra = angry ? 9 : 5;
    const turn = rng.range(0, Math.PI * 2);
    for (let i = 0; i < extra; i++) {
      const a = turn + (i / extra) * Math.PI * 2;
      const r = rng.range(4, 9.5);
      run.threaten('dust', e, p.x + Math.sin(a) * r, p.z + Math.cos(a) * r, 2.7, 1.25 + i * 0.09);
    }
  }
}

function suck(run: Run, e: Enemy): void {
  for (const p of run.players) {
    const dx = e.x - p.x;
    const dz = e.z - p.z;
    const d = Math.hypot(dx, dz);
    if (p.downed || d > SUCTION_RANGE || d < 1 || p.dodgeTime > 0) continue;
    p.x += (dx / d) * SUCTION * STEP;
    p.z += (dz / d) * SUCTION * STEP;
  }
}
