import * as THREE from 'three';
import { CUSHION_RADIUS, type Discovery } from '../sim/discoveries.ts';
import type { World } from '../sim/world.ts';
import { retroMaterial, Sculpture } from './retro.ts';

const LIMIT = 24;
const POSTS = 14;
const WOOD = 0xb9743a;
const IRON = 0xffd25a;

const PARTS = {
  chest: () =>
    new Sculpture()
      .box(1.7, 0.85, 1.15, WOOD, { at: [0, 0.45, 0] })
      .box(0.22, 0.9, 1.22, IRON, { at: [-0.6, 0.45, 0] })
      .box(0.22, 0.9, 1.22, IRON, { at: [0.6, 0.45, 0] })
      .box(1.5, 0.1, 0.95, 0x3a2030, { at: [0, 0.86, 0] })
      .build(),
  // Its origin is the hinge at the back of the chest.
  lid: () =>
    new Sculpture()
      .tube(0.6, 0.6, 1.72, 8, 0xcf8544, { at: [0, 0.02, 0.58], rotate: [0, 0, Math.PI / 2], scale: [0.75, 1, 1] })
      .box(0.24, 0.5, 1.24, IRON, { at: [-0.6, 0.22, 0.58] })
      .box(0.24, 0.5, 1.24, IRON, { at: [0.6, 0.22, 0.58] })
      .box(0.34, 0.4, 0.14, 0xffef9a, { at: [0, 0, 1.2] })
      .build(),
  crown: () => {
    const crown = new Sculpture().tube(1.12, 1, 0.42, 12, IRON).tube(1.14, 1.14, 0.14, 12, 0x972bed);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const x = Math.sin(a), z = Math.cos(a);
      crown.tube(0, 0.51, 1, 4, 0xffec64, { at: [x, 0.65, z] })
        .ball(0.16, 0xff66ee, { at: [x, 1.15, z] }, 0);
    }
    return crown.build();
  },
  gong: () =>
    new Sculpture()
      .box(0.24, 2.9, 0.24, 0x8d3030, { at: [-1.25, 1.45, 0] })
      .box(0.24, 2.9, 0.24, 0x8d3030, { at: [1.25, 1.45, 0] })
      .box(3.3, 0.26, 0.34, 0xb23c3c, { at: [0, 2.85, 0] })
      .tube(0.95, 0.95, 0.14, 12, 0xe8a93a, { at: [0, 1.6, 0], rotate: [Math.PI / 2, 0, 0] })
      .tube(0.42, 0.42, 0.26, 9, 0xffe08a, { at: [0, 1.6, 0], rotate: [Math.PI / 2, 0, 0] })
      .build(),
  cushion: () =>
    new Sculpture()
      .ball(1.5, (_x, y) => (y > 0.42 ? 0xff9bd0 : 0xd8609f), { at: [0, 0.25, 0], scale: [1, 0.3, 1] })
      .ball(0.28, 0xfff0a0, { at: [0, 0.68, 0], scale: [1, 0.5, 1] }, 0)
      .build(),
  yarn: () => new Sculpture().ball(0.26, 0xffffff, { at: [0, 0.2, 0] }).build(),
};
type Part = keyof typeof PARTS;

const BEAMS = { chest: 0xffd24a, gong: 0xff6a5a, cushion: 0xff9bd0 };

