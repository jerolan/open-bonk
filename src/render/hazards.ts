import * as THREE from 'three';
import { chargeReach, SUCTION_RANGE } from '../sim/behaviors.ts';
import type { Enemy, Hazard, HazardKind } from '../sim/types.ts';
import type { World } from '../sim/world.ts';
import { retroMaterial, Sculpture } from './retro.ts';

const MAX_VERTICES = 24000;
const FLYING = 120;
const SIDES = 18;

type Rgba = [number, number, number, number];
const EDGE: Rgba = [1, 0.16, 0.1, 0.95];
/** Light enough that several overlapping attacks still show the ground. */
const FILL: Rgba = [1, 0.32, 0.08, 0.2];
const WIND: Rgba = [0.85, 0.97, 1, 0.55];

/** What falls from the sky for each attack. A stomp has nothing in the air. */
const FALLING: Partial<Record<HazardKind, { arc: number; size: number; build: () => Sculpture }>> = {
  spore: {
    arc: 7,
    size: 1,
    build: () => {
      const spore = new Sculpture().ball(0.42, 0xc46bf0);
      for (const [x, y, z] of [[0.35, 0.1, 0], [-0.3, 0.2, 0.15], [0, -0.3, 0.3], [0.05, 0.35, -0.25]]) spore.ball(0.16, 0xf6d8ff, { at: [x, y, z] }, 0);
      return spore;
    },
  },
  dust: {
    arc: 11,
    size: 1.7,
    build: () => new Sculpture().ball(0.5, 0x8d8798, {}, 0).ball(0.34, 0xb5afc0, { at: [0.35, 0.15, 0] }, 0).ball(0.3, 0x6f6a7c, { at: [-0.3, -0.1, 0.2] }, 0),
  },
};

/** Paints every announced attack on the ground, following the terrain, in one draw call. */
export class HazardRenderer {
  readonly group = new THREE.Group();
  private readonly positions = new Float32Array(MAX_VERTICES * 3);
  private readonly colors = new Float32Array(MAX_VERTICES * 4);
  private readonly geometry = new THREE.BufferGeometry();
  private readonly flying = new Map<HazardKind, THREE.InstancedMesh>();
  private readonly dummy = new THREE.Object3D();
  private used = 0;

  constructor(private readonly world: World) {
    for (const [name, array, size] of [['position', this.positions, 3], ['color', this.colors, 4]] as const) {
      this.geometry.setAttribute(name, new THREE.BufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage));
    }
    const paint = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    });
    const decals = new THREE.Mesh(this.geometry, paint);
    decals.frustumCulled = false;
    this.group.add(decals);
    for (const [kind, { build }] of Object.entries(FALLING) as [HazardKind, NonNullable<(typeof FALLING)[HazardKind]>][]) {
      const mesh = new THREE.InstancedMesh(build().build(), retroMaterial(), FLYING);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.flying.set(kind, mesh);
      this.group.add(mesh);
    }
  }

  update(hazards: readonly Hazard[], enemies: readonly Enemy[], time: number): void {
    this.used = 0;
    for (const mesh of this.flying.values()) mesh.count = 0;
    for (const h of hazards) {
      const t = Math.min(1, h.age / h.total);
      // The filling circle shows how much time is left.
      this.ring(h.x, h.z, 0, h.radius * t, FILL);
      this.ring(h.x, h.z, h.radius * 0.88, h.radius, EDGE);
      this.fly(h, t);
    }
    for (const e of enemies) {
      const reach = chargeReach(e);
      if (reach) this.lane(e, reach + e.radius);
      if (e.act !== 'suck') continue;
      for (let i = 0; i < 4; i++) {
        const r = SUCTION_RANGE * (1 - ((time * 0.7 + i / 4) % 1));
        this.ring(e.x, e.z, r, r + 0.45, WIND);
      }
    }
    this.geometry.setDrawRange(0, this.used);
    for (const name of ['position', 'color']) {
      const attribute = this.geometry.getAttribute(name) as THREE.BufferAttribute;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.used * attribute.itemSize);
      attribute.needsUpdate = this.used > 0;
    }
    for (const mesh of this.flying.values()) mesh.instanceMatrix.needsUpdate = true;
  }

  private fly(h: Hazard, t: number): void {
    const mesh = this.flying.get(h.kind);
    if (!mesh || mesh.count >= FLYING) return;
    const { arc, size } = FALLING[h.kind]!;
    this.dummy.position.set(h.fromX + (h.x - h.fromX) * t, h.fromY + (h.y - h.fromY) * t + Math.sin(t * Math.PI) * arc, h.fromZ + (h.z - h.fromZ) * t);
    this.dummy.rotation.set(h.age * 6, h.age * 4, 0);
    this.dummy.scale.setScalar(size);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(mesh.count++, this.dummy.matrix);
  }

  private vertex(x: number, z: number, color: Rgba): void {
    this.positions[this.used * 3] = x;
    this.positions[this.used * 3 + 1] = this.world.height(x, z) + 0.09;
    this.positions[this.used * 3 + 2] = z;
    this.colors.set(color, this.used * 4);
    this.used++;
  }

  private quad(corners: [number, number][], color: Rgba): void {
    if (this.used + 6 > MAX_VERTICES) return;
    for (const i of [0, 1, 2, 0, 2, 3]) this.vertex(corners[i][0], corners[i][1], color);
  }

  private ring(x: number, z: number, inner: number, outer: number, color: Rgba): void {
    // Wide rings get a middle circle so they bend with the hills.
    const steps = outer - inner > 2 ? 2 : 1;
    for (let s = 0; s < steps; s++) {
      const from = inner + ((outer - inner) * s) / steps;
      const to = inner + ((outer - inner) * (s + 1)) / steps;
      for (let i = 0; i < SIDES; i++) {
        const a = (i / SIDES) * Math.PI * 2;
        const b = ((i + 1) / SIDES) * Math.PI * 2;
        this.quad(
          [
            [x + Math.sin(a) * from, z + Math.cos(a) * from],
            [x + Math.sin(a) * to, z + Math.cos(a) * to],
            [x + Math.sin(b) * to, z + Math.cos(b) * to],
            [x + Math.sin(b) * from, z + Math.cos(b) * from],
          ],
          color,
        );
      }
    }
  }

  /** The path of a charge, as arrows pointing where it will go. */
  private lane(e: Enemy, reach: number): void {
    const sin = Math.sin(e.facing);
    const cos = Math.cos(e.facing);
    const at = (side: number, ahead: number): [number, number] => [e.x + cos * side + sin * ahead, e.z - sin * side + cos * ahead];
    const w = e.radius + 0.2;
    for (let d = e.radius; d < reach; d += 1.4) {
      const tip = 0.5 * w;
      this.quad([at(-w, d), at(0, d + tip), at(0, d + tip + 0.7), at(-w, d + 0.7)], EDGE);
      this.quad([at(w, d), at(0, d + tip), at(0, d + tip + 0.7), at(w, d + 0.7)], EDGE);
    }
  }
}
