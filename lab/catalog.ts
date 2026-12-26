import { freeze, OFFICIAL, type Balance } from '../src/sim/balance.ts';
import { CHARACTERS, ENEMIES, UPGRADES } from '../src/sim/content.ts';
import { LOOT } from '../src/sim/loot.ts';

/** What a person needs to know to change one number. */
interface Field {
  label: string;
  description: string;
  unit: string;
  min: number;
  max: number;
  integer?: boolean;
  /** Decided when a Run begins, so changing it later would mean nothing or something misleading. */
  restart?: boolean;
}

export type Domain = keyof Balance;

export interface Parameter extends Field {
  /** Where it lives in `OFFICIAL`, such as `progression.bossTime`. */
  path: string;
  domain: Domain;
  name: string;
}

export const DOMAINS: Record<Domain, string> = {
  characters: 'Characters',
  weapons: 'Weapons',
  passives: 'Passives',
  loot: 'Loot Items',
  enemies: 'Enemies',
  rarity: 'Rarity',
  economy: 'Economy',
  progression: 'Progression',
};

/** The same shape as the balance, so a number without an explanation does not compile. */
type Explained<T> = T extends number ? Field : { readonly [K in keyof T]: Explained<T[K]> };

const field = (label: string, unit: string, min: number, max: number, description: string, more: Pick<Field, 'integer' | 'restart'> = {}): Field => ({ label, unit, min, max, description, ...more });
const WHOLE = { integer: true };
const RESTART = { restart: true };

const damage = (what = 'Each hit, before what the player adds.', label = 'damage') => field(label, 'HP', 0, 1000, what);
const rest = field('cooldown', 's', 0.1, 20, 'Rest between two attacks, before Catnip and Purr Coil.');
const added = (label: string, max: number, description: string) => field(label, 'fraction', 0, max, description);
const odds = (tier: string) => field(tier, 'weight', 0, 1000, `How often ${tier} loot comes out, relative to the other tiers.`);
const tiers = { Common: odds('Common'), Rare: odds('Rare'), Epic: odds('Epic'), Legendary: odds('Legendary') };

const character = {
  maxHp: field('maximum health', 'HP', 1, 5000, 'Health at the start and the most it can hold, before Tuna Can.', RESTART),
  speed: field('speed', 'm/s', 1, 30, 'How fast it runs.'),
  damage: field('damage', 'multiplier', 0, 50, 'Applied to everything it does.'),
  cooldown: field('cooldown', 'multiplier', 0.1, 5, 'Applied to the rest of every Weapon. Less is faster.'),
  area: field('attack size', 'multiplier', 0.1, 5, 'Applied to the reach of every attack.'),
  critChance: field('critical chance', 'chance', 0, 1, 'Chance of double damage, multiplied by Luck.'),
  pickupRadius: field('pickup range', 'm', 0.5, 40, 'How close Experience must be to fly to it.'),
  dodgeCooldown: field('dodge delay', 's', 0.3, 20, 'Time between two dodges.'),
  luck: field('Luck', 'multiplier', 0.1, 20, 'Improves critical chance, lucky pickups and the Rarity of its own loot.'),
  regen: field('healing', 'HP/s', 0, 500, 'Health it recovers all the time.'),
};

const enemy = {
  hp: field('health', 'HP', 1, 1_000_000, 'Health at the first second of a Run. Applies to those that arrive afterwards.'),
  speed: field('speed', 'm/s', 0, 20, 'Walking speed at the first second of a Run. Charges have their own.'),
  damage: field('damage', 'HP', 0, 1000, 'Each bite or attack at the first second of a Run.'),
  xp: field('Experience', 'XP', 0, 10_000, 'What it leaves when beaten.', WHOLE),
  push: field('push', 'multiplier', 0, 3, 'How much of every push it feels. 0 cannot be moved or slowed.'),
};
const crowdEnemy = {
  ...enemy,
  share: field('share of the crowd', 'chance', 0, 0.5, 'Chance that a newcomer is one of these, once they appear. Guards and packs use double.'),
};

