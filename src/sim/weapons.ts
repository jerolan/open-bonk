import { WEAPONS } from './content.ts';
import type { Run } from './run.ts';
import { STEP, type Player, type Shot, type WeaponId, type WeaponState } from './types.ts';

/** Starts one attack. Returns false when there is nothing worth attacking. */
type Attack = (run: Run, p: Player, w: WeaponState) => boolean;

const ATTACKS: Record<WeaponId, Attack> = {
  claws(run, p, w) {
    if (!swipe(run, p, w)) return false;
    if (w.level >= 4) follow(w, 1);
    return true;
  },
  jabs(run, p, w) {
    if (!run.nearestEnemy(p.x, p.z, 8 * p.stats.area)) return false;
    jab(run, p, w);
    follow(w, w.level >= 3 ? 7 : 4);
    return true;
  },
  amulet(run, p, w) {
    if (!run.nearestEnemy(p.x, p.z, 11 * p.stats.area)) return false;
    w.swings++;
    const jackpot = w.level >= 5 && w.swings % 5 === 0;
    const coins = jackpot ? 7 : w.level >= 3 ? 2 : 1;
    for (let i = 0; i < coins; i++) {
      const target = run.nearestEnemy(p.x, p.z, 11 * p.stats.area)!;
      const angle = Math.atan2(target.x - p.x, target.z - p.z) + (i - (coins - 1) / 2) * 0.8;
      shoot(run, p, 'amulet', angle, { speed: 17, life: 1.6, damage: 9, radius: 0.45, knock: 5, hits: w.level >= 2 ? 5 : 3, homing: true, growth: w.level >= 4 ? 1.35 : 1 });
    }
    return true;
  },
  slam(run, p, w) {
    if (!run.nearestEnemy(p.x, p.z, 4 * p.stats.area)) return false;
    pound(run, p, w);
    follow(w, w.level >= 4 ? 2 : w.level >= 3 ? 1 : 0);
    if (w.level >= 5) {
      for (let i = 0; i < 6; i++) {
        shoot(run, p, 'slam', p.facing + (i / 6) * Math.PI * 2, { speed: 13, life: 0.8, damage: 18, radius: 1.1, knock: 12, hits: 99 });
      }
    }
    return true;
  },
};

/** Follow-up hits that a Weapon left pending, and the seconds between them. */
const FOLLOW_UPS: Partial<Record<WeaponId, { every: number; hit: Attack }>> = {
  claws: { every: 0.18, hit: swipe },
  jabs: { every: 0.07, hit: jab },
  slam: { every: 0.32, hit: pound },
};

function follow(w: WeaponState, times: number): void {
  w.echoes = times;
  w.echoIn = FOLLOW_UPS[w.id]!.every;
}

export function useWeapon(run: Run, p: Player, w: WeaponState): void {
  w.cooldown -= STEP;
  if (w.echoes > 0 && (w.echoIn -= STEP) <= 0) {
    const next = FOLLOW_UPS[w.id]!;
    w.echoes--;
    w.echoIn = next.every;
    next.hit(run, p, w);
  }
  if (w.cooldown <= 0 && ATTACKS[w.id](run, p, w)) w.cooldown = WEAPONS[w.id].cooldown * p.stats.cooldown;
}

// --- Claws --------------------------------------------------------------------

function swipe(run: Run, p: Player, w: WeaponState): boolean {
  const reach = (w.level >= 3 ? 4.5 : 3.4) * p.stats.area;
  const target = run.nearestEnemy(p.x, p.z, reach + 0.6);
  if (!target) return false;
  const angle = Math.atan2(target.x - p.x, target.z - p.z);
  w.swings++;
  if (w.level >= 5 && w.swings % 3 === 0) {
    slash(run, p, angle, Math.PI * 2, reach * 1.25, 26, 16);
    return true;
  }
  slash(run, p, angle, Math.PI * 0.75, reach, 12, 7);
  if (w.level >= 2) slash(run, p, angle + Math.PI, Math.PI * 0.75, reach, 12, 7);
  return true;
}

function slash(run: Run, p: Player, angle: number, arc: number, reach: number, damage: number, knock: number): void {
  run.enemiesNear(p.x, p.z, reach, (e, dx, dz, d) => {
    const turn = Math.atan2(dx, dz) - angle;
    if (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) > arc / 2) return;
    run.hurtEnemy(e, damage * p.stats.damage, p, dx / d, dz / d, knock);
  });
  run.events.push({ type: 'slash', player: p.id, x: p.x, y: p.y + 0.7, z: p.z, angle, arc, reach });
}

