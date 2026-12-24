import * as THREE from 'three';
import type { Shot, ShotLook } from '../sim/types.ts';
import { retroMaterial, Sculpture } from './retro.ts';

const LIMIT = 400;

interface Shape {
  build: () => Sculpture;
  size: number;
  /** Turns per second-ish, instead of pointing where it flies. */
  spin?: number;
  /** `size` is relative to how far it really reaches. */
  toScale?: boolean;
  /** Dissolves this close to the camera, so it never hides the cat. */
  fadeNear?: number;
  /** Share of it that is see-through. */
  sheer?: number;
  tumble?: boolean;
  /** Offset from its center, for things that stand or lie on the ground. */
  lift?: number;
  glow?: number;
}

const coin = (rim: number, face: number, mark: number) => () =>
  new Sculpture()
    .tube(0.34, 0.34, 0.1, 9, rim, { rotate: [Math.PI / 2, 0, 0] })
    .tube(0.22, 0.22, 0.13, 9, face, { rotate: [Math.PI / 2, 0, 0] })
    .box(0.08, 0.24, 0.16, mark);

/** One shape per attack that flies, rolls or lies around. All point toward +z. */
const SHAPES: Partial<Record<ShotLook, Shape>> = {
  jabs: {
    size: 1,
    build: () => {
      const paw = new Sculpture().ball(0.26, 0xffffff, { scale: [1, 0.8, 1.2] });
      for (const x of [-0.16, 0, 0.16]) paw.ball(0.1, 0xffc9d2, { at: [x, 0.02, 0.3] }, 0);
      return paw.box(0.2, 0.1, 0.5, 0xd8d8e8, { at: [0, 0, -0.45] });
    },
  },
  amulet: { size: 1, spin: 14, build: coin(0xffc933, 0xfff2a0, 0xc97f12) },
  fortune: { size: 1.9, spin: 11, glow: 0x6a4a10, build: coin(0xff5a4e, 0xffd84a, 0xa32030) },
  yarn: {
    // Smaller than it reaches: big balls close to the cat would hide the fight.
    size: 0.65,
    toScale: true,
    fadeNear: 7,
    tumble: true,
    build: () => {
      const ball = new Sculpture().ball(0.8, 0xff6fae);
      for (const [x, y] of [[0, 0], [1.1, 0.4], [0.4, 1.2]]) ball.add(new THREE.TorusGeometry(0.8, 0.1, 4, 10), 0xffb3d6, { rotate: [x, y, 0] });
      return ball;
    },
  },
  hairball: {
    size: 1.2,
    tumble: true,
    build: () => new Sculpture().ball(0.4, 0x9a7a4a, {}, 0).box(0.9, 0.08, 0.08, 0xc9a86a).box(0.08, 0.9, 0.08, 0xc9a86a).box(0.08, 0.08, 0.9, 0x6e5530),
  },
  puddle: {
    size: 1,
    toScale: true,
    lift: -0.76,
    spin: 0,
    // Several overlap in a long fight; the ground and its warnings must show through.
    sheer: 0.5,
    glow: 0x101a00,
    build: () => {
      const goo = new Sculpture().tube(0.96, 1, 0.05, 11, 0x7fae34);
      for (const [x, z, r] of [[0.4, 0.2, 0.2], [-0.45, 0.3, 0.15], [0.05, -0.5, 0.24], [-0.3, -0.15, 0.12]]) goo.ball(r * 0.7, 0xb4d95a, { at: [x, 0.02, z], scale: [1, 0.35, 1] }, 0);
      return goo;
    },
  },
  tornado: {
    size: 0.85,
    toScale: true,
    fadeNear: 11,
    sheer: 0.4,
    lift: -0.7,
    spin: 13,
    glow: 0x223344,
    build: () => {
      const funnel = new Sculpture();
      for (let i = 0; i < 6; i++) {
        const y = 0.15 + i * 0.36;
        const r = 0.22 + i * 0.16;
        // Open rings: a solid funnel would hide the cat and the crowd behind it.
        funnel.add(new THREE.TorusGeometry(r, 0.075, 4, 9), i % 2 ? 0xd8f0f8 : 0x7fc4e0, { at: [Math.sin(i * 1.3) * 0.12, y, Math.cos(i * 1.3) * 0.12], rotate: [Math.PI / 2 + 0.12, 0.1, i] });
      }
      // Four claws caught in the wind.
      for (let i = 0; i < 4; i++) funnel.cone(0.1, 0.45, 4, 0xff9a3c, { at: [Math.sin(i * 1.57) * 0.95, 0.6 + i * 0.35, Math.cos(i * 1.57) * 0.95], rotate: [1.4, i * 1.57, 0] });
      return funnel;
    },
  },
  meteors: {
    size: 1.7,
    tumble: true,
    glow: 0x1c2c90,
    build: () => {
      const rock = new Sculpture().ball(0.42, 0x6a8bff, {}, 0);
      // Not red or orange: those colors on the ground always mean an enemy attack.
      for (const [x, y, z] of [[0.25, 0.2, 0.1], [-0.2, -0.1, 0.28], [0, 0.1, -0.32]]) rock.ball(0.22, 0x2e2f6e, { at: [x, y, z] }, 0);
      return rock;
    },
  },
  slam: {
    size: 1.5,
    build: () => {
      const wave = new Sculpture();
      for (const x of [-0.5, 0, 0.5]) wave.cone(0.34, 0.8 - Math.abs(x) * 0.5, 4, x ? 0xb98a56 : 0xe0b47c, { at: [x, -0.25, -Math.abs(x) * 0.5], rotate: [0.5, 0, 0] });
      return wave;
    },
  },
};

/** Draws every flying attack, one instanced mesh per look. */
export class ShotRenderer {
  readonly group = new THREE.Group();
  private readonly meshes = new Map<ShotLook, THREE.InstancedMesh>();
  private readonly dummy = new THREE.Object3D();

  constructor() {
    for (const [id, shape] of Object.entries(SHAPES) as [ShotLook, Shape][]) {
      const material = retroMaterial({ fadeNear: shape.fadeNear, sheer: shape.sheer });
      material.emissive.set(shape.glow ?? 0x3a3a3a);
      const mesh = new THREE.InstancedMesh(shape.build().build(), material, LIMIT);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.meshes.set(id, mesh);
      this.group.add(mesh);
    }
  }

  update(shots: readonly Shot[], alpha: number, time: number): void {
    for (const mesh of this.meshes.values()) mesh.count = 0;
    for (const s of shots) {
      const mesh = this.meshes.get(s.look);
      if (!mesh || mesh.count >= LIMIT) continue;
      const shape = SHAPES[s.look]!;
      const lift = shape.lift ?? 0;
      this.dummy.position.set(s.prevX + (s.x - s.prevX) * alpha, s.prevY + (s.y - s.prevY) * alpha + lift, s.prevZ + (s.z - s.prevZ) * alpha);
      const turn = shape.spin === undefined ? Math.atan2(s.vx, s.vz) : time * shape.spin + mesh.count;
      this.dummy.rotation.set(shape.tumble ? time * 7 + mesh.count : 0, turn, 0);
      // Things that lie around shrink away instead of vanishing.
      this.dummy.scale.setScalar(shape.size * (shape.toScale ? s.radius * Math.min(1, Math.max(0.05, s.life * 4)) : 1));
      this.dummy.updateMatrix();
      mesh.setMatrixAt(mesh.count++, this.dummy.matrix);
    }
    for (const mesh of this.meshes.values()) mesh.instanceMatrix.needsUpdate = true;
  }
}
