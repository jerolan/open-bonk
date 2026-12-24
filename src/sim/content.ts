import type { CharacterId, EnemyId, EvolutionId, InstantId, ModifierId, PassiveId, Stats, UpgradeId, WeaponId } from './types.ts';

export interface CharacterDef {
  name: string;
  tagline: string;
  startingItem: WeaponId;
  stats: Stats;
}

const BASE: Stats = {
  maxHp: 100,
  speed: 7,
  damage: 1,
  cooldown: 1,
  area: 1,
  critChance: 0.05,
  pickupRadius: 2.6,
  dodgeCooldown: 1.8,
  luck: 1,
  regen: 0,
};

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  cabesita: {
    name: 'Cabesita',
    tagline: 'Scruffy stray with outrageous luck. Finds the best loot.',
    startingItem: 'amulet',
    stats: { ...BASE, luck: 2.5 },
  },
  kobe: {
    name: 'Kobe',
    tagline: 'Slender and very fast. Many tiny hits, little health.',
    startingItem: 'jabs',
    stats: { ...BASE, maxHp: 80, speed: 8.6, dodgeCooldown: 1.45 },
  },
  taiga: {
    name: 'Taiga',
    tagline: 'Good at everything. Judges everyone equally.',
    startingItem: 'claws',
    stats: BASE,
  },
  wallenna: {
    name: 'Wallenna',
    tagline: 'Heavy, slow and furious. Flattens whole crowds.',
    startingItem: 'slam',
    stats: { ...BASE, maxHp: 140, speed: 6.1, damage: 1.1 },
  },
};

export interface UpgradeDef {
  name: string;
  /** What each level does, in the order a player gets them. */
  levels: string[];
}

export const WEAPONS: Record<WeaponId, UpgradeDef & { cooldown: number }> = {
  claws: {
    name: 'Claws',
    cooldown: 0.85,
    levels: [
      'Swipes at whatever is closest.',
      'Also swipes behind you.',
      'Swipes reach much further.',
      'Every attack swipes twice.',
      'Every third swipe is a full spin that sends enemies flying.',
    ],
  },
  jabs: {
    name: 'Quick Jabs',
    cooldown: 1.2,
    levels: [
      'A burst of five quick jabs at the closest enemy.',
      'Jabs go through up to three enemies.',
      'Bursts of eight jabs.',
      'Every jab becomes three, side by side.',
      'Each burst ends with jabs in every direction.',
    ],
  },
  amulet: {
    name: 'Lucky Amulet',
    cooldown: 1.05,
    levels: [
      'Flips a coin that bounces between enemies.',
      'Coins bounce twice more.',
      'Flips two coins at once.',
      'Coins hit harder with every bounce.',
      'Jackpot! Every fifth flip throws seven coins.',
    ],
  },
  slam: {
    name: 'Belly Flop',
    cooldown: 1.9,
    levels: [
      'A heavy flop that flattens everything in front of you.',
      'Flops shake a much larger area.',
      'An aftershock follows every flop.',
      'A second aftershock.',
      'Every flop sends shock waves rolling in all directions.',
    ],
  },
  yarn: {
    name: 'Yarn Balls',
    cooldown: 3.6,
    levels: [
      'Two balls of yarn roll circles around you.',
      'Much bigger balls that roll for longer.',
      'Four balls instead of two.',
      'Yarn sends enemies flying.',
      'A second ring rolls the other way.',
    ],
  },
  hairball: {
    name: 'Hairball',
    cooldown: 2.3,
    levels: [
      'Coughs up a hairball. Its puddle hurts and slows enemies.',
      'Much wider puddles.',
      'Coughs up two at once.',
      'Puddles stay twice as long.',
      'Puddles explode when they dry up.',
    ],
  },
};

/** A maxed Weapon turns into its Evolution once the player also owns the Passive. */
export const EVOLUTIONS: Record<EvolutionId, UpgradeDef & { weapon: WeaponId; passive: PassiveId; cooldown: number }> = {
  tornado: {
    name: 'Cat Tornado',
    weapon: 'claws',
    passive: 'zoomies',
    cooldown: 1.5,
    levels: ['Claws become tornadoes that hunt enemies and suck them in.'],
  },
  fortune: {
    name: 'Fortune Cat',
    weapon: 'amulet',
    passive: 'bell',
    cooldown: 1.15,
    levels: ['Every coin that hits throws off another coin.'],
  },
  meteors: {
    name: 'Meteor Flop',
    weapon: 'slam',
    passive: 'springs',
    cooldown: 1.9,
    levels: ['Every flop rains burning rocks on everything around you.'],
  },
};

