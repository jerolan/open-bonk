import { ENEMIES, EVOLUTIONS, PASSIVES, UPGRADES, WEAPONS } from '../sim/content.ts';
import type { Discovery } from '../sim/discoveries.ts';
import { LOOT, type LootItem } from '../sim/loot.ts';
import type { Run, RunPhase } from '../sim/run.ts';
import type { DiscoveryMoment, Enemy, EnemyAct, EnemyId, EvolutionId, HazardKind, PassiveId, Player, RunEvent, Shot, ShotLook, UpgradeId, WaveMoment, WeaponId } from '../sim/types.ts';
import { createWeapon, deriveStats } from '../sim/upgrades.ts';
import { angle, bool, f32, f64, i16, i8, lean, list, maybe, meters, oneOf, pack, seconds, share, struct, u16, u32, u8, unpack, within, type Field } from './packet.ts';

const names = <T extends string>(all: Record<T, unknown>) => Object.keys(all) as T[];

const weapon = oneOf<WeaponId>(names(WEAPONS));
const evolution = oneOf<EvolutionId>(names(EVOLUTIONS));
const upgrade = oneOf<UpgradeId>(names(UPGRADES));
const lootId = oneOf<LootItem['id']>(LOOT.map((l) => l.id));
const lootItem: Field<LootItem> = {
  write: (p, item) => lootId.write(p, item.id),
  read(p) {
    const id = lootId.read(p);
    return LOOT.find((l) => l.id === id)!;
  },
};
const enemyId = oneOf<EnemyId>(names(ENEMIES));
/** One of the two players. */
const seat = within(u8, 0, 1);
const place = { x: meters, y: meters, z: meters };

/** Only drives idle motion after the first moments, so a long life may repeat itself. */
const age: Field<number> = {
  write: (p, v) => u16.write(p, (v > 1000 ? 500 + (v % 500) : v) * 64),
  read: (p) => u16.read(p) / 64,
};

/** Recognizes an object of the simulation again in the next snapshot. */
const ids = new WeakMap<object, number>();
let lastId = 0;
const idOf = (o: object): number => {
  let id = ids.get(o);
  if (id === undefined) ids.set(o, (id = lastId = (lastId + 1) % 65536));
  return id;
};
const tagged = <T extends object>(field: Field<T>): Field<T & { tag: number }> => ({
  write(p, value) {
    u16.write(p, idOf(value));
    field.write(p, value);
  },
  read(p) {
    const tag = u16.read(p);
    return Object.assign(field.read(p), { tag });
  },
});

const PLAYER = struct({
  ...place,
  vy: f32,
  facing: angle,
  moving: bool,
  grounded: bool,
  dodgeTime: seconds,
  dodgeCooldown: seconds,
  hp: f32,
  invulnerable: seconds,
  downed: bool,
  revival: share,
  downs: u8,
  kills: u32,
  weapons: list(struct({ id: weapon, level: u8, evolution: maybe(evolution) }), 16),
  passives: list(struct({ id: oneOf<PassiveId>(names(PASSIVES)), level: u8 }), 16),
  loot: list(struct({ id: lootId, stacks: u16 }), LOOT.length),
});

const ENEMY = struct({
  type: enemyId,
  act: oneOf<EnemyAct>(['walk', 'windup', 'charge', 'suck', 'rest']),
  next: oneOf<Enemy['next']>(['charge', 'dust', 'suck']),
  asleep: bool,
  x: meters,
  z: meters,
  facing: angle,
  age,
  flash: seconds,
});

const SHOT = struct({ look: oneOf<ShotLook>([...names(WEAPONS), ...names(EVOLUTIONS), 'puddle']), ...place, vx: meters, vz: meters, radius: meters, life: seconds });

const HAZARD = struct({ kind: oneOf<HazardKind>(['spore', 'stomp', 'dust']), ...place, fromX: meters, fromY: meters, fromZ: meters, radius: meters, age: seconds, total: seconds });

const DISCOVERY = struct({
  id: u16,
  kind: oneOf<Discovery['kind']>(['chest', 'gong', 'cushion']),
  ...place,
  angle,
  chest: maybe(struct({ name: oneOf<'Random Chest' | 'Legendary Chest'>(['Random Chest', 'Legendary Chest']), fromGong: bool })),
  progress: share,
  pack: i16,
  done: bool,
  doneFor: seconds,
});

