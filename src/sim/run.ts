import { CHARACTERS, ENEMIES } from './content.ts';
import { SpatialGrid } from './grid.ts';
import { Rng } from './rng.ts';
import {
  IDLE,
  STEP,
  type CharacterId,
  type Enemy,
  type EnemyId,
  type Gem,
  type Player,
  type PlayerInput,
  type RunEvent,
  type WeaponState,
} from './types.ts';
import { createWorld, type World } from './world.ts';

export type RunPhase = 'active' | 'defeat';

export interface RunOptions {
  seed: number;
  players: { character: CharacterId }[];
}

const GRAVITY = 26;
const JUMP_SPEED = 10.5;
const PLAYER_RADIUS = 0.5;
const DODGE_TIME = 0.26;
const DODGE_SPEED = 19;
const DODGE_COOLDOWN = 1.3;
/** How close a partner must stay to revive a Downed player. */
export const REVIVE_RANGE = 3;
/** Seconds for the first revival; the second takes twice as long, and so on. */
const REVIVE_TIME = 2.5;
const MAX_ENEMIES = 420;
const MAX_GEMS = 350;

/**
 * One Run, independent from rendering and devices. Everything observable happens
 * through `step`, so the browser and the tests play by the same rules.
 */
export class Run {
  readonly seed: number;
  readonly world: World = createWorld();
  readonly players: Player[];
  readonly enemies: Enemy[] = [];
  readonly gems: Gem[] = [];
  /** Presentation events since the caller last cleared them. */
  readonly events: RunEvent[] = [];
  phase: RunPhase = 'active';
  time = 0;
  xp = 0;
  kills = 0;

  private readonly spawnRng: Rng;
  private readonly combatRng: Rng;
  private readonly grid = new SpatialGrid<Enemy>();
  private nextEnemyId = 1;
  /** Starts with a couple of rats so the first fight arrives within seconds. */
  private spawnBudget = 2;

  constructor(options: RunOptions) {
    this.seed = options.seed;
    this.spawnRng = Rng.stream(options.seed, 'spawn');
    this.combatRng = Rng.stream(options.seed, 'combat');
    this.players = options.players.map((p, i) => this.createPlayer(i, p.character, options.players.length));
  }

  step(inputs: readonly PlayerInput[]): void {
    if (this.phase !== 'active') return;
    this.time += STEP;
    this.spawnWave();
    this.grid.rebuild(this.enemies);
    for (const p of this.players) this.movePlayer(p, inputs[p.id] ?? IDLE);
    this.reviveDowned();
    this.moveEnemies();
    for (const p of this.players) if (!p.downed) this.useWeapons(p);
    this.moveGems();
    this.sweepDead();
    if (this.players.every((p) => p.downed)) this.phase = 'defeat';
  }

  /** Adds an enemy at a position. The spawner uses this; scenarios may too. */
  spawnEnemy(type: EnemyId, x: number, z: number): Enemy {
    const def = ENEMIES[type];
    const y = this.world.height(x, z);
    const enemy: Enemy = {
      id: this.nextEnemyId++,
      type,
      x,
      y,
      z,
      prevX: x,
      prevY: y,
      prevZ: z,
      kx: 0,
      kz: 0,
      facing: 0,
      hp: def.hp,
      maxHp: def.hp,
      radius: def.radius,
      scale: 1,
      flash: 0,
      age: 0,
      attack: 0,
      dead: false,
    };
    this.enemies.push(enemy);
    return enemy;
  }

  private createPlayer(id: number, character: CharacterId, count: number): Player {
    const def = CHARACTERS[character];
    const x = count > 1 ? (id - (count - 1) / 2) * 5 : 0;
    const y = this.world.height(x, 0);
    return {
      id,
      character,
      x,
      y,
      z: 0,
      prevX: x,
      prevY: y,
      prevZ: 0,
      vy: 0,
      facing: Math.PI,
      moving: false,
      grounded: true,
      coyote: 0,
      jumpBuffer: 0,
      dodgeTime: 0,
      dodgeCooldown: 0,
      dodgeX: 0,
      dodgeZ: 0,
      hp: def.stats.maxHp,
      invulnerable: 0,
      downed: false,
      revival: 0,
      downs: 0,
      stats: { ...def.stats },
      weapons: [{ id: def.startingItem, level: 1, cooldown: 0.6 }],
      kills: 0,
      damageDealt: 0,
    };
  }