// --- Quick Jabs -----------------------------------------------------------------

function jab(run: Run, p: Player, w: WeaponState): boolean {
  const target = run.nearestEnemy(p.x, p.z, 9 * p.stats.area);
  const angle = target ? Math.atan2(target.x - p.x, target.z - p.z) : p.facing;
  const jabs = { speed: 21, life: 0.42 * p.stats.area, damage: 4, radius: 0.35, knock: 2.5, hits: w.level >= 2 ? 3 : 1 };
  const wobble = ((w.swings++ % 3) - 1) * 0.1;
  for (const spread of w.level >= 4 ? [-0.4, 0, 0.4] : [0]) shoot(run, p, 'jabs', angle + wobble + spread, jabs);
  if (w.level >= 5 && w.echoes === 0) for (let i = 0; i < 14; i++) shoot(run, p, 'jabs', angle + (i / 14) * Math.PI * 2, jabs);
  return true;
}

// --- Belly Flop -----------------------------------------------------------------

/** The first flop lands on the closest enemy; aftershocks spread from wherever she is. */
function pound(run: Run, p: Player, w: WeaponState): boolean {
  const target = run.nearestEnemy(p.x, p.z, 5 * p.stats.area);
  const angle = target ? Math.atan2(target.x - p.x, target.z - p.z) : p.facing;
  const reach = (w.level >= 2 ? 4.3 : 3.2) * p.stats.area;
  run.blast(p, 'slam', p.x + Math.sin(angle) * 1.4, p.z + Math.cos(angle) * 1.4, reach, 24, 15);
  return true;
}

// --- Shots ----------------------------------------------------------------------

type ShotSpec = Pick<Shot, 'damage' | 'radius' | 'knock' | 'hits' | 'life'> & { speed: number; homing?: boolean; growth?: number };

function shoot(run: Run, p: Player, weapon: WeaponId, angle: number, spec: ShotSpec): void {
  if (run.shots.length >= 400) return;
  const { speed, homing = false, growth = 1, ...rest } = spec;
  const y = run.world.height(p.x, p.z) + 0.8;
  run.shots.push({
    ...rest,
    weapon,
    player: p.id,
    x: p.x,
    y,
    z: p.z,
    prevX: p.x,
    prevY: y,
    prevZ: p.z,
    vx: Math.sin(angle) * speed,
    vz: Math.cos(angle) * speed,
    radius: rest.radius * p.stats.area,
    damage: rest.damage * p.stats.damage,
    homing,
    growth,
    struck: new Set(),
  });
}

export function moveShots(run: Run): void {
  let kept = 0;
  for (const s of run.shots) {
    s.life -= STEP;
    s.prevX = s.x;
    s.prevY = s.y;
    s.prevZ = s.z;
    if (s.homing) home(run, s);
    s.x += s.vx * STEP;
    s.z += s.vz * STEP;
    s.y = run.world.height(s.x, s.z) + 0.8;
    const speed = Math.hypot(s.vx, s.vz) || 1;
    const owner = run.players[s.player];
    run.enemiesNear(s.x, s.z, s.radius, (e) => {
      if (s.hits <= 0 || s.struck.has(e.id)) return;
      s.struck.add(e.id);
      s.hits--;
      run.hurtEnemy(e, s.damage, owner, s.vx / speed, s.vz / speed, s.knock);
      s.damage *= s.growth;
    });
    if (s.hits > 0 && s.life > 0) run.shots[kept++] = s;
  }
  run.shots.length = kept;
}

/** Turns toward the closest enemy it has not hit yet, then back to earlier ones. */
function home(run: Run, s: Shot): void {
  let target = run.nearestEnemy(s.x, s.z, 9, s.struck);
  if (!target && s.struck.size > 1) {
    const last = [...s.struck].at(-1)!;
    s.struck.clear();
    s.struck.add(last);
    target = run.nearestEnemy(s.x, s.z, 9, s.struck);
  }
  if (!target) return;
  const speed = Math.hypot(s.vx, s.vz);
  const dx = target.x - s.x;
  const dz = target.z - s.z;
  const d = Math.hypot(dx, dz) || 0.001;
  // Fresh from a bounce it turns at once; the first throw curves in.
  const grip = s.struck.size ? 0.5 : 0.16;
  s.vx += ((dx / d) * speed - s.vx) * grip;
  s.vz += ((dz / d) * speed - s.vz) * grip;
  const now = Math.hypot(s.vx, s.vz) || 1;
  s.vx *= speed / now;
  s.vz *= speed / now;
}
