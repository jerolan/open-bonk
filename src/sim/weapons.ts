import type { Run } from './run.ts';
import { STEP, type EvolutionId, type Player, type Shot, type ShotLook, type WeaponId, type WeaponState } from './types.ts';
import { passiveLevel } from './upgrades.ts';

/** Starts one attack. Returns false when there is nothing worth attacking. */
type Attack = (run: Run, p: Player, w: WeaponState) => boolean;

const ATTACKS: Record<WeaponId | EvolutionId, Attack> = {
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
      shoot(run, p, 'amulet', angle, { speed: 17, life: 1.6, damage: run.balance.weapons.amulet.damage, radius: 0.45, knock: 5, hits: w.level >= 2 ? 5 : 3, motion: { kind: 'seek' }, growth: w.level >= 4 ? 1.35 : 1 });
    }
    return true;
  },
  slam(run, p, w) {
    if (!run.nearestEnemy(p.x, p.z, 4 * p.stats.area)) return false;
    pound(run, p, w);
    follow(w, w.level >= 4 ? 2 : w.level >= 3 ? 1 : 0);
    if (w.level >= 5) {
      for (let i = 0; i < 6; i++) {
        shoot(run, p, 'slam', p.facing + (i / 6) * Math.PI * 2, { speed: 13, life: 0.8, damage: run.balance.weapons.slam.waveDamage, radius: 1.1, knock: 12, hits: 99 });
      }
    }
    return true;
  },
  yarn(run, p, w) {
    if (!run.nearestEnemy(p.x, p.z, 8 * p.stats.area)) return false;
    ring(run, p, w, w.level >= 3 ? 4 : 2, (w.level >= 2 ? 2.2 : 1.9) * p.stats.area, 3.8);
    if (w.level >= 5) ring(run, p, w, 6, 5.4 * p.stats.area, -2.9);
    w.swings++;
    return true;
  },
  hairball(run, p, w) {
    if (!run.nearestEnemy(p.x, p.z, 10 * p.stats.area)) return false;
    for (let i = 0; i < (w.level >= 3 ? 2 : 1); i++) {
      // Aims past the front row, so the puddle lands where the crowd still has to walk.
      const angle = p.facing + i * Math.PI;
      const ahead = run.nearestEnemy(p.x + Math.sin(angle) * 5, p.z + Math.cos(angle) * 5, 6);
      const target = ahead ?? run.nearestEnemy(p.x, p.z, 10 * p.stats.area)!;
      // Enemies keep coming while it flies, so it lands a little closer.
      const d = Math.hypot(target.x - p.x, target.z - p.z) || 1;
      const reach = Math.max(0, d - 1.8) / d;
      lob(run, p, 'hairball', p.x + (target.x - p.x) * reach, p.z + (target.z - p.z) * reach, 2.5, 0.55);
    }
    return true;
  },

  tornado(run, p, w) {
    const target = run.nearestEnemy(p.x, p.z, 12 * p.stats.area);
    if (!target) return false;
    swipe(run, p, w);
    const angle = Math.atan2(target.x - p.x, target.z - p.z);
    shoot(run, p, 'tornado', angle, { speed: 6.5, life: 3.2, damage: run.balance.weapons.tornado.damage, radius: 1.7, knock: 0, hits: Infinity, motion: { kind: 'seek' }, rehit: 0.25, pull: 0.9 });
    return true;
  },
  fortune(run, p, w) {
    if (!run.nearestEnemy(p.x, p.z, 12 * p.stats.area)) return false;
    w.swings++;
    for (let i = 0; i < 4; i++) {
      const angle = p.facing + ((i + (w.swings % 2) / 2) / 4) * Math.PI * 2;
      shoot(run, p, 'fortune', angle, { speed: 17, life: 1.8, damage: run.balance.weapons.fortune.damage, radius: 0.6, knock: 5, hits: 6, motion: { kind: 'seek' }, growth: 1.2, splits: true });
    }
    return true;
  },
  meteors(run, p, w) {
    if (!run.nearestEnemy(p.x, p.z, 11 * p.stats.area)) return false;
    pound(run, p, w);
    follow(w, 9);
    return true;
  },
};

