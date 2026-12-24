export const STEP = 1 / 60;

export type CharacterId = 'taiga';
export type WeaponId = 'claws';
export type PassiveId = 'catnip' | 'paws' | 'zoomies' | 'whiskers' | 'hiss';
export type InstantId = 'snack' | 'boo' | 'shiny';
export type UpgradeId = WeaponId | PassiveId | InstantId;
export type EnemyId = 'rat';

/** One player's intent for one simulation step. Movement is already in world space. */
export interface PlayerInput {
  moveX: number;
  moveZ: number;
  jump: boolean;
  dodge: boolean;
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
}

export interface WeaponState {
  id: WeaponId;
  level: number;
  cooldown: number;
  /** Attacks made so far; some levels change every nth one. */
  swings: number;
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
  scale: number;
  flash: number;
  age: number;
  /** Seconds until this enemy can bite again. */
  attack: number;
  dead: boolean;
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
  | { type: 'blast'; player: number; x: number; y: number; z: number; reach: number }
  | { type: 'levelup'; level: number };
