import * as THREE from 'three';
import type { Enemy, EnemyId } from '../sim/types.ts';
import { retroMaterial, Sculpture } from './retro.ts';

const MODELS: Record<EnemyId, () => THREE.BufferGeometry> = {
  // A gym-obsessed giant rat: tiny legs, huge shoulders, sweatband.
  rat: () =>
    new Sculpture()
      .ball(0.55, (_x, y) => (y > 0.75 ? 0x8f7f8c : 0xa898a4), { at: [0, 0.72, -0.05], scale: [1.15, 0.95, 1.05] })
      .ball(0.36, 0x9c8b98, { at: [0, 1.08, 0.42], scale: [0.95, 0.85, 1.15] })
      .box(0.7, 0.12, 0.62, 0xf2415a, { at: [0, 1.24, 0.34], rotate: [-0.2, 0, 0] })
      .cone(0.13, 0.3, 4, 0xe7a5ac, { at: [0, 1.02, 0.86], rotate: [Math.PI / 2, 0, 0] })
      .tube(0.21, 0.21, 0.06, 7, 0xe7a5ac, { at: [0.36, 1.42, 0.28], rotate: [Math.PI / 2, 0, -0.3] })
      .tube(0.21, 0.21, 0.06, 7, 0xe7a5ac, { at: [-0.36, 1.42, 0.28], rotate: [Math.PI / 2, 0, 0.3] })
      .box(0.12, 0.12, 0.05, 0xffef5e, { at: [0.17, 1.14, 0.75] })
      .box(0.12, 0.12, 0.05, 0xffef5e, { at: [-0.17, 1.14, 0.75] })
      .box(0.05, 0.1, 0.06, 0x201018, { at: [0.15, 1.13, 0.77] })
      .box(0.05, 0.1, 0.06, 0x201018, { at: [-0.15, 1.13, 0.77] })
      .box(0.14, 0.16, 0.04, 0xfffbe8, { at: [0, 0.86, 0.82] })
      .ball(0.25, 0x9c8b98, { at: [0.62, 0.72, 0.2], scale: [0.9, 1.3, 0.9] }, 0)
      .ball(0.25, 0x9c8b98, { at: [-0.62, 0.72, 0.2], scale: [0.9, 1.3, 0.9] }, 0)
      .box(0.22, 0.14, 0.36, 0xe7a5ac, { at: [0.24, 0.07, 0.12] })
      .box(0.22, 0.14, 0.36, 0xe7a5ac, { at: [-0.24, 0.07, 0.12] })
      .cone(0.09, 1.1, 4, 0xe7a5ac, { at: [0, 0.6, -0.98], rotate: [-1.9, 0, 0] })
      .build(),
};

const CAPACITY = 512;

/** One instanced mesh per enemy type: a horde costs one draw call per type. */
export class CreatureRenderer {
  readonly group = new THREE.Group();
  private readonly meshes = {} as Record<EnemyId, THREE.InstancedMesh>;
  private readonly counts = {} as Record<EnemyId, number>;
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();

  constructor() {
    const material = retroMaterial();
    for (const type of Object.keys(MODELS) as EnemyId[]) {
      const mesh = new THREE.InstancedMesh(MODELS[type](), material, CAPACITY);
      mesh.frustumCulled = false;
      mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.meshes[type] = mesh;
      this.group.add(mesh);
    }
  }

  update(enemies: readonly Enemy[], alpha: number): void {
    for (const type in this.meshes) this.counts[type as EnemyId] = 0;
    for (const e of enemies) {
      const index = this.counts[e.type];
      if (index >= CAPACITY) continue;
      this.counts[e.type]++;
      // Sleeping guards only breathe.
      const hop = e.asleep ? Math.sin(e.age * 2 + e.id) * 0.25 : Math.abs(Math.sin(e.age * 9 + e.id));
      const grow = Math.min(1, e.age * 4);
      const squash = e.flash > 0 ? 0.75 : 1;
      this.position.set(
        e.prevX + (e.x - e.prevX) * alpha,
        e.prevY + (e.y - e.prevY) * alpha + hop * 0.18,
        e.prevZ + (e.z - e.prevZ) * alpha,
      );
      if (e.asleep) this.euler.set(0.35, e.id * 2.4, 0.5);
      else this.euler.set(0.1, e.facing, Math.sin(e.age * 9 + e.id) * 0.13);
      this.rotation.setFromEuler(this.euler);
      const s = e.scale * grow;
      this.scale.set((s * 1) / Math.sqrt(squash), s * squash * (0.94 + hop * 0.1), s / Math.sqrt(squash));
      const mesh = this.meshes[e.type];
      mesh.setMatrixAt(index, this.matrix.compose(this.position, this.rotation, this.scale));
      mesh.setColorAt(index, e.flash > 0 ? this.color.setRGB(4, 3.4, 3) : this.color.setRGB(1, 1, 1));
    }
    for (const type in this.meshes) {
      const mesh = this.meshes[type as EnemyId];
      mesh.count = this.counts[type as EnemyId];
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }
}
