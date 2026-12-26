import { OFFICIAL, type Balance } from './balance.ts';
import { behave, bites } from './behaviors.ts';
import { CHARACTERS, ENEMIES, EVOLUTIONS, MODIFIERS } from './content.ts';
import { Discoveries } from './discoveries.ts';
import { SpatialGrid } from './grid.ts';
import { Rng } from './rng.ts';
import {
  IDLE,
  STEP,
  type CharacterId,
  type Enemy,
  type EnemyId,
  type EvolutionId,
  type Gem,
  type Hazard,
  type HazardKind,
  type ModifierId,
  type Player,
  type PlayerInput,
  type RunEvent,
  type Shot,
  type UpgradeId,
  type WeaponId,
} from './types.ts';
import { createWeapon, deriveStats, experienceFor, grant, passiveLevel, rollOffer, type LevelUpOffer } from './upgrades.ts';
import { Waves } from './waves.ts';
import { reactLoot, moveShots, useWeapon } from './weapons.ts';
import { createWorld, type World } from './world.ts';

export type RunPhase = 'active' | 'levelup' | 'defeat' | 'victory';

export interface RunOptions {
  seed: number;
  /** `item` replaces the Character's own Starting Item. */
  players: { character: CharacterId; item?: WeaponId | null }[];
  modifiers?: readonly ModifierId[];
  /** Replaces the official rules for this Run only. The released game never does. */
  balance?: Balance;
  /** Seconds already on the clock. Crowds due before then never come. Only experiments start late. */
  startsAt?: number;
}

const GRAVITY = 26;
const JUMP_SPEED = 10.5;
const PLAYER_RADIUS = 0.5;
const DODGE_TIME = 0.26;
const DODGE_SPEED = 19;
/** How close a partner must stay to revive a Downed player. */
export const REVIVE_RANGE = 3;
/** Seconds for the first revival; the second takes twice as long, and so on. */
const REVIVE_TIME = 2.5;
const MAX_GEMS = 350;
/** Distance at which sleeping guards notice a player. */
const WAKE_RANGE = 9;
/** Enemies further away than this from everyone come back into play. */
const LEFT_BEHIND = 46;

/**
 * One Run, independent from rendering and devices. Everything observable happens
 * through `step`, so the browser and the tests play by the same rules.
 */
export class Run {
  readonly seed: number;
  readonly modifiers: readonly ModifierId[];
  balance: Balance;
  /** What the Challenge Modifiers multiply together. */
  readonly challenge = { quantity: 1, speed: 1, might: 1 };
  readonly world: World = createWorld();
  readonly players: Player[];
  readonly enemies: Enemy[] = [];
  readonly gems: Gem[] = [];
  readonly shots: Shot[] = [];
  /** Enemy attacks about to land. */
  readonly hazards: Hazard[] = [];
  /** Presentation events since the caller last cleared them. */
  readonly events: RunEvent[] = [];
  readonly waves: Waves;
  readonly discoveries: Discoveries;
  phase: RunPhase = 'active';
  time = 0;
  /** All Experience collected in this Run. */
  xp = 0;
  level = 1;
  /** Experience toward the next level, shared by every player. */
  progress = 0;
  /** One offer per player while the phase is `levelup`. */
  offers: LevelUpOffer[] = [];
  kills = 0;
  currency = 0;
  purchases = 0;
  /** The boss was beaten and the players chose to go on. */
  endless = false;

  private readonly combatRng: Rng;
  private readonly lootRng: Rng;
  private readonly upgradeRngs: Rng[];
  private readonly grid = new SpatialGrid<Enemy>();
  private nextEnemyId = 1;
  private bossDefeated = false;

  constructor(options: RunOptions) {
    this.seed = options.seed;
    this.modifiers = [...new Set(options.modifiers)];
    this.balance = options.balance ?? OFFICIAL;
    this.time = options.startsAt ?? 0;
    for (const id of this.modifiers) {
      this.challenge.quantity *= MODIFIERS[id].quantity;
      this.challenge.speed *= MODIFIERS[id].speed;
      this.challenge.might *= MODIFIERS[id].might;
    }
    this.combatRng = Rng.stream(options.seed, 'combat');
    this.lootRng = Rng.stream(options.seed, 'loot');
    this.upgradeRngs = options.players.map((_, i) => Rng.stream(options.seed, `upgrades${i}`));
    this.players = options.players.map((p, i) => this.createPlayer(i, p.character, p.item ?? CHARACTERS[p.character].startingItem, options.players.length));
    this.waves = new Waves(this, options.seed);
    this.discoveries = new Discoveries(this, options.seed);
  }

