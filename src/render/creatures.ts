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
  // A bunny with racing goggles and far too much energy drink.
  bunny: () =>
    new Sculpture()
      .ball(0.48, (_x, y) => (y < 0.4 ? 0xffffff : 0xffe9d6), { at: [0, 0.52, -0.1], scale: [0.95, 0.95, 1.2] })
      .ball(0.36, 0xfff4e8, { at: [0, 0.98, 0.35], scale: [1, 0.95, 1] })
      .box(0.17, 0.8, 0.09, 0xfff4e8, { at: [0.17, 1.6, 0.12], rotate: [-0.45, 0, -0.16] })
      .box(0.17, 0.8, 0.09, 0xfff4e8, { at: [-0.17, 1.6, 0.12], rotate: [-0.45, 0, 0.16] })
      .box(0.09, 0.6, 0.05, 0xff8fb0, { at: [0.17, 1.6, 0.18], rotate: [-0.45, 0, -0.16] })
      .box(0.09, 0.6, 0.05, 0xff8fb0, { at: [-0.17, 1.6, 0.18], rotate: [-0.45, 0, 0.16] })
      .box(0.74, 0.12, 0.6, 0x2a2a3c, { at: [0, 1.07, 0.32] })
      .tube(0.16, 0.16, 0.1, 6, 0xff7a1e, { at: [0.17, 1.07, 0.66], rotate: [Math.PI / 2, 0, 0] })
      .tube(0.16, 0.16, 0.1, 6, 0xff7a1e, { at: [-0.17, 1.07, 0.66], rotate: [Math.PI / 2, 0, 0] })
      .box(0.2, 0.16, 0.05, 0xffffff, { at: [0, 0.76, 0.68] })
      .ball(0.2, 0xffffff, { at: [0, 0.62, -0.72] }, 0)
      .box(0.2, 0.14, 0.6, 0xffe9d6, { at: [0.3, 0.07, 0.05] })
      .box(0.2, 0.14, 0.6, 0xffe9d6, { at: [-0.3, 0.07, 0.05] })
      .build(),
  // A grumpy mushroom that spits spores from a respectful distance.
  toadstool: () =>
    new Sculpture()
      .tube(0.42, 0.56, 0.95, 8, 0xf6e7c6, { at: [0, 0.5, 0] })
      .ball(1, (_x, y) => (y > 1.75 ? 0xc97af5 : 0x9a43d0), { at: [0, 1.2, 0], scale: [1, 0.68, 1] })
      .tube(0.95, 0.6, 0.16, 9, 0xe9cfa0, { at: [0, 1.0, 0] })
      .ball(0.22, 0xfff3b0, { at: [0.45, 1.68, 0.4], scale: [1, 0.6, 1] }, 0)
      .ball(0.26, 0xfff3b0, { at: [-0.4, 1.75, 0.2], scale: [1, 0.6, 1] }, 0)
      .ball(0.2, 0xfff3b0, { at: [0.1, 1.7, -0.5], scale: [1, 0.6, 1] }, 0)
      .box(0.13, 0.2, 0.06, 0x201018, { at: [0.18, 0.7, 0.5] })
      .box(0.13, 0.2, 0.06, 0x201018, { at: [-0.18, 0.7, 0.5] })
      .box(0.24, 0.06, 0.06, 0x6b4a2a, { at: [0.2, 0.86, 0.5], rotate: [0, 0, 0.4] })
      .box(0.24, 0.06, 0.06, 0x6b4a2a, { at: [-0.2, 0.86, 0.5], rotate: [0, 0, -0.4] })
      .tube(0.12, 0.12, 0.1, 6, 0x7a2a4a, { at: [0, 0.42, 0.52], rotate: [Math.PI / 2, 0, 0] })
      .box(0.3, 0.14, 0.4, 0xd9c49a, { at: [0.28, 0.07, 0.15] })
      .box(0.3, 0.14, 0.4, 0xd9c49a, { at: [-0.28, 0.07, 0.15] })
      .build(),
  // Wants a hug. Nobody survives the hug.
  bear: () =>
    new Sculpture()
      .ball(1.25, (_x, y, z) => (z > 0.55 && y < 2 ? 0xd8a56a : 0x9a5f38), { at: [0, 1.45, 0], scale: [1.05, 1.1, 0.95] })
      .ball(0.78, 0xa56840, { at: [0, 2.85, 0.35], scale: [1.1, 0.95, 1] })
      .ball(0.36, 0xe0b27c, { at: [0, 2.65, 1.02], scale: [1.1, 0.8, 0.9] })
      .box(0.24, 0.16, 0.12, 0x2a1a18, { at: [0, 2.8, 1.36] })
      .ball(0.27, 0x9a5f38, { at: [0.62, 3.45, 0.2] }, 0)
      .ball(0.27, 0x9a5f38, { at: [-0.62, 3.45, 0.2] }, 0)
      .box(0.14, 0.2, 0.08, 0x1c1014, { at: [0.32, 3, 1.02] })
      .box(0.14, 0.2, 0.08, 0x1c1014, { at: [-0.32, 3, 1.02] })
      .ball(0.45, 0x8a5230, { at: [1.3, 1.95, 0.55], scale: [0.85, 0.85, 1.7] })
      .ball(0.45, 0x8a5230, { at: [-1.3, 1.95, 0.55], scale: [0.85, 0.85, 1.7] })
      .ball(0.3, 0xe0b27c, { at: [1.3, 1.95, 1.3] }, 0)
      .ball(0.3, 0xe0b27c, { at: [-1.3, 1.95, 1.3] }, 0)
      .ball(0.52, 0x8a5230, { at: [0.65, 0.42, 0.15], scale: [1, 0.85, 1.25] })
      .ball(0.52, 0x8a5230, { at: [-0.65, 0.42, 0.15], scale: [1, 0.85, 1.25] })
      .cone(0.34, 0.4, 3, 0xff5a7a, { at: [0.3, 2.12, 0.98], rotate: [0.3, 0, Math.PI / 2] })
      .cone(0.34, 0.4, 3, 0xff5a7a, { at: [-0.3, 2.12, 0.98], rotate: [0.3, 0, -Math.PI / 2] })
      .build(),
  // Every cat's nemesis, grown to the size of a van.
  vacuum: () =>
    new Sculpture()
      .tube(1.5, 1.95, 1.5, 10, (_x, y) => (y < 0.65 ? 0x3a3646 : 0xe8433a), { at: [0, 1.05, -0.3] })
      .ball(1.5, (_x, y) => (y > 2.6 ? 0xff7a5e : 0xe8433a), { at: [0, 1.8, -0.3], scale: [1, 0.8, 1] })
      .tube(1.58, 1.58, 0.26, 10, 0xffd23e, { at: [0, 1.72, -0.3] })
      .tube(0.42, 0.5, 1.5, 7, 0x55506a, { at: [0, 1.4, 1.5], rotate: [1.15, 0, 0] })
      .box(2.9, 0.55, 0.8, 0x3a3646, { at: [0, 0.5, 2.2] })
      .box(2.6, 0.22, 0.1, 0x120c18, { at: [0, 0.4, 2.62] })
      .ball(0.42, 0xffffff, { at: [0.55, 2.55, 0.75] })
      .ball(0.42, 0xffffff, { at: [-0.55, 2.55, 0.75] })
      .box(0.22, 0.3, 0.12, 0x1c1014, { at: [0.5, 2.5, 1.14] })
      .box(0.22, 0.3, 0.12, 0x1c1014, { at: [-0.5, 2.5, 1.14] })
      .box(0.75, 0.16, 0.2, 0x3a3646, { at: [0.55, 2.98, 0.95], rotate: [0, 0, 0.4] })
      .box(0.75, 0.16, 0.2, 0x3a3646, { at: [-0.55, 2.98, 0.95], rotate: [0, 0, -0.4] })
      .tube(0.5, 0.5, 0.4, 8, 0x241f30, { at: [1.75, 0.5, -0.7], rotate: [0, 0, Math.PI / 2] })
      .tube(0.5, 0.5, 0.4, 8, 0x241f30, { at: [-1.75, 0.5, -0.7], rotate: [0, 0, Math.PI / 2] })
      .ball(0.75, 0xc9b48a, { at: [0, 2.3, -1.6], scale: [1.1, 1.3, 0.8] })
      .cone(0.12, 1.4, 4, 0x55506a, { at: [0.6, 3.6, -0.7], rotate: [-0.3, 0, -0.2] })
      .ball(0.2, 0xffd23e, { at: [0.74, 4.3, -0.9] }, 0)
      .build(),
};