  // --- Movement -----------------------------------------------------------

  private movePlayer(p: Player, input: PlayerInput): void {
    p.prevX = p.x;
    p.prevY = p.y;
    p.prevZ = p.z;
    p.invulnerable = Math.max(0, p.invulnerable - STEP);
    p.dodgeCooldown = Math.max(0, p.dodgeCooldown - STEP);
    p.dodgeTime = Math.max(0, p.dodgeTime - STEP);
    p.jumpBuffer = input.jump ? 0.14 : Math.max(0, p.jumpBuffer - STEP);
    p.coyote = p.grounded ? 0.1 : Math.max(0, p.coyote - STEP);

    let mx = 0;
    let mz = 0;
    if (!p.downed) {
      const length = Math.hypot(input.moveX, input.moveZ);
      const scale = length > 1 ? 1 / length : 1;
      mx = input.moveX * scale;
      mz = input.moveZ * scale;
      p.moving = length > 0.05;
      if (p.moving) p.facing = Math.atan2(mx, mz);
      if (input.dodge && p.dodgeCooldown === 0) {
        p.dodgeTime = DODGE_TIME;
        p.dodgeCooldown = DODGE_COOLDOWN;
        p.dodgeX = Math.sin(p.facing);
        p.dodgeZ = Math.cos(p.facing);
        p.invulnerable = Math.max(p.invulnerable, DODGE_TIME + 0.1);
        this.events.push({ type: 'dodge', player: p.id });
      }
      if (p.jumpBuffer > 0 && p.coyote > 0) {
        p.vy = JUMP_SPEED;
        p.grounded = false;
        p.coyote = 0;
        p.jumpBuffer = 0;
        this.events.push({ type: 'jump', player: p.id });
      }
    } else {
      p.moving = false;
    }

    if (p.dodgeTime > 0) {
      p.x += p.dodgeX * DODGE_SPEED * STEP;
      p.z += p.dodgeZ * DODGE_SPEED * STEP;
    } else {
      p.x += mx * p.stats.speed * STEP;
      p.z += mz * p.stats.speed * STEP;
    }

    const floor = this.collide(p);
    p.vy -= GRAVITY * STEP;
    p.y += p.vy * STEP;
    if (p.y <= floor || (p.grounded && p.vy <= 0 && p.y - floor < 0.35)) {
      p.y = floor;
      p.vy = 0;
      p.grounded = true;
    } else {
      p.grounded = false;
    }
  }

  /** Keeps a player in bounds and out of solid obstacles; returns the floor height. */
  private collide(p: Player): number {
    const limit = this.world.radius - 1;
    const d = Math.hypot(p.x, p.z);
    if (d > limit) {
      p.x *= limit / d;
      p.z *= limit / d;
    }
    let floor = this.world.height(p.x, p.z);
    for (const o of this.world.obstacles) {
      const dx = p.x - o.x;
      const dz = p.z - o.z;
      const reach = o.radius + PLAYER_RADIUS;
      const d2 = dx * dx + dz * dz;
      if (d2 >= reach * reach) continue;
      const top = this.world.height(o.x, o.z) + o.height;
      if (p.y >= top - 0.35) {
        floor = Math.max(floor, top);
        continue;
      }
      const dist = Math.sqrt(d2) || 0.001;
      p.x = o.x + (dx / dist) * reach;
      p.z = o.z + (dz / dist) * reach;
    }
    return Math.max(floor, this.world.height(p.x, p.z));
  }