  step(inputs: readonly PlayerInput[]): void {
    if (this.phase !== 'active') return;
    // Resolve in seat order against the shared balance before movement or combat.
    const quotedAt = this.purchases;
    for (const p of this.players) {
      if (inputs[p.id]?.buy) this.discoveries.buy(p);
      if (this.purchases !== quotedAt) break; // Every other quote just expired.
    }
    this.time += STEP;
    this.waves.update();
    this.grid.rebuild(this.enemies);
    for (const p of this.players) this.movePlayer(p, inputs[p.id] ?? IDLE);
    this.reviveDowned();
    this.moveEnemies();
    this.landHazards();
    for (const p of this.players) if (!p.downed) for (const w of p.weapons) useWeapon(this, p, w);
    moveShots(this);
    this.discoveries.update();
    this.moveGems();
    this.sweepDead();
    const won = this.bossDefeated && !this.endless;
    this.bossDefeated = false;
    if (won) this.phase = 'victory';
    else if (this.players.every((p) => p.downed)) this.phase = 'defeat';
    else this.offerLevelUp();
  }

  /** Plays by other rules from the next step on. Only experiments do; what already happened stays. */
  retune(balance: Balance): void {
    this.balance = balance;
    for (const p of this.players) {
      p.stats = deriveStats(p, balance);
      p.hp = Math.min(p.hp, p.stats.maxHp);
    }
  }

  /** Endless Mode needs someone left standing; otherwise the victory ends the Run. */
  get canContinue(): boolean {
    return this.phase === 'victory' && this.players.some((p) => !p.downed);
  }

  /** Goes on after a victory, with everyone back on their feet. */
  continueEndless(): void {
    if (!this.canContinue) return;
    this.endless = true;
    this.phase = 'active';
    this.waves.startEndless();
    for (const p of this.players) {
      p.hp = Math.max(p.hp, p.stats.maxHp * 0.5);
      p.downed = false;
      p.revival = 0;
      p.invulnerable = 2;
    }
  }

  get boss(): Enemy | undefined {
    return this.enemies.find((e) => e.type === 'vacuum' && !e.dead);
  }

  private get minutes(): number {
    return this.time / 60;
  }

  private get toughness(): number {
    return (1 + this.minutes * this.balance.progression.toughness + this.minutes ** 2 * this.balance.progression.toughnessCurve) * this.challenge.might;
  }

  private get menace(): number {
    return (1 + this.minutes * this.balance.progression.menace) * this.challenge.might;
  }

  get haste(): number {
    return (1 + Math.min(this.balance.progression.hasteMax, this.minutes * this.balance.progression.haste)) * this.challenge.speed;
  }

  get experienceNeeded(): number {
    return experienceFor(this.level, this.balance.progression);
  }

  /** Takes one of the offered Upgrades. Returns false when that player has nothing to choose. */
  choose(player: number, index: number): boolean {
    const offer = this.offers[player];
    if (this.phase !== 'levelup' || !offer || offer.picked >= 0 || !offer.options[index]) return false;
    offer.picked = index;
    const p = this.players[player];
    this.give(p, offer.options[index].id);
    if (this.offers.some((o) => o.picked < 0)) return true;
    this.offers = [];
    this.phase = 'active';
    // A moment to find your bearings after the pause.
    for (const each of this.players) each.invulnerable = Math.max(each.invulnerable, 0.6);
    this.offerLevelUp();
    return true;
  }

  /** Adds one Upgrade to a player's Build and applies one-time treats. */
  give(p: Player, id: UpgradeId): void {
    grant(p, id, this.balance);
    this.useInstant(p, id);
    if (id in EVOLUTIONS) this.events.push({ type: 'evolved', player: p.id, id: id as EvolutionId });
  }

  private offerLevelUp(): void {
    if (this.progress < this.experienceNeeded) return;
    this.progress -= this.experienceNeeded;
    this.level++;
    this.phase = 'levelup';
    this.offers = this.players.map((p, i) => rollOffer(p, this.upgradeRngs[i]));
    this.events.push({ type: 'levelup', level: this.level });
  }

