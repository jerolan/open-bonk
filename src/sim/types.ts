import type { Loot, LootItem } from './loot.ts';

export const STEP = 1 / 60;

export type CharacterId = 'cabesita' | 'kobe' | 'taiga' | 'wallenna';
export type WeaponId = 'claws' | 'jabs' | 'amulet' | 'slam' | 'yarn' | 'hairball';
export type EvolutionId = 'tornado' | 'fortune' | 'meteors';
export type PassiveId = 'catnip' | 'paws' | 'zoomies' | 'whiskers' | 'hiss' | 'tuna' | 'post' | 'bell' | 'springs' | 'copycat';
export type InstantId = 'snack' | 'boo' | 'shiny';
export type UpgradeId = WeaponId | EvolutionId | PassiveId | InstantId;
export type EnemyId = 'rat' | 'bunny' | 'toadstool' | 'bear' | 'vacuum';
/** An optional rule that makes a Run harder and more rewarding. */
export type ModifierId = 'crowded' | 'espresso' | 'legday';
/** What an enemy is busy with. Every dangerous move is announced by a `windup`. */
export type EnemyAct = 'walk' | 'windup' | 'charge' | 'suck' | 'rest';

/** One player's intent for one simulation step. Movement is already in world space. */
export interface PlayerInput {
  moveX: number;
  moveZ: number;
  jump: boolean;
  dodge: boolean;
  buy?: boolean;
}

export const IDLE: PlayerInput = { moveX: 0, moveZ: 0, jump: false, dodge: false };

export interface Stats {
  maxHp: number;
  speed: number;
  damage: number;
  /** Multiplies the time between attacks; lower is faster. */
  cooldown: number;
  area: number;
  critChance: number;
  pickupRadius: number;
  /** Seconds between dodges. */
  dodgeCooldown: number;
  /** Multiplies critical hits and the chance of finding better loot. */
  luck: number;
  /** Health recovered per second. */
  regen: number;
}

export interface WeaponState {
  id: WeaponId;
  level: number;
  /** The transformed attack that replaced the original one. */
  evolution: EvolutionId | null;
  cooldown: number;
  /** Attacks made so far; some levels change every nth one. */
  swings: number;
  /** Full attacks made, without counting follow-up hits. */
  uses: number;
  /** Follow-up hits still to come, and seconds until the next. */
  echoes: number;
  echoIn: number;
}

export interface Player {
  id: number;
  character: CharacterId;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  vy: number;
  facing: number;
  moving: boolean;
  grounded: boolean;
  coyote: number;
  jumpBuffer: number;
  /** Mid-air jumps left before touching the ground. */
  airJumps: number;
  /** Airborne because of a jump, not a ledge. */
  leaping: boolean;
  dodgeTime: number;
  dodgeCooldown: number;
  dodgeX: number;
  dodgeZ: number;
  /** Enemies already bonked by the current dodge. */
  dodgeHits: Set<number>;
  hp: number;
  invulnerable: number;
  downed: boolean;
  /** 0..1 while a partner stands close to a Downed player. */
  revival: number;
  /** Times Downed in this Run. Each one makes the next revival slower. */
  downs: number;
  stats: Stats;
  loot: Loot;
  weapons: WeaponState[];
  passives: Partial<Record<PassiveId, number>>;
  kills: number;
  damageDealt: number;
}

export interface Enemy {
  id: number;
  type: EnemyId;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  /** Knockback velocity; decays quickly. */
  kx: number;
  kz: number;
  facing: number;
  hp: number;
  maxHp: number;
  radius: number;
  flash: number;
  age: number;
  /** Seconds until this enemy can bite again. */
  attack: number;
  /** Guards rest until a player comes close or hurts them. */
  asleep: boolean;
  /** Seconds left of being stuck in something sticky. */
  slowed: number;
  /** Discovery that called this enemy, or 0. */
  pack: number;
  act: EnemyAct;
  /** Seconds left of the current act, or until the next attack while walking. */
  timer: number;
  /** The boss's announced attack, how many it has made, and charges still to come. */
  next: 'charge' | 'dust' | 'suck';
  moves: number;
  repeats: number;
  dead: boolean;
}

export type HazardKind = 'spore' | 'stomp' | 'dust';

/** A marked circle on the ground that hurts players when its time is up. */
export interface Hazard {
  kind: HazardKind;
  /** Enemy that made it. */
  source: number;
  x: number;
  y: number;
  z: number;
  /** Where the thing that lands there comes from. */
  fromX: number;
  fromY: number;
  fromZ: number;
  radius: number;
  damage: number;
  age: number;
  total: number;
}

export type WaveMoment = 'bunnies' | 'toadstools' | 'bears' | 'stampede' | 'siege' | 'boss-soon' | 'boss';

/** How a shot travels. */
export type ShotMotion =
  | { kind: 'straight' }
  /** Seeks the next enemy after each hit. */
  | { kind: 'seek' }
  /** Circles its owner. */
  | { kind: 'orbit'; distance: number; angle: number; spin: number }
  /** Flies over everything and only acts where it lands. */
  | { kind: 'lob'; apex: number; total: number };

export type ShotLook = WeaponId | EvolutionId | 'puddle';

/** An attack that lives in the world for a while. */
export interface Shot {
  look: ShotLook;
  player: number;
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vz: number;
  radius: number;
  damage: number;
  knock: number;
  /** Seconds before it disappears. */
  life: number;
  /** Enemies it can still hit. */
  hits: number;
  motion: ShotMotion;
  /** Seconds until it may hit the same enemies again; 0 means never. */
  rehit: number;
  rehitIn: number;
  /** Drags nearby enemies toward its center. */
  pull: number;
  sticky: boolean;
  /** Every hit throws off a smaller coin. */
  splits: boolean;
  /** Damage multiplier applied after each hit. */
  growth: number;
  /** Enemies it may not hit again. */
  struck: Set<number>;
}

export interface Gem {
  x: number;
  y: number;
  z: number;
  value: number;
  age: number;
  /** Player pulling this pickup, or -1. */
  target: number;
}

export type DiscoveryMoment = 'chest' | 'gong' | 'pack-beaten' | 'nap';

/** Things that happened during a step, for presentation only. */
export type RunEvent =
  | { type: 'slash'; player: number; x: number; y: number; z: number; angle: number; arc: number; reach: number }
  | { type: 'hit'; x: number; y: number; z: number; amount: number; crit: boolean }
  | { type: 'kill'; x: number; y: number; z: number; enemy: EnemyId }
  | { type: 'pickup'; player: number; x: number; y: number; z: number }
  | { type: 'hurt'; player: number; amount: number }
  | { type: 'jump'; player: number }
  | { type: 'dodge'; player: number }
  | { type: 'downed'; player: number }
  | { type: 'revived'; player: number }
  | { type: 'blast'; source: UpgradeId; player: number; x: number; y: number; z: number; reach: number }
  | { type: 'wave'; what: WaveMoment }
  | { type: 'burst'; kind: HazardKind; x: number; y: number; z: number; reach: number }
  | { type: 'levelup'; level: number }
  | { type: 'evolved'; player: number; id: EvolutionId }
  | { type: 'discovery'; what: DiscoveryMoment; player: number; x: number; y: number; z: number }
  | { type: 'reward'; player: number; item: LootItem; stacks: number };