  private reviveDowned(): void {
    for (const p of this.players) {
      if (!p.downed) continue;
      const helped = this.players.some((o) => !o.downed && Math.hypot(o.x - p.x, o.z - p.z) <= REVIVE_RANGE);
      const change = STEP / (REVIVE_TIME * p.downs);
      p.revival = Math.min(1, Math.max(0, p.revival + (helped ? change : -change / 2)));
      if (p.revival < 1) continue;
      p.downed = false;
      p.revival = 0;
      p.hp = p.stats.maxHp * 0.5;
      p.invulnerable = 2;
      this.events.push({ type: 'revived', player: p.id });
      // Clears breathing room so the revived player is not caught at once.
      this.grid.near(p.x, p.z, 7, (e) => {
        const d = Math.hypot(e.x - p.x, e.z - p.z) || 1;
        e.kx += ((e.x - p.x) / d) * 22;
        e.kz += ((e.z - p.z) / d) * 22;
      });
    }
  }

  private nearestPlayer(x: number, z: number): Player | undefined {
    let best: Player | undefined;
    let bestD = Infinity;
    for (const p of this.players) {
      if (p.downed) continue;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private moveEnemies(): void {
    for (const e of this.enemies) {
      e.prevX = e.x;
      e.prevY = e.y;
      e.prevZ = e.z;
      e.age += STEP;
      e.flash = Math.max(0, e.flash - STEP);
      e.attack = Math.max(0, e.attack - STEP);
      const def = ENEMIES[e.type];
      const target = this.nearestPlayer(e.x, e.z);
      if (target) {
        const dx = target.x - e.x;
        const dz = target.z - e.z;
        const d = Math.hypot(dx, dz) || 0.001;
        e.facing = Math.atan2(dx, dz);
        if (d > e.radius + PLAYER_RADIUS * 0.6) {
          e.x += (dx / d) * def.speed * STEP;
          e.z += (dz / d) * def.speed * STEP;
        }
        // Jumping over an enemy is a legitimate way to avoid it.
        if (e.attack === 0 && d < e.radius + PLAYER_RADIUS + 0.15 && target.y - e.y < 1.3) {
          e.attack = 1.1;
          this.hurtPlayer(target, def.damage);
        }
      }
      e.x += e.kx * STEP;
      e.z += e.kz * STEP;
      e.kx *= 0.88;
      e.kz *= 0.88;
      this.separate(e);
      e.y = this.world.height(e.x, e.z);
    }
  }

  private separate(e: Enemy): void {
    this.grid.near(e.x, e.z, e.radius + 1, (o) => {
      if (o === e) return;
      const dx = e.x - o.x;
      const dz = e.z - o.z;
      const min = (e.radius + o.radius) * 0.95;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) return;
      const d = Math.sqrt(d2) || 0.01;
      const push = ((min - d) / d) * 0.25;
      e.x += dx * push;
      e.z += dz * push;
    });
    for (const o of this.world.obstacles) {
      const dx = e.x - o.x;
      const dz = e.z - o.z;
      const min = e.radius + o.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 0.01;
      // Push out and slide sideways so chasers flow around trees.
      e.x = o.x + (dx / d) * min - (dz / d) * 0.03;
      e.z = o.z + (dz / d) * min + (dx / d) * 0.03;
    }
  }

  // --- Combat -------------------------------------------------------------

  private useWeapons(p: Player): void {
    for (const w of p.weapons) {
      w.cooldown -= STEP;
      if (w.cooldown <= 0 && this.slash(p, w)) w.cooldown = 0.85 * p.stats.cooldown;
    }
  }

  private slash(p: Player, _w: WeaponState): boolean {
    const reach = 3.4 * p.stats.area;
    const target = this.nearestEnemy(p.x, p.z, reach + 0.6);
    if (!target) return false;
    const angle = Math.atan2(target.x - p.x, target.z - p.z);
    const arc = Math.PI * 0.75;
    this.grid.near(p.x, p.z, reach + 2, (e) => {
      const dx = e.x - p.x;
      const dz = e.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > reach + e.radius) return;
      const turn = Math.atan2(Math.sin(Math.atan2(dx, dz) - angle), Math.cos(Math.atan2(dx, dz) - angle));
      if (Math.abs(turn) <= arc / 2) this.hurtEnemy(e, 12 * p.stats.damage, p, dx / (d || 1), dz / (d || 1), 7);
    });
    this.events.push({ type: 'slash', player: p.id, x: p.x, y: p.y + 0.7, z: p.z, angle, arc, reach });
    return true;
  }