type EventOf<T extends RunEvent['type']> = Omit<Extract<RunEvent, { type: T }>, 'type'>;
const EVENTS: { [T in RunEvent['type']]: Field<EventOf<T>> } = {
  slash: struct({ player: seat, ...place, angle, arc: f32, reach: f32 }),
  hit: struct({ ...place, amount: f32, crit: bool }),
  kill: struct({ ...place, enemy: enemyId }),
  pickup: struct({ player: seat, ...place }),
  hurt: struct({ player: seat, amount: f32 }),
  jump: struct({ player: seat }),
  dodge: struct({ player: seat }),
  downed: struct({ player: seat }),
  revived: struct({ player: seat }),
  blast: struct({ source: upgrade, player: seat, ...place, reach: f32 }),
  wave: struct({ what: oneOf<WaveMoment>(['bunnies', 'toadstools', 'bears', 'stampede', 'siege', 'boss-soon', 'boss']) }),
  burst: struct({ kind: oneOf<HazardKind>(['spore', 'stomp', 'dust']), ...place, reach: f32 }),
  levelup: struct({ level: u16 }),
  evolved: struct({ player: seat, id: evolution }),
  discovery: struct({ what: oneOf<DiscoveryMoment>(['chest', 'gong', 'pack-beaten', 'nap']), player: within(i8, -1, 1), ...place }),
  reward: struct({ player: seat, item: lootItem, stacks: u16 }),
};
const eventType = oneOf(names(EVENTS));
const EVENT: Field<RunEvent> = {
  write(p, event) {
    eventType.write(p, event.type);
    (EVENTS[event.type] as Field<unknown>).write(p, event);
  },
  read(p) {
    const type = eventType.read(p);
    return { type, ...(EVENTS[type] as Field<object>).read(p) } as RunEvent;
  },
};

export const MOST_NEWS = 32;
export const MOST_SPARKS = 64;
/** Ten days. Sardines are paid for time, so not even a broken Host may claim more. */
const MOST_SECONDS = 864_000;

/** Everything the Guest shows, in one message that replaces the one before. */
const SNAPSHOT = struct({
  run: u32,
  seq: u32,
  phase: oneOf<RunPhase>(['active', 'levelup', 'defeat', 'victory']),
  time: within(f64, 0, MOST_SECONDS),
  xp: f64,
  progress: f64,
  level: u16,
  kills: u32,
  currency: u32,
  purchases: u16,
  endless: bool,
  bossesBeaten: u16,
  boss: maybe(struct({ hp: f32, maxHp: f32 })),
  offers: list(struct({ picked: i8, options: list(struct({ id: upgrade, level: u8 }), 8) }), 2),
  players: list(PLAYER, 2),
  enemies: list(tagged(ENEMY), 600),
  shots: list(tagged(SHOT), 600),
  gems: list(struct({ ...place, value: u16 }), 400),
  hazards: list(HAZARD, 200),
  discoveries: list(DISCOVERY, 60),
  /** Numbered, and repeated until the Guest has them. */
  news: list(struct({ n: u32, event: EVENT }), MOST_NEWS),
  /** Seen or missed, like any spark. */
  sparks: list(EVENT, MOST_SPARKS),
});

type Read<F> = F extends Field<infer T> ? T : never;
export type Snapshot = Read<typeof SNAPSHOT>;
export type SnapshotHead = Pick<Snapshot, 'run' | 'seq' | 'news' | 'sparks'>;

export function writeSnapshot(run: Run, head: SnapshotHead): Uint8Array<ArrayBuffer> {
  const { phase, time, xp, progress, level, kills, currency, purchases, endless, offers, enemies, shots, gems, hazards, boss } = run;
  type Tagged = Snapshot['enemies'] & Snapshot['shots'];
  return pack(SNAPSHOT, {
    ...head,
    ...{ phase, time, xp, progress, level, kills, currency, purchases, endless, offers, gems, hazards },
    enemies: enemies as readonly Enemy[] as unknown as Tagged,
    shots: shots as readonly Shot[] as unknown as Tagged,
    bossesBeaten: run.waves.bossesBeaten,
    boss: boss ?? null,
    discoveries: run.discoveries.list.map((d) => ({ ...d, chest: d.chest ?? null })),
    players: run.players.map((p) => ({
      ...p,
      passives: (Object.entries(p.passives) as [PassiveId, number][]).map(([id, n]) => ({ id, level: n })),
      loot: (Object.entries(p.loot) as [LootItem['id'], number][]).map(([id, stacks]) => ({ id, stacks })),
    })),
  });
}

export function readSnapshot(data: ArrayBuffer): Snapshot | null {
  const s = unpack(SNAPSHOT, data);
  return s && isPossible(s) ? s : null;
}

/** Whether the parts fit together: both players are there, and a Level-up has cards for each. */
const isPossible = ({ phase, players, offers }: Snapshot): boolean =>
  players.length === 2 && (phase !== 'levelup' || offers.length === 2) && offers.every(({ picked, options }) => options.length > 0 && picked >= -1 && picked < options.length);