const CATALOG: Explained<Balance> = {
  characters: { cabesita: character, kobe: character, taiga: character, wallenna: character },
  weapons: {
    claws: { cooldown: rest, damage: damage(), spinDamage: damage('The full spin of level 5.', 'spin damage') },
    jabs: { cooldown: rest, damage: damage('Each of the many jabs in a burst.') },
    amulet: { cooldown: rest, damage: damage('Each bounce of a coin.') },
    slam: { cooldown: rest, damage: damage('Each flop and aftershock.'), waveDamage: damage('Each shock wave of level 5.', 'wave damage') },
    yarn: { cooldown: rest, damage: damage('Each touch of a ball.') },
    hairball: {
      cooldown: rest,
      damage: damage('Where the hairball lands.'),
      puddleDamage: damage('Every 0.4 s inside a puddle.', 'puddle damage'),
      burstDamage: damage('A puddle that dries up at level 5.', 'burst damage'),
    },
    tornado: { cooldown: rest, damage: damage('Every 0.25 s inside a tornado. Its swipes use the damage of Claws.') },
    fortune: { cooldown: rest, damage: damage('Each coin, before it bounces.'), splitDamage: damage('Each coin thrown off by another one.', 'split damage') },
    meteors: { cooldown: rest, damage: damage('Each burning rock. Its flop uses the damage of Belly Flop.') },
  },
  passives: {
    catnip: { cooldown: field('cooldown', 'multiplier', 0.1, 1, 'Applied to the rest of every Weapon, once per level.') },
    paws: { area: added('attack size', 3, 'Added to the size of every attack per level.') },
    zoomies: {
      speed: added('speed', 2, 'Added to the speed per level.'),
      dodgeCooldown: field('dodge delay', 'multiplier', 0.1, 1, 'Applied to the time between dodges, once per level.'),
      damageBase: damage('Hitting an enemy with a dodge, before levels.', 'base dodge damage'),
      damage: damage('Added to dodge damage per level.', 'dodge damage'),
    },
    whiskers: { pickup: added('pickup range', 10, 'Added to the pickup range per level.') },
    hiss: { damage: damage('Added to the blast per level.') },
    tuna: {
      maxHp: field('maximum health', 'HP', 0, 1000, 'Added to maximum health per level.', RESTART),
      regen: field('healing', 'HP/s', 0, 100, 'Added to healing per level.'),
    },
    post: { damage: added('damage', 10, 'Added to all damage per level.') },
    bell: { luck: field('Luck', 'multiplier', 0, 10, 'Added to Luck per level.') },
    springs: { damageBase: damage('Landing from a jump, before levels.', 'base landing damage'), damage: damage('Added to landing damage per level.', 'landing damage') },
  },
  loot: {
    fang: { damage: added('damage', 10, 'Added to all damage per stack.') },
    sock: { speed: added('speed', 2, 'Added to the speed per stack.') },
    tuft: { pickup: field('pickup range', 'm', 0, 20, 'Added to the pickup range per stack.') },
    glass: { crit: field('critical chance', 'chance', 0, 1, 'Added to critical chance per stack, before Luck.') },
    coil: { rate: added('attack rate', 5, 'Added to the attack rate per stack.') },
    moss: { regen: field('healing', 'HP/s', 0, 100, 'Added to healing per stack.') },
    ripple: { area: added('attack size', 3, 'Added to the size of every attack per stack.') },
    wax: { dodge: added('dodge delay', 0.3, 'Taken off the time between dodges per stack. Three stacks must leave some.') },
    drum: { damage: damage('The blast of every dodge, per stack.') },
    hive: { seekers: field('seekers', 'shots', 0, 20, 'Thrown every third use of a Weapon, per stack.', WHOLE), damage: damage('Each touch of a seeker.') },
    frost: { seconds: field('slowness', 's', 0, 10, 'How long enemies stay slow, per stack.'), range: field('reach', 'm', 0, 30, 'How far it slows enemies.') },
    halo: { balls: field('orbiters', 'shots', 1, 40, 'With the first stack. Every other stack adds one.', WHOLE), damage: damage('Each touch of an orbiter.') },
    comet: { damage: damage('The blast of every second use of a Weapon, per stack.') },
    quill: { count: field('quills', 'shots', 0, 60, 'Thrown by every jump, per stack.', WHOLE), damage: damage('Each enemy that a quill goes through.') },
  },
  enemies: { rat: enemy, bunny: crowdEnemy, toadstool: crowdEnemy, bear: crowdEnemy, vacuum: enemy },
  rarity: {
    random: tiers,
    gong: tiers,
    luckWeight: field('Weight of Luck', 'multiplier', 0, 1, 'How strongly Luck above 1 favors everything better than Common.'),
    legendaryChest: field('Legendary Chest', 'chance', 0, 1, 'Chance that a Chest of the forest is Legendary. The first one never is.', RESTART),
    luckyDrop: field('Lucky pickup', 'chance', 0, 1, 'Chance that an enemy leaves five times its Experience, multiplied by Luck.'),
  },
  economy: {
    perDefeat: field('Run Currency per defeat', 'currency', 0, 1000, 'Earned from every enemy, whatever its type.', WHOLE),
    firstChest: field('First Chest', 'currency', 0, 100_000, 'Price of the first Chest of a Run.', WHOLE),
    priceStep: field('Price step', 'currency', 0, 10_000, 'Added to the price for every Chest already bought.', WHOLE),
    priceAcceleration: field('Price acceleration', 'currency', 0, 10_000, 'Added to the price times the square of the Chests already bought.', WHOLE),
    legendaryPremium: field('Legendary premium', 'currency', 0, 100_000, 'Added to the price of a Legendary Chest.', WHOLE),
  },
  progression: {
    bossTime: field('Boss arrival', 's', 15, 3600, 'When the first boss arrives. Waves, enemy strength and prices keep following the Run clock.', RESTART),
    bossReturns: field('Boss return', 's', 15, 3600, 'In Endless Mode, time from one defeated boss to the next one. Settled when a boss falls, so a change made after that waits for another one.'),
    bossGrowth: field('Boss growth', 'multiplier', 1, 20, 'Health of every boss compared with the one before.'),
    spawnBase: field('Newcomers', 'enemies/s', 0, 50, 'How many arrive at the first second of a Run.'),
    spawnGrowth: field('Newcomers per minute', 'enemies/s', 0, 10, 'Added to the newcomers every minute.'),
    maxEnemies: field('Most enemies', 'enemies', 0, 1000, 'No more ordinary enemies arrive while there are this many.', WHOLE),
    cycleSeconds: field('Pressure cycle', 's', 1, 600, 'A calm part and a peak, over and over.'),
    calmSeconds: field('Calm part', 's', 0, 600, 'How much of every cycle is calm.'),
    calmPressure: field('Calm pressure', 'multiplier', 0, 10, 'Applied to the newcomers in the calm part.'),
    peakPressure: field('Peak pressure', 'multiplier', 0, 10, 'Applied to the newcomers in the rest of the cycle.'),
    bossPressure: field('Pressure beside a boss', 'multiplier', 0, 10, 'Applied to the newcomers while a boss is standing.'),
    toughness: added('Toughness per minute', 10, 'Added to the health of enemies every minute. Applies to those that arrive afterwards.'),
    toughnessCurve: added('Toughness curve', 5, 'Added to the health of enemies times the square of the minutes.'),
    menace: added('Menace per minute', 10, 'Added to the damage of enemies every minute.'),
    haste: added('Haste per minute', 1, 'Added to the speed of enemies every minute.'),
    hasteMax: added('Most haste', 3, 'The most that haste ever adds.'),
    experienceBase: field('First level', 'XP', 1, 10_000, 'Experience for the first Level-up.'),
    experienceStep: field('Level step', 'XP', 0, 1000, 'Added for every level.'),
    experienceCurve: field('Level curve', 'XP', 0, 1000, 'Added for every level to the power of 1.8.'),
  },
};