  private useInstant(p: Player, id: UpgradeId): void {
    // A Downed player keeps the snack's health for when they are revived.
    if (id === 'snack') p.hp = Math.min(p.stats.maxHp, p.hp + p.stats.maxHp / 2);
    if (id === 'boo') {
      // Choices happen between steps, after the fallen were swept out of the grid's list.
      this.grid.rebuild(this.enemies);
      this.blast(p, 'boo', p.x, p.z, 14, 10, 40);
    }
    if (id === 'shiny') for (const g of this.gems) g.target = p.id;
  }

  /** Adds an enemy at a position. The spawner uses this; scenarios may too. */
  spawnEnemy(type: EnemyId, x: number, z: number): Enemy {
    const def = ENEMIES[type];
    const y = this.world.height(x, z);
    const hp = this.balance.enemies[type].hp * this.toughness;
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
      hp,
      maxHp: hp,
      radius: def.radius,
      flash: 0,
      age: 0,
      attack: 0,
      asleep: false,
      slowed: 0,
      pack: 0,
      act: 'walk',
      timer: 1,
      next: 'charge',
      moves: 0,
      repeats: 0,
      dead: false,
    };
    this.enemies.push(enemy);
    return enemy;
  }

  private createPlayer(id: number, character: CharacterId, item: WeaponId, count: number): Player {
    const stats = deriveStats({ character, passives: {}, loot: {} }, this.balance);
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
      airJumps: 0,
      leaping: false,
      dodgeTime: 0,
      dodgeCooldown: 0,
      dodgeX: 0,
      dodgeZ: 0,
      dodgeHits: new Set(),
      hp: stats.maxHp,
      invulnerable: 0,
      downed: false,
      revival: 0,
      downs: 0,
      loot: {},
      stats,
      weapons: [createWeapon(item)],
      passives: {},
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
      p.hp = Math.min(p.stats.maxHp, p.hp + p.stats.regen * STEP);
      const length = Math.hypot(input.moveX, input.moveZ);
      const scale = length > 1 ? 1 / length : 1;
      mx = input.moveX * scale;
      mz = input.moveZ * scale;
      p.moving = length > 0.05;
      if (p.moving) p.facing = Math.atan2(mx, mz);
      if (input.dodge && p.dodgeCooldown === 0) {
        p.dodgeTime = DODGE_TIME;
        p.dodgeCooldown = p.stats.dodgeCooldown;
        p.dodgeHits.clear();
        p.dodgeX = Math.sin(p.facing);
        p.dodgeZ = Math.cos(p.facing);
        p.invulnerable = Math.max(p.invulnerable, DODGE_TIME + 0.1);
        this.events.push({ type: 'dodge', player: p.id });
        reactLoot(this, p, 'dodge');
      }
      if (p.jumpBuffer > 0 && (p.coyote > 0 || p.airJumps > 0)) {
        if (p.coyote <= 0) p.airJumps--;
        p.leaping = true;
        p.vy = JUMP_SPEED;
        p.grounded = false;
        p.coyote = 0;
        p.jumpBuffer = 0;
        this.events.push({ type: 'jump', player: p.id });
        reactLoot(this, p, 'jump');
      }
    } else {
      p.moving = false;
    }

    if (p.dodgeTime > 0) {
      p.x += p.dodgeX * DODGE_SPEED * STEP;
      p.z += p.dodgeZ * DODGE_SPEED * STEP;
      this.bonkWithDodge(p);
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
      if (p.leaping) this.land(p);
      p.leaping = false;
      p.airJumps = Math.max(0, passiveLevel(p, 'springs') - 1);
    } else {
      p.grounded = false;
    }
  }

  private land(p: Player): void {
    const level = passiveLevel(p, 'springs');
    if (level && !p.downed) this.blast(p, 'springs', p.x, p.z, (2 + level) * p.stats.area, this.balance.passives.springs.damageBase + this.balance.passives.springs.damage * level, 18);
  }

  private bonkWithDodge(p: Player): void {
    const level = passiveLevel(p, 'zoomies');
    if (!level || p.downed) return;
    const { damageBase, damage } = this.balance.passives.zoomies;
    this.enemiesNear(p.x, p.z, 1.4, (e, dx, dz, d) => {
      if (p.dodgeHits.has(e.id)) return;
      p.dodgeHits.add(e.id);
      this.hurtEnemy(e, (damageBase + damage * level) * p.stats.damage, p, dx / d, dz / d, 14);
    });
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
      p.hp = Math.min(p.stats.maxHp, p.hp + p.stats.maxHp * 0.5);
      p.invulnerable = 2;
      this.events.push({ type: 'revived', player: p.id });
      // Clears breathing room so the revived player is not caught at once.
      this.enemiesNear(p.x, p.z, 7, (e, dx, dz, d) => {
        const push = 22 * this.balance.enemies[e.type].push;
        e.kx += (dx / d) * push;
        e.kz += (dz / d) * push;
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
      if (e.dead) continue;
      e.prevX = e.x;
      e.prevY = e.y;
      e.prevZ = e.z;
      e.age += STEP;
      e.flash = Math.max(0, e.flash - STEP);
      e.attack = Math.max(0, e.attack - STEP);
      e.slowed = Math.max(0, e.slowed - STEP);
      const def = this.balance.enemies[e.type];
      const target = this.nearestPlayer(e.x, e.z);
      if (e.asleep && target && Math.hypot(target.x - e.x, target.z - e.z) < WAKE_RANGE) e.asleep = false;
      if (target && !e.asleep) {
        const dx = target.x - e.x;
        const dz = target.z - e.z;
        const d = Math.hypot(dx, dz) || 0.001;
        if (d > LEFT_BEHIND && !e.pack) {
          this.waves.bringBack(e);
          continue;
        }
        const speed = behave(this, e, target, d) * (e.slowed > 0 && def.push > 0 ? 0.4 : 1);
        e.x += Math.sin(e.facing) * speed * STEP;
        e.z += Math.cos(e.facing) * speed * STEP;
        // Jumping over a small enemy is a legitimate way to avoid it.
        if (e.attack === 0 && bites(e) && d < e.radius + PLAYER_RADIUS + 0.15 && target.y - e.y < e.radius * 2.2) {
          e.attack = 1.1;
          this.hurtPlayer(target, def.damage * this.menace);
        }
      }
      e.x += e.kx * STEP;
      e.z += e.kz * STEP;
      e.kx *= 0.88;
      e.kz *= 0.88;
      this.separate(e);
      const out = Math.hypot(e.x, e.z) / (this.world.radius - e.radius);
      if (out > 1) {
        e.x /= out;
        e.z /= out;
      }
      e.y = this.world.height(e.x, e.z);
    }
  }

  private separate(e: Enemy): void {
    const heavy = this.balance.enemies[e.type].push < 0.5;
    this.grid.near(e.x, e.z, e.radius + 1, (o) => {
      if (o === e) return;
      const dx = e.x - o.x;
      const dz = e.z - o.z;
      const min = (e.radius + o.radius) * 0.95;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) return;
      const d = Math.sqrt(d2) || 0.01;
      const push = ((min - d) / d) * 0.25;
      // Heavy ones shoulder through the crowd instead of being carried by it.
      if (heavy && o.radius < e.radius) {
        o.x -= dx * push;
        o.z -= dz * push;
      } else {
        e.x += dx * push;
        e.z += dz * push;
      }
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

  /** Visits living enemies whose body touches the circle, with the offset from its center. */
  enemiesNear(x: number, z: number, radius: number, visit: (e: Enemy, dx: number, dz: number, distance: number) => void): void {
    this.grid.near(x, z, radius + 2, (e) => {
      if (e.dead) return;
      const dx = e.x - x;
      const dz = e.z - z;
      const d = Math.hypot(dx, dz) || 0.001;
      if (d <= radius + e.radius) visit(e, dx, dz, d);
    });
  }

  nearestEnemy(x: number, z: number, range: number, except?: ReadonlySet<number>): Enemy | undefined {
    let best: Enemy | undefined;
    let bestD = range;
    this.grid.near(x, z, range + 2, (e) => {
      if (e.dead || except?.has(e.id)) return;
      const d = Math.hypot(e.x - x, e.z - z) - e.radius;
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    });
    return best;
  }

  hurtEnemy(e: Enemy, base: number, p: Player, kx: number, kz: number, knock: number): void {
    if (e.dead) return;
    const crit = this.combatRng.chance(p.stats.critChance * p.stats.luck);
    const amount = base * (crit ? 2 : 1);
    e.hp -= amount;
    e.flash = 0.12;
    e.asleep = false;
    const { push, xp } = this.balance.enemies[e.type];
    e.kx += kx * knock * push;
    e.kz += kz * knock * push;
    p.damageDealt += amount;
    this.events.push({ type: 'hit', x: e.x, y: e.y + 1, z: e.z, amount, crit });
    if (e.hp > 0) return;
    e.dead = true;
    p.kills++;
    this.kills++;
    this.currency += this.balance.economy.perDefeat;
    this.events.push({ type: 'kill', x: e.x, y: e.y, z: e.z, enemy: e.type });
    this.discoveries.enemyKilled(e);
    // What was already in the air still lands; the rest dies with its owner.
    for (const h of this.hazards) if (h.source === e.id && h.kind !== 'spore') h.damage = 0;
    if (e.type === 'vacuum') {
      this.bossDefeated = true;
      this.waves.bossBeaten();
    }
    const lucky = this.lootRng.chance(this.balance.rarity.luckyDrop * p.stats.luck);
    this.dropExperience(e.x, e.z, xp * (lucky ? 5 : 1));
  }

  /** Marks a circle where something is about to land. */
  threaten(kind: HazardKind, e: Enemy, x: number, z: number, radius: number, total: number): void {
    const y = this.world.height(x, z);
    this.hazards.push({ kind, source: e.id, x, y, z, fromX: e.x, fromY: e.y + e.radius * 2, fromZ: e.z, radius, damage: this.balance.enemies[e.type].damage * this.menace, age: 0, total });
  }

  private landHazards(): void {
    let kept = 0;
    for (const h of this.hazards) {
      h.age += STEP;
      if (h.damage === 0) continue;
      if (h.age < h.total) {
        this.hazards[kept++] = h;
        continue;
      }
      this.events.push({ type: 'burst', kind: h.kind, x: h.x, y: h.y, z: h.z, reach: h.radius });
      for (const p of this.players) {
        // A well-timed jump clears the shock wave.
        if (Math.hypot(p.x - h.x, p.z - h.z) < h.radius + 0.2 && p.y - h.y < 1.1) this.hurtPlayer(p, h.damage);
      }
    }
    this.hazards.length = kept;
  }

  private hurtPlayer(p: Player, amount: number): void {
    if (p.invulnerable > 0 || p.downed) return;
    p.hp = Math.max(0, p.hp - amount);
    p.invulnerable = 0.7;
    this.events.push({ type: 'hurt', player: p.id, amount });
    if (p.hp > 0) reactLoot(this, p, 'hurt');
    const hiss = passiveLevel(p, 'hiss');
    if (hiss) this.blast(p, 'hiss', p.x, p.z, (3.5 + hiss * 1.5) * p.stats.area, this.balance.passives.hiss.damage * hiss, 24);
    if (p.hp === 0) {
      p.downed = true;
      p.downs++;
      this.events.push({ type: 'downed', player: p.id });
    }
  }

  /** Pushes and hurts everything in a circle. */
  blast(p: Player, source: UpgradeId, x: number, z: number, reach: number, damage: number, knock: number): void {
    this.enemiesNear(x, z, reach, (e, dx, dz, d) => this.hurtEnemy(e, damage * p.stats.damage, p, dx / d, dz / d, knock));
    this.events.push({ type: 'blast', source, player: p.id, x, y: this.world.height(x, z) + 0.5, z, reach });
  }

  private sweepDead(): void {
    let kept = 0;
    for (const e of this.enemies) if (!e.dead) this.enemies[kept++] = e;
    this.enemies.length = kept;
  }

  // --- Experience ---------------------------------------------------------

  /** Leaves a pickup on the ground. Enemies use this; scenarios may too. */
  dropExperience(x: number, z: number, value: number): void {
    if (this.gems.length >= MAX_GEMS) {
      // The one left behind longest comes back into play, so a full forest never starves a fight.
      const oldest = this.gems.findIndex((g) => g.target < 0);
      if (oldest >= 0) value += this.gems.splice(oldest, 1)[0].value;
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
          this.progress += g.value;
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
}
