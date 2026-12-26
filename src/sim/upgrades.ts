import type { Balance } from './balance.ts';
import { EVOLUTIONS, INSTANTS, PASSIVE_SLOTS, PASSIVES, UPGRADES, WEAPON_SLOTS, WEAPONS } from './content.ts';
import { LOOT } from './loot.ts';
import type { Rng } from './rng.ts';
import type { EvolutionId, PassiveId, Player, Stats, UpgradeId, WeaponId, WeaponState } from './types.ts';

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
  if (id in EVOLUTIONS) return p.weapons.some((w) => w.evolution === id) ? 1 : 0;
  return p.passives[id as PassiveId] ?? 0;
}

/** Every Weapon or Passive level this player could still take. */
function eligible(p: Player): UpgradeId[] {
  const weaponRoom = p.weapons.length < WEAPON_SLOTS;
  const passiveRoom = Object.keys(p.passives).length < PASSIVE_SLOTS;
  const ids = [...Object.keys(WEAPONS), ...Object.keys(PASSIVES)] as UpgradeId[];
  return ids.filter((id) => {
    const level = upgradeLevel(p, id);
    if (level === 0) return id in WEAPONS ? weaponRoom : passiveRoom;
    return level < UPGRADES[id].levels.length;
  });
}

/** The Weapon an Evolution would transform right now, if this player meets its requirements. */
function evolvable(p: Player, id: EvolutionId): WeaponState | undefined {
  const { weapon, passive } = EVOLUTIONS[id];
  if (!passiveLevel(p, passive)) return undefined;
  return p.weapons.find((w) => w.id === weapon && !w.evolution && w.level === WEAPONS[weapon].levels.length);
}

/** The other half of an Evolution, for hints: what this Upgrade combines with. */
export function partnerOf(p: Player, id: UpgradeId): UpgradeId | undefined {
  for (const e of Object.values(EVOLUTIONS)) {
    if (e.weapon === id) return e.passive;
    if (e.passive === id && p.weapons.some((w) => w.id === e.weapon)) return e.weapon;
  }
  return undefined;
}

/**
 * Three different options. Evolutions come first as soon as they are earned;
 * one-time treats only fill in for a finished Build.
 */
export function rollOffer(p: Player, rng: Rng): LevelUpOffer {
  const treats = rng.shuffle(Object.keys(INSTANTS) as UpgradeId[]);
  const evolutions = (Object.keys(EVOLUTIONS) as EvolutionId[]).filter((id) => evolvable(p, id));
  const ids: UpgradeId[] = [...evolutions, ...rng.shuffle(eligible(p)), ...treats].slice(0, CHOICES);
  return { options: ids.map((id) => ({ id, level: upgradeLevel(p, id) + 1 })), picked: -1 };
}

/** Adds a Weapon level, Passive level or Evolution to one player's Build. */
export function grant(p: Player, id: UpgradeId, balance: Balance): void {
  if (id in WEAPONS) {
    const owned = p.weapons.find((w) => w.id === id);
    if (owned) owned.level++;
    else p.weapons.push(createWeapon(id as WeaponId));
  } else if (id in EVOLUTIONS) {
    const weapon = evolvable(p, id as EvolutionId);
    if (weapon) Object.assign(weapon, { evolution: id, cooldown: 0, echoes: 0, swings: 0 });
  } else if (id in PASSIVES) {
    p.passives[id as PassiveId] = passiveLevel(p, id as PassiveId) + 1;
    const before = p.stats.maxHp;
    p.stats = deriveStats(p, balance);
    p.hp += p.downed ? 0 : Math.max(0, p.stats.maxHp - before);
  }
}

export const createWeapon = (id: WeaponId): WeaponState => ({ id, level: 1, evolution: null, cooldown: 0.6, swings: 0, uses: 0, echoes: 0, echoIn: 0 });

/** Always computed from the Character and the Build, so effects cannot pile up twice. */
export function deriveStats(p: Pick<Player, 'character' | 'passives' | 'loot'>, { characters, passives, loot }: Balance): Stats {
  const stats: Stats = { ...characters[p.character] };
  const level = (id: PassiveId) => p.passives[id] ?? 0;
  stats.cooldown *= passives.catnip.cooldown ** level('catnip');
  stats.area *= 1 + passives.paws.area * level('paws');
  stats.speed *= 1 + passives.zoomies.speed * level('zoomies');
  stats.dodgeCooldown *= passives.zoomies.dodgeCooldown ** level('zoomies');
  stats.pickupRadius *= 1 + passives.whiskers.pickup * level('whiskers');
  stats.maxHp += passives.tuna.maxHp * level('tuna');
  stats.regen += passives.tuna.regen * level('tuna');
  stats.damage *= 1 + passives.post.damage * level('post');
  stats.luck += passives.bell.luck * level('bell');
  for (const item of LOOT) item.apply?.(stats, p.loot[item.id] ?? 0, loot);
  return stats;
}

/** Experience needed to go from `level` to the next one. */
export const experienceFor = (level: number, { experienceBase, experienceStep, experienceCurve }: Balance['progression']) =>
  Math.round(experienceBase + (level - 1) * experienceStep + (level - 1) ** 1.8 * experienceCurve);