/** Chests, gongs and cushions, each under a beam that can be seen across the forest. */
export class DiscoveryRenderer {
  readonly group = new THREE.Group();
  private readonly meshes = {} as Record<Part, THREE.InstancedMesh>;
  private readonly beams: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor(private readonly world: World) {
    this.dummy.rotation.order = 'YXZ';
    const material = retroMaterial();
    const add = (geometry: THREE.BufferGeometry, look: THREE.Material, limit: number) => {
      const mesh = new THREE.InstancedMesh(geometry, look, limit);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.setColorAt(0, this.color);
      this.group.add(mesh);
      return mesh;
    };
    for (const part of Object.keys(PARTS) as Part[]) this.meshes[part] = add(PARTS[part](), material, part === 'yarn' ? LIMIT * POSTS : LIMIT);
    this.beams = add(
      new THREE.CylinderGeometry(0.35, 0.55, 26, 6, 1, true).translate(0, 13, 0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.38, depthWrite: false, side: THREE.DoubleSide, fog: false }),
      LIMIT * 4,
    );
  }

  update(discoveries: readonly Discovery[], time: number): void {
    const all = [...Object.values(this.meshes), this.beams];
    for (const mesh of all) mesh.count = 0;
    for (const d of discoveries) {
      // Finished ones sink away at the end instead of vanishing.
      const sink = Math.max(0, d.doneFor - 23.5) * 1.2;
      this.dummy.position.set(d.x, d.y - sink, d.z);
      this.dummy.scale.setScalar(1);
      this.dummy.rotation.set(0, d.angle, 0);
      if (d.kind === 'chest') {
        this.put(this.meshes.chest, 0xffffff);
        const open = d.done ? Math.min(1, d.doneFor * 5) : 0;
        this.dummy.position.set(d.x - Math.sin(d.angle) * 0.58, d.y + 0.88 - sink, d.z - Math.cos(d.angle) * 0.58);
        this.dummy.rotation.set(-open * 1.9, d.angle, 0);
        this.put(this.meshes.lid, 0xffffff);
        if (d.chest?.name === 'Legendary Chest' && !d.done) {
          this.dummy.position.set(d.x, d.y + 2.1 + Math.sin(time * 2) * 0.15, d.z);
          this.dummy.rotation.set(0, time, 0);
          this.put(this.meshes.crown, 0xffffff);
        }
        if (d.chest?.fromGong && !d.done) {
          this.dummy.position.set(d.x, d.y + 1.65, d.z);
          this.dummy.rotation.set(0, time, 0);
          this.dummy.scale.setScalar(0.55);
          this.put(this.meshes.gong, 0xffffff);
        }
      } else if (d.kind === 'gong') {
        // Keeps swinging while its pack is still around.
        if (d.pack > 0) this.dummy.rotation.x = Math.sin(time * 14) * 0.1;
        this.put(this.meshes.gong, 0xffffff);
      } else {
        this.put(this.meshes.cushion, d.done ? 0x9a9a9a : 0xffffff);
        for (let i = 0; i < POSTS; i++) {
          const a = (i / POSTS) * Math.PI * 2;
          const x = d.x + Math.sin(a) * CUSHION_RADIUS;
          const z = d.z + Math.cos(a) * CUSHION_RADIUS;
          this.dummy.position.set(x, this.world.height(x, z) - sink, z);
          this.put(this.meshes.yarn, i / POSTS < d.progress ? 0x7fdc52 : 0xfff0f8);
        }
      }
      // The beam only guides players there; it would hide the pack fight.
      if (d.done || d.pack > 0) continue;
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(0, time * 0.5, 0);
      const width = 1 + Math.sin(time * 3 + d.id) * 0.15;
      this.dummy.scale.set(width, 1, width);
      if (d.chest?.name === 'Legendary Chest') {
        this.put(this.beams, 0xffdd54);
        this.dummy.scale.set(width * 0.65, 1, width * 0.65);
        for (let i = 0; i < 3; i++) {
          this.dummy.rotation.set(0.22, time * 0.3 + i * Math.PI * 2 / 3, 0);
          this.put(this.beams, 0xe484ff);
        }
      } else this.put(this.beams, BEAMS[d.kind]);
    }
    for (const mesh of all) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  private put(mesh: THREE.InstancedMesh, color: number): void {
    if (mesh.count >= mesh.instanceMatrix.count) return;
    this.dummy.updateMatrix();
    mesh.setMatrixAt(mesh.count, this.dummy.matrix);
    mesh.setColorAt(mesh.count++, this.color.set(color));
  }
}