/** Follow-up hits that a Weapon left pending, and the seconds between them. */
const FOLLOW_UPS: Partial<Record<WeaponId | EvolutionId, { every: number; hit: Attack }>> = {
  claws: { every: 0.18, hit: swipe },
  jabs: { every: 0.07, hit: jab },
  slam: { every: 0.32, hit: pound },
  meteors: { every: 0.09, hit: meteor },
};

/** An evolved Weapon attacks as its Evolution. */
const formOf = (w: WeaponState) => w.evolution ?? w.id;

function follow(w: WeaponState, times: number): void {
  if (!times) return;
  if (!w.echoes) w.echoIn = FOLLOW_UPS[formOf(w)]!.every;
  // A repeated attack adds to what is still pending instead of cutting it off.
  w.echoes = Math.min(w.echoes + times, times * 2);
}

export function useWeapon(run: Run, p: Player, w: WeaponState): void {
  w.cooldown -= STEP;
  if (w.echoes > 0 && (w.echoIn -= STEP) <= 0) {
    const next = FOLLOW_UPS[formOf(w)]!;
    w.echoes--;
    w.echoIn = next.every;
    next.hit(run, p, w);
  }
  if (w.cooldown > 0 || !ATTACKS[formOf(w)](run, p, w)) return;
  w.uses++;
  // Only a Weapon use triggers loot. Its shots, blasts and defeats cannot retrigger it.
  const { hive, comet } = p.loot;
  const { weapons, loot } = run.balance;
  if (hive && w.uses % 3 === 0) {
    const count = hive * loot.hive.seekers;
    for (let i = 0; i < count; i++) {
      shoot(run, p, 'amulet', i * Math.PI * 2 / count, { speed: 19, life: 1.3, damage: loot.hive.damage, radius: 0.5, knock: 3, hits: 3, motion: { kind: 'seek' } });
    }
  }
  if (comet && w.uses % 2 === 0) {
    const target = run.nearestEnemy(p.x, p.z, 14 * p.stats.area) ?? p;
    run.blast(p, 'meteors', target.x, target.z, 3.8 * p.stats.area, loot.comet.damage * comet, 9);
  }
  const rest = weapons[formOf(w)].cooldown * p.stats.cooldown;
  const copycat = passiveLevel(p, 'copycat');
  // The repeated attack counts too, so it never repeats itself.
  const again = copycat > 0 && w.uses % (6 - copycat) === 5 - copycat;
  w.cooldown = again ? Math.min(rest, 0.3) : rest;
}

export function reactLoot(run: Run, p: Player, action: 'dodge' | 'hurt' | 'jump'): void {
  const { loot } = run.balance;
  if (action === 'jump') {
    const count = (p.loot.quill ?? 0) * loot.quill.count;
    for (let i = 0; i < count; i++) {
      shoot(run, p, 'slam', p.facing + i * Math.PI * 2 / count, {
        speed: 14, life: 0.9, damage: loot.quill.damage, radius: 0.6, knock: 6, hits: 3,
      });
    }
    return;
  }
  if (action === 'hurt') {
    const { frost } = p.loot;
    if (!frost) return;
    const reach = loot.frost.range * p.stats.area;
    run.enemiesNear(p.x, p.z, reach, (e) => { e.slowed = Math.max(e.slowed, frost * loot.frost.seconds); });
    run.events.push({ type: 'blast', source: 'hiss', player: p.id, x: p.x, y: p.y + 0.5, z: p.z, reach });
    return;
  }
  const { drum, halo } = p.loot;
  if (drum) run.blast(p, 'slam', p.x, p.z, 4.5 * p.stats.area, loot.drum.damage * drum, 16);
  if (!halo) return;
  const count = loot.halo.balls + halo - 1;
  for (let i = 0; i < count; i++) {
    const angle = i * Math.PI * 2 / count;
    shoot(run, p, 'yarn', angle, {
      speed: 0, life: 1.25, damage: loot.halo.damage, radius: 1, knock: 6, hits: Infinity, rehit: 0.4,
      motion: { kind: 'orbit', distance: 2.6, angle, spin: 6 },
    });
  }
}

// --- Claws --------------------------------------------------------------------

