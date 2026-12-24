import * as THREE from 'three';
import { Rng } from '../sim/rng.ts';
import { ARENA_RADIUS, LANDMARKS, trailDistance, type Obstacle, type ObstacleKind, type World } from '../sim/world.ts';
import { retroMaterial, Sculpture, speckleTexture } from './retro.ts';

const BARK = 0x7a5230;
const landmark = (name: string) => LANDMARKS.find((l) => l.name === name)!;
const POND = landmark('Lazy Pond');
const RING = landmark('Toadstool Ring');
const SUNFLOWERS = landmark('Sunflower Patch');
const FORT = landmark('Cardboard Fort');

const MODELS: Record<ObstacleKind, () => THREE.BufferGeometry> = {
  pine: () =>
    new Sculpture()
      .tube(0.28, 0.45, 2.2, 5, BARK, { at: [0, 1, 0] })
      .cone(2.1, 2.8, 7, 0x2f7d3c, { at: [0, 3, 0] })
      .cone(1.65, 2.5, 7, 0x3a9148, { at: [0, 4.6, 0], rotate: [0, 0.4, 0] })
      .cone(1.1, 2.2, 7, 0x4da657, { at: [0, 6.1, 0], rotate: [0, 0.9, 0] })
      .build(),
  oak: () =>
    new Sculpture()
      .tube(0.35, 0.6, 3, 6, 0x6d4a2c, { at: [0, 1.4, 0] })
      .tube(0.12, 0.2, 1.4, 4, 0x6d4a2c, { at: [0.7, 2.8, 0], rotate: [0, 0, -0.9] })
      .ball(1.9, (_x, y) => (y > 4.6 ? 0x8cc63f : 0x5fa032), { at: [0, 4.3, 0], scale: [1, 0.8, 1] })
      .ball(1.2, (_x, y) => (y > 4 ? 0x7ab93a : 0x55932f), { at: [1.4, 3.6, 0.3], scale: [1, 0.8, 1] })
      .ball(1.1, (_x, y) => (y > 4 ? 0x86c23e : 0x5a9a31), { at: [-1.1, 3.8, -0.7], scale: [1, 0.8, 1] })
      .build(),
  rock: () =>
    new Sculpture()
      .ball(1, (_x, y) => (y > 0.55 ? 0x7fae58 : y > 0.2 ? 0xa3a69c : 0x83877f), { at: [0, 0.25, 0], scale: [1, 0.75, 0.9] })
      .build(),
  stump: () =>
    new Sculpture()
      .tube(0.95, 1.08, 0.62, 9, 0x7d5533, { at: [0, 0.2, 0] })
      .tube(0.88, 0.95, 0.06, 9, 0xd9ae72, { at: [0, 0.53, 0] })
      .tube(0.5, 0.5, 0.02, 9, 0xb98a50, { at: [0, 0.57, 0] })
      .tube(0.22, 0.22, 0.02, 7, 0xd9ae72, { at: [0, 0.585, 0] })
      .box(0.5, 0.35, 0.3, 0x6d4a2c, { at: [0.95, 0.05, 0.2], rotate: [0, 0.2, -0.3] })
      .box(0.5, 0.35, 0.3, 0x6d4a2c, { at: [-0.8, 0.05, -0.5], rotate: [0, 0.6, 0.3] })
      .build(),
  log: () =>
    new Sculpture()
      .tube(0.62, 0.7, 5.8, 8, (_x, y) => (y > 0.75 ? 0x6fa04b : 0x7a5230), { at: [0, 0.4, 0], rotate: [0, 0, Math.PI / 2] })
      .tube(0.5, 0.5, 0.05, 8, 0xd9ae72, { at: [2.92, 0.4, 0], rotate: [0, 0, Math.PI / 2] })
      .tube(0.5, 0.5, 0.05, 8, 0xd9ae72, { at: [-2.92, 0.4, 0], rotate: [0, 0, Math.PI / 2] })
      .build(),
  crate: () =>
    new Sculpture()
      .box(1, 0.9, 1, (_x, y) => (y > 0.85 ? 0xe2b777 : 0xc9975a), { at: [0, 0.45, 0] })
      .box(0.2, 0.92, 1.02, 0xf0dcae, { at: [0, 0.45, 0] })
      .box(0.5, 0.04, 1, 0xd3a566, { at: [0.72, 0.84, 0], rotate: [0, 0, -0.6] })
      .box(0.5, 0.04, 1, 0xd3a566, { at: [-0.72, 0.84, 0], rotate: [0, 0, 0.6] })
      .box(0.28, 0.2, 0.02, 0x7a4a2c, { at: [0.28, 0.3, 0.51] })
      .build(),
  pillar: () =>
    new Sculpture()
      .box(1.5, 3.8, 1, (_x, y) => (y > 3 ? 0x7fa362 : 0x9a9c94), { at: [0, 1.7, 0], rotate: [0.06, 0, 0.05] })
      .cone(0.4, 0.9, 4, 0x8d9088, { at: [0.45, 3.9, 0] })
      .cone(0.4, 0.9, 4, 0x8d9088, { at: [-0.45, 3.9, 0] })
      .build(),
};

