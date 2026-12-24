import { Rng } from './rng.ts';

export type ObstacleKind = 'pine' | 'oak' | 'rock' | 'stump' | 'log' | 'pillar';

export interface Obstacle {
  kind: ObstacleKind;
  x: number;
  z: number;
  radius: number;
  /** Height above ground. Low obstacles can be jumped on. */
  height: number;
  scale: number;
  angle: number;
}

export interface Landmark {
  name: string;
  x: number;
  z: number;
  radius: number;
}

/** A clearing where a Run may put a chest or an event. */
export interface Spot {
  x: number;
  z: number;
}

export interface World {
  /** Players and enemies stay inside this distance from the origin. */
  radius: number;
  obstacles: Obstacle[];
  landmarks: Landmark[];
  spots: Spot[];
  height(x: number, z: number): number;
}

export const ARENA_RADIUS = 78;

/** Open spaces with a recognizable centerpiece. Trees never grow inside them. */
export const LANDMARKS: readonly Landmark[] = [
  { name: 'Sunny Meadow', x: 0, z: 0, radius: 15 },
  { name: 'Old King Stump', x: 42, z: -26, radius: 11 },
  { name: 'Whisker Stones', x: -44, z: -30, radius: 12 },
  { name: 'Toadstool Ring', x: -36, z: 38, radius: 11 },
  { name: 'Lazy Pond', x: 36, z: 40, radius: 13 },
];

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

export function terrainHeight(x: number, z: number): number {
  let h =
    Math.sin(x * 0.055 + 0.6) * 1.5 +
    Math.cos(z * 0.048 - 0.4) * 1.4 +
    Math.sin((x + z) * 0.09) * 0.7 +
    Math.cos((x - z) * 0.13) * 0.35;
  for (const l of LANDMARKS) {
    const d = Math.hypot(x - l.x, z - l.z);
    const blend = 1 - smooth((d - l.radius * 0.6) / (l.radius * 0.8));
    const target = l.name === 'Lazy Pond' ? -1.1 : l.name === 'Old King Stump' ? 1.8 : 0.4;
    h = h * (1 - blend) + target * blend;
  }
  // The arena is a bowl: hills rise past the edge so its limit reads as terrain.
  const edge = smooth((Math.hypot(x, z) - ARENA_RADIUS) / 26);
  return h + edge * 13;
}

/** The map is authored: this layout is identical in every Run. */
export function createWorld(): World {
  const rng = new Rng(20261223);
  const obstacles: Obstacle[] = [];
  const add = (kind: ObstacleKind, x: number, z: number, radius: number, height: number, scale = 1, angle = 0) =>
    obstacles.push({ kind, x, z, radius, height, scale, angle });

  const [, stump, stones, toadstools, pond] = LANDMARKS;
  add('stump', stump.x, stump.z, 3.6, 2, 3.6);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.2;
    add('pillar', stones.x + Math.cos(a) * 7.5, stones.z + Math.sin(a) * 7.5, 0.95, 4, 1, a);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add('stump', toadstools.x + Math.cos(a) * 6.5, toadstools.z + Math.sin(a) * 6.5, 0.8, 1, 0.8);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    add('rock', pond.x + Math.cos(a) * 10.5, pond.z + Math.sin(a) * 10.5, 1.2, 1.1, 1.2, a * 3);
  }
  for (const [x, z, angle] of [
    [14, 24, 0.4],
    [-20, 6, 1.3],
    [22, -8, -0.7],
    [-6, -30, 0.1],
  ]) {
    // A log is a row of low circles so it can be vaulted or walked along.
    for (let i = -2; i <= 2; i++) {
      add('log', x + Math.cos(angle) * i * 1.1, z + Math.sin(angle) * i * 1.1, 0.75, 1, i === 0 ? 1 : 0, angle);
    }
  }

  const free = (x: number, z: number, gap: number) =>
    LANDMARKS.every((l) => Math.hypot(x - l.x, z - l.z) > l.radius + 1) &&
    obstacles.every((o) => Math.hypot(x - o.x, z - o.z) > o.radius + gap);

  for (let tries = 0, placed = 0; placed < 120 && tries < 4000; tries++) {
    const x = rng.range(-ARENA_RADIUS, ARENA_RADIUS);
    const z = rng.range(-ARENA_RADIUS, ARENA_RADIUS);
    if (Math.hypot(x, z) > ARENA_RADIUS - 2 || !free(x, z, 4.2)) continue;
    // Trails between the landmarks stay open.
    if (Math.abs(x * 0.62 + z) < 3 || Math.abs(x * -0.9 + z) < 3.5) continue;
    const scale = rng.range(0.85, 1.35);
    if (rng.chance(0.14)) add('rock', x, z, 1.15 * scale, 1.05 * scale, 1.15 * scale, rng.range(0, 6));
    else add(rng.chance(0.55) ? 'pine' : 'oak', x, z, 0.6 * scale, 9, scale, rng.range(0, 6));
    placed++;
  }

  const spots: Spot[] = [];
  const spotRng = new Rng(20261224);
  for (let tries = 0; spots.length < 40 && tries < 6000; tries++) {
    const x = spotRng.range(-ARENA_RADIUS, ARENA_RADIUS);
    const z = spotRng.range(-ARENA_RADIUS, ARENA_RADIUS);
    const d = Math.hypot(x, z);
    if (d < 18 || d > ARENA_RADIUS - 7) continue;
    if (obstacles.some((o) => Math.hypot(x - o.x, z - o.z) < o.radius + 2.6)) continue;
    if (spots.some((s) => Math.hypot(x - s.x, z - s.z) < 10)) continue;
    spots.push({ x, z });
  }

  return { radius: ARENA_RADIUS, obstacles, landmarks: [...LANDMARKS], spots, height: terrainHeight };
}
