import { WEAPONS } from './content.ts';
import type { Run } from './run.ts';
import { STEP, type Player, type WeaponId, type WeaponState } from './types.ts';

/** Starts one attack. Returns false when there is nothing worth attacking. */
type Attack = (run: Run, p: Player, w: WeaponState) => boolean;

const ATTACKS: Record<WeaponId, Attack> = {
  claws(run, p, w) {
    if (!swipe(run, p, w)) return false;
    if (w.level >= 4) {
      w.echoes = 1;
      w.echoIn = 0.18;
    }
    return true;
  },
};

/** Follow-up hits that a Weapon left pending. */
const ECHOES: Partial<Record<WeaponId, Attack>> = { claws: swipe };

export function useWeapon(run: Run, p: Player, w: WeaponState): void {
  w.cooldown -= STEP;
  if (w.echoes > 0 && (w.echoIn -= STEP) <= 0) {
    w.echoes--;
    w.echoIn = 0.18;
    ECHOES[w.id]?.(run, p, w);
  }
  if (w.cooldown <= 0 && ATTACKS[w.id](run, p, w)) w.cooldown = WEAPONS[w.id].cooldown * p.stats.cooldown;
}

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