function instances(geometry: THREE.BufferGeometry, material: THREE.Material, matrices: THREE.Matrix4[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

const place = (x: number, y: number, z: number, angle: number, scale: number) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), angle),
    new THREE.Vector3(scale, scale, scale),
  );

function ground(world: World): THREE.Mesh {
  const size = 310;
  const geometry = new THREE.PlaneGeometry(size, size, 124, 124).rotateX(-Math.PI / 2).toNonIndexed();
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i++) position.setY(i, world.height(position.getX(i), position.getZ(i)));
  const rng = new Rng(4);
  const colors = new Float32Array(position.count * 3);
  const color = new THREE.Color();
  const grass = [0x6dbb45, 0x74c24a, 0x65b140, 0x7cc850];
  for (let i = 0; i < position.count; i += 3) {
    const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
    const y = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
    const z = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3;
    color.set(rng.pick(grass));
    if (trailDistance(x, z) < 1.7) color.set(rng.chance(0.5) ? 0xc9ab6a : 0xbf9f5f);
    if (Math.hypot(x - POND.x, z - POND.z) < 9.5) color.set(0xd8c98a);
    if (Math.hypot(x, z) > ARENA_RADIUS + 4) color.lerp(new THREE.Color(0x3f8a45), 0.6);
    color.multiplyScalar(1 + y * 0.03);
    for (let v = 0; v < 3; v++) color.toArray(colors, (i + v) * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const map = speckleTexture(32, 205, 255);
  map.repeat.set(size / 5, size / 5);
  return new THREE.Mesh(geometry, retroMaterial({ map }));
}

export function buildForest(world: World): THREE.Group {
  const group = new THREE.Group();
  group.add(ground(world));

  const byKind = new Map<ObstacleKind, THREE.Matrix4[]>();
  const put = (o: Pick<Obstacle, 'kind' | 'x' | 'z' | 'angle' | 'scale'>) => {
    if (o.scale === 0) return;
    const list = byKind.get(o.kind) ?? [];
    byKind.set(o.kind, list);
    // Logs run along +x at angle 0; the simulation measures angles the other way.
    const angle = o.kind === 'log' ? -o.angle : o.angle;
    list.push(place(o.x, world.height(o.x, o.z), o.z, angle, o.scale));
  };
  world.obstacles.forEach(put);

  // Scenery outside the playable area closes the horizon with dense woods.
  const rng = new Rng(99);
  for (let i = 0; i < 400; i++) {
    const a = rng.range(0, Math.PI * 2);
    const r = ARENA_RADIUS + 3 + rng.next() ** 0.8 * 36;
    put({ kind: rng.chance(0.7) ? 'pine' : 'oak', x: Math.cos(a) * r, z: Math.sin(a) * r, angle: a * 7, scale: rng.range(1.1, 1.9) });
  }
  const foliage = retroMaterial({ fadeNear: 7 });
  for (const [kind, matrices] of byKind) group.add(instances(MODELS[kind](), foliage, matrices));

  const tuft = new Sculpture();
  for (let i = 0; i < 4; i++) {
    tuft.cone(0.09, 0.55, 3, i % 2 ? 0x4f9d35 : 0x8fd85a, {
      at: [Math.cos(i * 1.7) * 0.16, 0.22, Math.sin(i * 1.7) * 0.16],
      rotate: [Math.sin(i * 1.7) * 0.35, 0, -Math.cos(i * 1.7) * 0.35],
    });
  }
  const flower = (petal: number) =>
    new Sculpture()
      .tube(0.03, 0.03, 0.5, 3, 0x4f9d35, { at: [0, 0.25, 0] })
      .tube(0.2, 0.12, 0.08, 5, petal, { at: [0, 0.52, 0] })
      .ball(0.08, 0xffe066, { at: [0, 0.58, 0] }, 0)
      .build();
  const mushroom = new Sculpture()
    .tube(0.14, 0.2, 0.5, 5, 0xf3e6c8, { at: [0, 0.25, 0] })
    .cone(0.5, 0.42, 7, (_x, y) => (y > 0.68 ? 0xff7a6b : 0xe0453a), { at: [0, 0.62, 0] })
    .build();
  const scatter = (count: number, min: number, max: number) => {
    const out: THREE.Matrix4[] = [];
    while (out.length < count) {
      const x = rng.range(-ARENA_RADIUS, ARENA_RADIUS);
      const z = rng.range(-ARENA_RADIUS, ARENA_RADIUS);
      if (Math.hypot(x - POND.x, z - POND.z) < 10) continue;
      out.push(place(x, world.height(x, z) - 0.03, z, rng.range(0, 6), rng.range(min, max)));
    }
    return out;
  };
  const plants = retroMaterial();
  group.add(instances(tuft.build(), plants, scatter(2500, 0.8, 1.7)));
  group.add(instances(flower(0xfff4f0), plants, scatter(270, 0.8, 1.3)));
  group.add(instances(flower(0xff9ec4), plants, scatter(220, 0.8, 1.3)));
  group.add(instances(flower(0x9db8ff), plants, scatter(190, 0.8, 1.3)));
  const ring = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * Math.PI * 2;
    const x = RING.x + Math.cos(a) * 8.6;
    const z = RING.z + Math.sin(a) * 8.6;
    return place(x, world.height(x, z), z, a, 1.2 + (i % 3) * 0.5);
  });
  group.add(instances(mushroom, foliage, [...ring, ...scatter(65, 0.5, 1)]));

  const sunflower = new Sculpture()
    .tube(0.07, 0.09, 2.2, 4, 0x4f9d35, { at: [0, 1.1, 0] })
    .box(0.6, 0.05, 0.25, 0x6dbb45, { at: [0.3, 0.9, 0], rotate: [0, 0, 0.5] })
    .tube(0.62, 0.62, 0.1, 9, 0xffcf3f, { at: [0, 2.3, 0.1], rotate: [1.2, 0, 0] })
    .tube(0.32, 0.32, 0.16, 8, 0x6b4224, { at: [0, 2.31, 0.13], rotate: [1.2, 0, 0] })
    .build();
  const rows: THREE.Matrix4[] = [];
  for (let i = 0; i < 90; i++) {
    const a = i * 2.4;
    const r = 3.4 + (i / 90) * 8;
    const x = SUNFLOWERS.x + Math.cos(a) * r;
    const z = SUNFLOWERS.z + Math.sin(a) * r;
    if (trailDistance(x, z) > 2) rows.push(place(x, world.height(x, z) - 0.05, z, -Math.PI / 2 + rng.range(-0.3, 0.3), rng.range(0.8, 1.25)));
  }
  group.add(instances(sunflower, retroMaterial({ fadeNear: 7 }), rows));

  const flag = new Sculpture()
    .tube(0.08, 0.08, 6, 4, 0x8a6a44, { at: [0, 3, 0] })
    .box(1.9, 1.1, 0.06, 0xff5a4e, { at: [1, 5.3, 0] })
    .ball(0.24, 0xfff6dc, { at: [1, 5.2, 0], scale: [1.2, 1, 0.4] }, 0)
    .ball(0.1, 0xfff6dc, { at: [0.75, 5.5, 0], scale: [1, 1, 0.6] }, 0)
    .ball(0.1, 0xfff6dc, { at: [1, 5.6, 0], scale: [1, 1, 0.6] }, 0)
    .ball(0.1, 0xfff6dc, { at: [1.25, 5.5, 0], scale: [1, 1, 0.6] }, 0)
    .build();
  group.add(instances(flag, foliage, [place(FORT.x, world.height(FORT.x, FORT.z + 6.5) + 1.5, FORT.z + 6.5, 0, 1.2)]));

  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(8.6, 14).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x58b9d6, transparent: true, opacity: 0.85 }),
  );
  pond.position.set(POND.x, -0.88, POND.z);
  group.add(pond);

  const cloud = new Sculpture()
    .ball(5, 0xffffff, { scale: [1.5, 0.55, 1] }, 0)
    .ball(3.6, 0xf2fbff, { at: [6, -0.4, 1], scale: [1.3, 0.55, 1] }, 0)
    .ball(3.2, 0xffffff, { at: [-6, -0.5, -1], scale: [1.3, 0.55, 1] }, 0)
    .build();
  const sky = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false });
  group.add(
    instances(
      cloud,
      sky,
      Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2 + rng.range(-0.1, 0.1);
        return place(Math.cos(a) * 185, rng.range(50, 86), Math.sin(a) * 185, -a + Math.PI / 2, rng.range(0.9, 1.7));
      }),
    ),
  );

  group.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
  });
  return group;
}

export const SKY_COLOR = 0x9fdcf2;