function swipe(run: Run, p: Player, w: WeaponState): boolean {
  const reach = (w.level >= 3 ? 4.5 : 3.4) * p.stats.area;
  const target = run.nearestEnemy(p.x, p.z, reach + 0.6);
  if (!target) return false;
  const angle = Math.atan2(target.x - p.x, target.z - p.z);
  const { damage, spinDamage } = run.balance.weapons.claws;
  w.swings++;
  if (w.level >= 5 && w.swings % 3 === 0) {
    slash(run, p, angle, Math.PI * 2, reach * 1.25, spinDamage, 16);
    return true;
  }
  slash(run, p, angle, Math.PI * 0.75, reach, damage, 7);
  if (w.level >= 2) slash(run, p, angle + Math.PI, Math.PI * 0.75, reach, damage, 7);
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
  const jabs = { speed: 21, life: 0.42 * p.stats.area, damage: run.balance.weapons.jabs.damage, radius: 0.35, knock: 2.5, hits: w.level >= 2 ? 3 : 1 };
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
  run.blast(p, 'slam', p.x + Math.sin(angle) * 1.4, p.z + Math.cos(angle) * 1.4, reach, run.balance.weapons.slam.damage, 15);
  return true;
}

// --- Yarn Balls -----------------------------------------------------------------

function ring(run: Run, p: Player, w: WeaponState, balls: number, distance: number, spin: number): void {
  for (let i = 0; i < balls; i++) {
    const angle = (i / balls) * Math.PI * 2 + w.swings * 0.9;
    shoot(run, p, 'yarn', angle, {
      speed: 0,
      life: w.level >= 2 ? 3 : 2.3,
      damage: run.balance.weapons.yarn.damage,
      // Wide enough to also catch what already bites the player.
      radius: w.level >= 2 ? 1.1 : 0.8,
      knock: w.level >= 4 ? 17 : 5,
      hits: Infinity,
      motion: { kind: 'orbit', distance, angle, spin },
      rehit: 0.5,
    });
  }
}

// --- Things that land -------------------------------------------------------------

function lob(run: Run, p: Player, look: ShotLook, x: number, z: number, apex: number, total: number): void {
  const speed = Math.hypot(x - p.x, z - p.z) / total;
  shoot(run, p, look, Math.atan2(x - p.x, z - p.z), { speed, life: total, damage: 0, radius: 0.5, knock: 0, hits: Infinity, motion: { kind: 'lob', apex, total } });
}

/** Rocks spread in a spiral around her, each one drawn to an enemy near its spot. */
function meteor(run: Run, p: Player, w: WeaponState): boolean {
  w.swings++;
  const angle = w.swings * 2.4;
  const distance = 3 + ((w.swings * 0.62) % 1) * 9;
  const x = p.x + Math.sin(angle) * distance;
  const z = p.z + Math.cos(angle) * distance;
  const target = run.nearestEnemy(x, z, 5) ?? { x, z };
  lob(run, p, 'meteors', target.x, target.z, 9, 0.75);
  return true;
}

/** What happens where a shot ends its time. */
const ENDINGS: Partial<Record<ShotLook, (run: Run, s: Shot, p: Player) => void>> = {
  hairball(run, s, p) {
    const level = p.weapons.find((w) => w.id === 'hairball')?.level ?? 1;
    run.blast(p, 'hairball', s.x, s.z, 1.8 * p.stats.area, run.balance.weapons.hairball.damage, 4);
    shoot(run, p, 'puddle', 0, { x: s.x, z: s.z, speed: 0, life: level >= 4 ? 6 : 3, damage: run.balance.weapons.hairball.puddleDamage, radius: level >= 2 ? 2.9 : 2, knock: 0, hits: Infinity, rehit: 0.4, sticky: true });
  },
  puddle(run, s, p) {
    const level = p.weapons.find((w) => w.id === 'hairball')?.level ?? 1;
    if (level >= 5) run.blast(p, 'hairball', s.x, s.z, s.radius * 1.3, run.balance.weapons.hairball.burstDamage, 22);
  },
  meteors: (run, s, p) => run.blast(p, 'meteors', s.x, s.z, 2.9 * p.stats.area, run.balance.weapons.meteors.damage, 14),
};

// --- Shots ----------------------------------------------------------------------

type ShotSpec = Pick<Shot, 'damage' | 'radius' | 'knock' | 'hits' | 'life'> &
  Partial<Pick<Shot, 'x' | 'z' | 'motion' | 'growth' | 'rehit' | 'pull' | 'sticky' | 'splits'>> & { speed: number };

const MAX_SHOTS = 400;