/** How fast each one bobs, and how high. Big ones sway instead of hopping. */
const GAIT: Record<EnemyId, [number, number]> = { rat: [9, 0.18], bunny: [8, 0.55], toadstool: [7, 0.12], bear: [4.5, 0.1], vacuum: [16, 0.05] };

const CAPACITY = 460;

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
    // Whoever stands between the camera and a cat, 9 units away, turns see-through.
    const crowd = retroMaterial({ fadeNear: 6.5 });
    const large = retroMaterial({ fadeNear: 8.8 });
    for (const type of Object.keys(MODELS) as EnemyId[]) {
      const material = type === 'bear' || type === 'vacuum' ? large : crowd;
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
      const [pace, height] = GAIT[e.type];
      const walking = e.act === 'walk';
      const hop = e.asleep ? Math.sin(e.age * 2 + e.id) * 0.25 : walking ? Math.abs(Math.sin(e.age * pace + e.id)) : 0;
      const grow = Math.min(1, e.age * 4);
      const squash = e.flash > 0 ? 0.75 : 1;
      this.position.set(
        e.prevX + (e.x - e.prevX) * alpha,
        e.prevY + (e.y - e.prevY) * alpha + hop * height,
        e.prevZ + (e.z - e.prevZ) * alpha,
      );
      if (e.asleep) this.euler.set(0.35, e.id * 2.4, 0.5);
      else if (walking) this.euler.set(0.1, e.facing, Math.sin(e.age * pace + e.id) * (e.radius > 1 ? 0.07 : 0.13));
      else this.pose(e);
      this.rotation.setFromEuler(this.euler);
      const s = e.scale * grow;
      const stretch = e.act === 'charge' ? 1.3 : 1;
      this.scale.set(s / Math.sqrt(squash * stretch), (s * squash * (0.94 + hop * 0.1)) / Math.sqrt(stretch), (s * stretch) / Math.sqrt(squash));
      const mesh = this.meshes[e.type];
      mesh.setMatrixAt(index, this.matrix.compose(this.position, this.rotation, this.scale));
      // Red blinking always means "about to attack".
      const alarm = e.act === 'windup' && Math.sin(e.age * 26) > 0;
      if (e.flash > 0 && e.radius < 1.5) this.color.setRGB(4, 3.4, 3);
      else if (alarm) this.color.setRGB(2.2, 0.6, 0.5);
      else if (e.flash > 0) this.color.setRGB(1.5, 1.4, 1.3);
      else this.color.setRGB(1, 1, 1);
      mesh.setColorAt(index, this.color);
    }
    for (const type in this.meshes) {
      const mesh = this.meshes[type as EnemyId];
      mesh.visible = this.counts[type as EnemyId] > 0;
      mesh.count = this.counts[type as EnemyId];
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** Announcing leans back, attacking leans in, and resting enemies are dizzy. */
  private pose(e: Enemy): void {
    const shiver = Math.sin(e.age * 60) * 0.05;
    if (e.act === 'windup') this.euler.set(e.type === 'bear' ? -0.45 : -0.28, e.facing, shiver);
    else if (e.act === 'rest') this.euler.set(0.16 + Math.sin(e.age * 6) * 0.08, e.facing, Math.cos(e.age * 6) * 0.16);
    else this.euler.set(0.22, e.facing, shiver);
  }
}