  private nearestEnemy(x: number, z: number, range: number): Enemy | undefined {
    let best: Enemy | undefined;
    let bestD = range;
    this.grid.near(x, z, range + 2, (e) => {
      if (e.dead) return;
      const d = Math.hypot(e.x - x, e.z - z) - e.radius;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    });
    return best;
  }

  private hurtEnemy(e: Enemy, base: number, p: Player, kx: number, kz: number, knock: number): void {
    if (e.dead) return;
    const crit = this.combatRng.chance(p.stats.critChance);
    const amount = base * (crit ? 2 : 1);
    e.hp -= amount;
    e.flash = 0.12;
    e.kx += kx * knock;
    e.kz += kz * knock;
    p.damageDealt += amount;
    this.events.push({ type: 'hit', x: e.x, y: e.y + 1, z: e.z, amount, crit });
    if (e.hp > 0) return;
    e.dead = true;
    p.kills++;
    this.kills++;
    this.events.push({ type: 'kill', x: e.x, y: e.y, z: e.z, enemy: e.type });
    this.dropGem(e.x, e.z, ENEMIES[e.type].xp);
  }

  private hurtPlayer(p: Player, amount: number): void {
    if (p.invulnerable > 0 || p.downed) return;
    p.hp = Math.max(0, p.hp - amount);
    p.invulnerable = 0.7;
    this.events.push({ type: 'hurt', player: p.id, amount });
    if (p.hp === 0) {
      p.downed = true;
      p.downs++;
      this.events.push({ type: 'downed', player: p.id });
    }
  }

  private sweepDead(): void {
    let kept = 0;
    for (const e of this.enemies) if (!e.dead) this.enemies[kept++] = e;
    this.enemies.length = kept;
  }

  // --- Experience ---------------------------------------------------------

  private dropGem(x: number, z: number, value: number): void {
    if (this.gems.length >= MAX_GEMS) {
      this.gems[this.combatRng.int(this.gems.length)].value += value;
      return;
    }
    this.gems.push({ x, y: this.world.height(x, z) + 0.5, z, value, age: 0, target: -1 });
  }

  private moveGems(): void {
    let kept = 0;
    for (const g of this.gems) {
      g.age += STEP;
      if (g.target < 0 && g.age > 0.25) {
        for (const p of this.players) {
          if (!p.downed && Math.hypot(p.x - g.x, p.z - g.z) < p.stats.pickupRadius) g.target = p.id;
        }
      }
      let taken = false;
      if (g.target >= 0) {
        const p = this.players[g.target];
        const dx = p.x - g.x;
        const dy = p.y + 0.6 - g.y;
        const dz = p.z - g.z;
        const d = Math.hypot(dx, dy, dz);
        const move = (12 + g.age * 4) * STEP;
        if (d <= move + 0.4) {
          taken = true;
          this.xp += g.value;
          this.events.push({ type: 'pickup', player: p.id, x: g.x, y: g.y, z: g.z });
        } else {
          g.x += (dx / d) * move;
          g.y += (dy / d) * move;
          g.z += (dz / d) * move;
        }
      }
      if (!taken) this.gems[kept++] = g;
    }
    this.gems.length = kept;
  }

  // --- Spawning -----------------------------------------------------------

  private spawnWave(): void {
    const minutes = this.time / 60;
    this.spawnBudget += (0.4 + minutes * 0.8) * (this.players.length > 1 ? 1.6 : 1) * STEP;
    while (this.spawnBudget >= 1) {
      this.spawnBudget -= 1;
      if (this.enemies.length >= MAX_ENEMIES) continue;
      const around = this.spawnRng.pick(this.players.filter((p) => !p.downed));
      const angle = this.spawnRng.range(0, Math.PI * 2);
      const distance = this.spawnRng.range(17, 24);
      let x = around.x + Math.sin(angle) * distance;
      let z = around.z + Math.cos(angle) * distance;
      const d = Math.hypot(x, z);
      if (d > this.world.radius - 2) {
        // Mirror through the player instead of stacking enemies on the border.
        x = around.x - Math.sin(angle) * distance;
        z = around.z - Math.cos(angle) * distance;
      }
      this.spawnEnemy('rat', x, z);
    }
  }
}
