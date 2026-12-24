import * as THREE from 'three';
import type { Shot, WeaponId } from '../sim/types.ts';
import { retroMaterial, Sculpture } from './retro.ts';

const LIMIT = 200;

/** One shape per Weapon that throws something. All point toward +z. */
const SHAPES: Partial<Record<WeaponId, { build: () => Sculpture; spin?: boolean; size: number }>> = {
  jabs: {
    size: 1,
    build: () => {
      const paw = new Sculpture().ball(0.26, 0xffffff, { scale: [1, 0.8, 1.2] });
      for (const x of [-0.16, 0, 0.16]) paw.ball(0.1, 0xffc9d2, { at: [x, 0.02, 0.3] }, 0);
      return paw.box(0.2, 0.1, 0.5, 0xd8d8e8, { at: [0, 0, -0.45] });
    },
  },
  amulet: {
    size: 1,
    spin: true,
    build: () =>
      new Sculpture()
        .tube(0.34, 0.34, 0.1, 9, 0xffc933, { rotate: [Math.PI / 2, 0, 0] })
        .tube(0.22, 0.22, 0.13, 9, 0xfff2a0, { rotate: [Math.PI / 2, 0, 0] })
        .box(0.08, 0.24, 0.16, 0xc97f12),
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

/** Draws every flying attack, one instanced mesh per Weapon. */
export class ShotRenderer {
  readonly group = new THREE.Group();
  private readonly meshes = new Map<WeaponId, THREE.InstancedMesh>();
  private readonly dummy = new THREE.Object3D();

  constructor() {
    for (const [id, shape] of Object.entries(SHAPES) as [WeaponId, NonNullable<(typeof SHAPES)[WeaponId]>][]) {
      const material = retroMaterial();
      material.emissive.set(0x3a3a3a);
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
      const mesh = this.meshes.get(s.weapon);
      if (!mesh || mesh.count >= LIMIT) continue;
      const shape = SHAPES[s.weapon]!;
      this.dummy.position.set(s.prevX + (s.x - s.prevX) * alpha, s.prevY + (s.y - s.prevY) * alpha, s.prevZ + (s.z - s.prevZ) * alpha);
      this.dummy.rotation.set(0, shape.spin ? time * 14 + mesh.count : Math.atan2(s.vx, s.vz), 0);
      this.dummy.scale.setScalar(shape.size);
      this.dummy.updateMatrix();
      mesh.setMatrixAt(mesh.count++, this.dummy.matrix);
    }
    for (const mesh of this.meshes.values()) mesh.instanceMatrix.needsUpdate = true;
  }
}
