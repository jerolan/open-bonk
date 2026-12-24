import { CHARACTERS, INSTANTS, PASSIVES, UPGRADES, WEAPONS } from './content.ts';
import type { Rng } from './rng.ts';
import type { PassiveId, Player, Stats, UpgradeId, WeaponId } from './types.ts';

/** One card of a Level-up. `level` is the level the player would reach. */
export interface Choice {
  id: UpgradeId;
  level: number;
}

export interface LevelUpOffer {
  options: Choice[];
  /** Index of the chosen option, or -1 while the player decides. */
  picked: number;
}

const CHOICES = 3;

export const passiveLevel = (p: Player, id: PassiveId) => p.passives[id] ?? 0;

export function upgradeLevel(p: Player, id: UpgradeId): number {
  if (id in WEAPONS) return p.weapons.find((w) => w.id === id)?.level ?? 0;
  return p.passives[id as PassiveId] ?? 0;
}

/** Every Upgrade this player could still take. */
function eligible(p: Player): UpgradeId[] {
  const ids = [...Object.keys(WEAPONS), ...Object.keys(PASSIVES)] as UpgradeId[];
  return ids.filter((id) => upgradeLevel(p, id) < UPGRADES[id].levels.length);
}

/** Three different options. One-time treats only fill in for a finished Build. */
export function rollOffer(p: Player, rng: Rng): LevelUpOffer {
  const treats = rng.shuffle(Object.keys(INSTANTS) as UpgradeId[]);
  const ids = [...rng.shuffle(eligible(p)), ...treats].slice(0, CHOICES);
  return { options: ids.map((id) => ({ id, level: upgradeLevel(p, id) + 1 })), picked: -1 };
}

/** Adds a Weapon or Passive level to one player's Build. */
export function grant(p: Player, id: UpgradeId): void {
  if (id in WEAPONS) {
    const owned = p.weapons.find((w) => w.id === id);
    if (owned) owned.level++;
    else p.weapons.push(createWeapon(id as WeaponId));
  } else if (id in PASSIVES) {
    p.passives[id as PassiveId] = passiveLevel(p, id as PassiveId) + 1;
    const before = p.stats.maxHp;
    p.stats = deriveStats(p);
    p.hp += p.downed ? 0 : Math.max(0, p.stats.maxHp - before);
  }
}

export const createWeapon = (id: WeaponId) => ({ id, level: 1, cooldown: 0.6, swings: 0, echoes: 0, echoIn: 0 });

/** Always computed from the Character and the Build, so effects cannot pile up twice. */
export function deriveStats(p: Pick<Player, 'character' | 'passives'>): Stats {
  const stats = { ...CHARACTERS[p.character].stats };
  const level = (id: PassiveId) => p.passives[id] ?? 0;
  stats.cooldown *= 0.76 ** level('catnip');
  stats.area *= 1 + 0.25 * level('paws');
  stats.speed *= 1 + 0.1 * level('zoomies');
  stats.dodgeCooldown *= 0.8 ** level('zoomies');
  stats.pickupRadius *= 1 + 0.7 * level('whiskers');
  return stats;
}

/** Experience needed to go from `level` to the next one. */
export const experienceFor = (level: number) => Math.round(4 + (level - 1) * 3 + (level - 1) ** 1.8 * 0.5);