/** Anything that moved further than this between snapshots was put somewhere else. */
const JUMP = 6;

/**
 * Makes a Run look like the Host's. That Run never takes a step of its own, so it
 * cannot drift. Whatever moves starts from where it was last drawn: `alpha` of the
 * way between the previous two places.
 */
export function applySnapshot(run: Run, s: Snapshot, alpha: number): void {
  const { phase, time, xp, progress, level, kills, currency, purchases, endless } = s;
  Object.assign(run, { phase, time, xp, progress, level, kills, currency, purchases, endless });
  run.offers = s.offers.map((o) => ({ picked: o.picked, options: [...o.options] }));
  run.waves.bossesBeaten = s.bossesBeaten;
  s.players.forEach((p, i) => {
    const mine: Player | undefined = run.players[i];
    if (!mine) return;
    const { weapons, passives, loot, ...rest } = p;
    move(mine, rest, alpha);
    mine.weapons = weapons.map((w) => ({ ...createWeapon(w.id), level: w.level, evolution: w.evolution }));
    mine.passives = Object.fromEntries(passives.map((x) => [x.id, x.level]));
    mine.loot = Object.fromEntries(loot.map((x) => [x.id, x.stacks]));
    mine.stats = deriveStats(mine, run.balance);
  });

  const { world } = run;
  follow(run.enemies, s.enemies, alpha, (e) => ({ ...e, y: world.height(e.x, e.z) }), (e) => ({
    ...{ id: e.tag, kx: 0, kz: 0, hp: 1, maxHp: 1, radius: ENEMIES[e.type].radius, attack: 0, slowed: 0, pack: 0, timer: 0, moves: 0, repeats: 0, dead: false },
  }));
  const { boss } = run;
  if (boss && s.boss) Object.assign(boss, s.boss);
  follow(run.shots, s.shots, alpha, (x) => x, () => ({
    ...{ player: 0, damage: 0, knock: 0, hits: 1, motion: { kind: 'straight' as const }, rehit: 0, rehitIn: 0, pull: 0, sticky: false, splits: false, growth: 1, struck: new Set<number>() },
  }));
  replace(run.gems, s.gems.map((g) => ({ ...g, age: 1, target: -1 })));
  replace(run.hazards, s.hazards.map((h) => ({ ...h, source: 0, damage: 0 })));
  replace(run.discoveries.list, s.discoveries.map(({ chest, ...d }) => ({ ...d, chest: (chest ?? undefined) as Discovery['chest'] })));
}

function replace<T>(all: T[], next: T[]): void {
  all.length = 0;
  for (const one of next) all.push(one);
}

interface Mover {
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
}

function move<T extends Mover>(it: T, next: Partial<T> & Pick<Mover, 'x' | 'y' | 'z'>, alpha: number): void {
  const at = (from: number, to: number) => from + (to - from) * alpha;
  const [x, y, z] = [at(it.prevX, it.x), at(it.prevY, it.y), at(it.prevZ, it.z)];
  const near = Math.abs(next.x - x) + Math.abs(next.z - z) < JUMP;
  Object.assign(it, next, near ? { prevX: x, prevY: y, prevZ: z } : { prevX: next.x, prevY: next.y, prevZ: next.z });
}

const tags = new WeakMap<object, number>();

/** Moves the ones already known, adds the new ones and forgets the rest. */
function follow<T extends Mover, S extends { tag: number; x: number; z: number }>(
  all: T[],
  next: readonly S[],
  alpha: number,
  place: (s: S) => S & { y: number },
  rest: (s: S) => Partial<T>,
): void {
  const known = new Map(all.map((one) => [tags.get(one), one]));
  replace(
    all,
    next.map((s) => {
      const { tag, ...now } = place(s);
      const old = known.get(tag);
      if (old) {
        move(old, now as unknown as T, alpha);
        return old;
      }
      const added = { ...rest(s), ...now, prevX: now.x, prevY: now.y, prevZ: now.z } as unknown as T;
      tags.set(added, tag);
      return added;
    }),
  );
}

// --- What the Guest sends ----------------------------------------------------

const INPUT = struct({
  run: u32,
  seq: u32,
  /** The stretch of play it is meant for. */
  stretch: u16,
  /** The last piece of news that arrived. */
  news: u32,
  moveX: lean,
  moveZ: lean,
  /** Presses since this stretch began. A lost message is made up for by the next one. */
  jumps: u8,
  dodges: u8,
});
export type InputMessage = Read<typeof INPUT>;
export const writeInput = (input: InputMessage): Uint8Array<ArrayBuffer> => pack(INPUT, input);
export const readInput = (data: ArrayBuffer): InputMessage | null => unpack(INPUT, data);