const NAMES: Partial<Record<Domain, Record<string, { name: string }>>> = {
  characters: CHARACTERS,
  weapons: UPGRADES,
  passives: UPGRADES,
  loot: Object.fromEntries(LOOT.map((item) => [item.id, item])),
  enemies: ENEMIES,
  rarity: { random: { name: 'Random Chest' }, gong: { name: 'Gong Chest' } },
};

export const PARAMETERS: readonly Parameter[] = (Object.keys(DOMAINS) as Domain[]).flatMap((domain) =>
  Object.entries<Field | Record<string, Field>>(CATALOG[domain]).flatMap(([key, entry]) => {
    if ('label' in entry && typeof entry.label === 'string') return { ...(entry as Field), domain, name: entry.label, path: `${domain}.${key}` };
    const owner = NAMES[domain]![key].name;
    return Object.entries(entry as Record<string, Field>).map(([leaf, f]) => ({ ...f, domain, name: `${owner}: ${f.label}`, path: `${domain}.${key}.${leaf}` }));
  }),
);

/** Temporary values by path. */
export type Overrides = Readonly<Record<string, number>>;

/** Says everything that is wrong at once. Nothing was applied. */
export class InvalidSetup extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join('\n'));
  }
}

const BY_PATH = new Map(PARAMETERS.map((p) => [p.path, p]));