function shoot(run: Run, p: Player, look: ShotLook, angle: number, { speed, ...spec }: ShotSpec): void {
  if (run.shots.length >= MAX_SHOTS) return;
  const { x = p.x, z = p.z } = spec;
  const y = run.world.height(x, z) + 0.8;
  run.shots.push({
    motion: { kind: 'straight' },
    growth: 1,
    rehit: 0,
    pull: 0,
    sticky: false,
    splits: false,
    ...spec,
    look,
    player: p.id,
    x,
    y,
    z,
    prevX: x,
    prevY: y,
    prevZ: z,
    vx: Math.sin(angle) * speed,
    vz: Math.cos(angle) * speed,
    radius: spec.radius * p.stats.area,
    damage: spec.damage * p.stats.damage,
    rehitIn: spec.rehit ?? 0,
    struck: new Set(),
  });
}

export function moveShots(run: Run): void {
  let kept = 0;
  // Shots created on the way join this same pass.
  for (const s of run.shots) {
    const owner = run.players[s.player];
    s.life -= STEP;
    moveShot(run, s, owner);
    if (s.motion.kind !== 'lob') strike(run, s, owner);
    if (s.life <= 0) ENDINGS[s.look]?.(run, s, owner);
    if (s.hits > 0 && s.life > 0) run.shots[kept++] = s;
  }
  run.shots.length = kept;
}

function moveShot(run: Run, s: Shot, owner: Player): void {
  s.prevX = s.x;
  s.prevY = s.y;
  s.prevZ = s.z;
  const { motion } = s;
  if (motion.kind === 'seek') seek(run, s);
  if (motion.kind === 'orbit') {
    motion.angle += motion.spin * STEP;
    s.x = owner.x + Math.sin(motion.angle) * motion.distance;
    s.z = owner.z + Math.cos(motion.angle) * motion.distance;
  } else {
    s.x += s.vx * STEP;
    s.z += s.vz * STEP;
  }
  s.y = run.world.height(s.x, s.z) + 0.8;
  if (motion.kind === 'lob') {
    const t = 1 - Math.max(0, s.life) / motion.total;
    s.y += motion.apex * 4 * t * (1 - t);
  }
}

function strike(run: Run, s: Shot, owner: Player): void {
  if (s.rehit && (s.rehitIn -= STEP) <= 0) {
    s.rehitIn = s.rehit;
    s.struck.clear();
  }
  if (s.pull) {
    run.enemiesNear(s.x, s.z, s.radius * 2.2, (e, dx, dz, d) => {
      const pull = s.pull * run.balance.enemies[e.type].push;
      e.kx -= (dx / d) * pull;
      e.kz -= (dz / d) * pull;
    });
  }
  const speed = Math.hypot(s.vx, s.vz);
  run.enemiesNear(s.x, s.z, s.radius, (e, dx, dz, d) => {
    if (s.sticky) e.slowed = Math.max(e.slowed, 0.2);
    if (s.hits <= 0 || s.struck.has(e.id)) return;
    s.struck.add(e.id);
    s.hits--;
    const [kx, kz] = speed ? [s.vx / speed, s.vz / speed] : [dx / d, dz / d];
    run.hurtEnemy(e, s.damage, owner, kx, kz, s.knock);
    s.damage *= s.growth;
    if (s.splits) {
      const angle = Math.atan2(s.vx, s.vz) + (s.hits % 2 ? 2 : -2);
      shoot(run, owner, 'amulet', angle, { x: e.x, z: e.z, speed: 15, life: 0.9, damage: run.balance.weapons.fortune.splitDamage, radius: 0.45, knock: 3, hits: 2, motion: { kind: 'seek' } });
    }
  });
}

/** Turns toward the closest enemy it has not hit yet, then back to earlier ones. */
function seek(run: Run, s: Shot): void {
  let target = run.nearestEnemy(s.x, s.z, 9, s.struck);
  if (!target && s.struck.size > 1 && !s.rehit) {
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
  const grip = s.struck.size && !s.rehit ? 0.5 : s.rehit ? 0.06 : 0.16;
  s.vx += ((dx / d) * speed - s.vx) * grip;
  s.vz += ((dz / d) * speed - s.vz) * grip;
  const now = Math.hypot(s.vx, s.vz) || 1;
  s.vx *= speed / now;
  s.vz *= speed / now;
}