/** Room in a Build. Choosing what to leave out is what makes Builds different. */
export const WEAPON_SLOTS = 4;
export const PASSIVE_SLOTS = 5;

export const PASSIVES: Record<PassiveId, UpgradeDef> = {
  catnip: {
    name: 'Catnip',
    levels: ['Attack much more often.', 'Attack even more often.', 'Attack like it is 3 a.m.'],
  },
  paws: {
    name: 'Big Paws',
    levels: ['Every attack covers a larger area.', 'Even larger area.', 'Unreasonably large area.'],
  },
  zoomies: {
    name: 'Zoomies',
    levels: ['Run faster. Dodging bonks everything you pass through.', 'Faster, and the dodge bonks harder.', 'Barely in control. Dodge twice as often.'],
  },
  whiskers: {
    name: 'Long Whiskers',
    levels: ['Experience flies to you from further away.', 'From much further away.', 'From practically everywhere.'],
  },
  hiss: {
    name: 'Hiss',
    levels: ['Getting hurt blasts nearby enemies away.', 'A bigger, louder hiss.', 'A hiss heard across the forest.'],
  },
  tuna: {
    name: 'Tuna Can',
    levels: ['More health, and it slowly comes back.', 'Even more health, back even faster.', 'Practically a second cat.'],
  },
  post: {
    name: 'Scratching Post',
    levels: ['Everything you do hits harder.', 'Hits much harder.', 'Hits absurdly hard.'],
  },
  bell: {
    name: 'Golden Bell',
    levels: ['More critical hits and better loot.', 'Even luckier.', 'The house never wins.'],
  },
  springs: {
    name: 'Springy Paws',
    levels: ['Landing from a jump shakes the ground.', 'Jump again in mid-air and land harder.', 'Two mid-air jumps and huge landings.'],
  },
  copycat: {
    name: 'Copycat',
    levels: ['Every fourth attack happens twice.', 'Every third attack happens twice.', 'Every other attack happens twice.'],
  },
};

/** One-time treats, offered only when a Build has nothing left to improve. */
export const INSTANTS: Record<InstantId, UpgradeDef> = {
  snack: { name: 'Stolen Snack', levels: ['Recover half your health now.'] },
  boo: { name: 'Rude Noise', levels: ['Blast every enemy around you away now.'] },
  shiny: { name: 'Shiny Thing', levels: ['Pull in all Experience on the ground now.'] },
};

export const UPGRADES: Record<UpgradeId, UpgradeDef> = { ...WEAPONS, ...EVOLUTIONS, ...PASSIVES, ...INSTANTS };

export interface ModifierDef {
  name: string;
  text: string;
  /** Extra Sardines, as a fraction of what the Run earns anyway. */
  bonus: number;
  /** Multipliers on what the forest would send without it. */
  quantity: number;
  speed: number;
  might: number;
}

/** Challenge Modifiers. None is needed to see or earn anything. */
export const MODIFIERS: Record<ModifierId, ModifierDef> = {
  crowded: { name: 'Rat Convention', text: 'Half again as many enemies.', bonus: 0.5, quantity: 1.5, speed: 1, might: 1 },
  espresso: { name: 'Espresso Spill', text: 'Every enemy moves much faster.', bonus: 0.5, quantity: 1, speed: 1.3, might: 1 },
  legday: { name: 'Leg Day', text: 'Enemies are tougher and hit harder.', bonus: 0.5, quantity: 1, speed: 1, might: 1.5 },
};

export interface EnemyDef {
  name: string;
  hp: number;
  speed: number;
  damage: number;
  radius: number;
  xp: number;
  /** How much of every push it feels; 0 cannot be moved or slowed. */
  push: number;
  /** Main body color, reused by the pieces it bursts into. */
  color: number;
}

export const ENEMIES: Record<EnemyId, EnemyDef> = {
  rat: { name: 'Gym Rat', hp: 20, speed: 3.7, damage: 5, radius: 0.6, xp: 1, push: 1, color: 0xa898a4 },
  bunny: { name: 'Turbo Bunny', hp: 24, speed: 4, damage: 8, radius: 0.55, xp: 2, push: 1, color: 0xfff0e0 },
  toadstool: { name: 'Rude Toadstool', hp: 40, speed: 2.6, damage: 8, radius: 0.7, xp: 4, push: 0.6, color: 0xb45ae0 },
  bear: { name: 'Hug Bear', hp: 240, speed: 3, damage: 15, radius: 1.25, xp: 14, push: 0.15, color: 0x9a5f38 },
  vacuum: { name: 'Suck-o-Tron 9000', hp: 26000, speed: 3.6, damage: 13, radius: 1.9, xp: 150, push: 0, color: 0xe8433a },
};