export const read = (balance: Balance, path: string): number =>
  path.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], balance) as number;

/** The official balance with some numbers replaced. Throws `InvalidSetup` unless it makes sense as a whole. */
export function configure(overrides: Overrides): Balance {
  const entries = Object.entries(overrides);
  const problems = entries.flatMap(([path, value]) => check(path, value) ?? []);
  if (problems.length) throw new InvalidSetup(problems);
  if (!entries.length) return OFFICIAL;
  const balance = structuredClone(OFFICIAL) as Balance;
  for (const [path, value] of entries) {
    const keys = path.split('.');
    const last = keys.pop()!;
    const home = keys.reduce<Record<string, unknown>>((at, key) => at[key] as Record<string, unknown>, balance);
    home[last] = value;
  }
  const conflicts = relate(balance);
  if (conflicts.length) throw new InvalidSetup(conflicts);
  return freeze(balance) as Balance;
}

function check(path: string, value: unknown): string | undefined {
  const p = BY_PATH.get(path);
  if (!p) return `Unknown parameter "${path}".`;
  if (typeof value !== 'number' || !Number.isFinite(value)) return `${p.name} must be a number.`;
  if (p.integer && !Number.isInteger(value)) return `${p.name} must be a whole number.`;
  if (value < p.min || value > p.max) return `${p.name} must be between ${p.min} and ${p.max}${bare(p.unit) ? '' : ` ${p.unit}`}.`;
  return undefined;
}

const bare = (unit: string) => ['multiplier', 'fraction', 'chance', 'weight'].includes(unit);

/** What no single number can break on its own. */
function relate({ rarity, enemies, progression }: Balance): string[] {
  const problems: string[] = [];
  if (progression.calmSeconds > progression.cycleSeconds) problems.push('Calm part cannot last longer than Pressure cycle.');
  for (const [name, table] of [['Random Chest', rarity.random], ['Gong Chest', rarity.gong]] as const) {
    if (!Object.values(table).some((weight) => weight > 0)) problems.push(`${name} needs at least one Rarity with a weight above 0.`);
  }
  if (enemies.bunny.share + enemies.toadstool.share + enemies.bear.share > 0.5) problems.push('The shares of the crowd cannot add up to more than 0.5, because guards and packs use double.');
  return problems;
}