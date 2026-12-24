import * as THREE from 'three';
import type { CharacterId, Player } from '../sim/types.ts';
import type { HatId } from '../unlocks.ts';
import { addHat } from './hats.ts';
import { retroMaterial, Sculpture } from './retro.ts';

type FurPaint = (x: number, y: number, z: number) => number;

/** Everything that makes one cat look different from another. */
interface CatLook {
  body: FurPaint;
  head: FurPaint;
  leg: (front: boolean, y: number) => number;
  tail: (t: number) => number;
  ear: number;
  innerEar: number;
  eye: number;
  nose: number;
  muzzle: number;
  bodyScale: [number, number, number];
  headScale: number;
  earScale: number;
  size: number;
  /** Which ear lost its tip in a fight, if any. */
  tornEar?: -1 | 1;
  extras?: (torso: Sculpture, head: Sculpture) => void;
}

const WHITE = 0xfaf4e8;
const GREY = 0x77716c;
const DARK_GREY = 0x55504d;
const ORANGE = 0xe08a3c;
const BLACK = 0x2b2930;
const TABBY = 0x8a7460;
const DARK_TABBY = 0x5a4a3e;

const stripes = (along: number) => (Math.abs(along * 8) % 2 < 0.75 ? DARK_TABBY : TABBY);

const LOOKS: Record<CharacterId, CatLook> = {
  // Street tabby: white muzzle, chest and legs, broad cheeks, a torn ear and dirty paws.
  cabesita: {
    body: (_x, y, z) => (y < -0.14 || (z > 0.42 && y < 0.12) ? WHITE : stripes(z)),
    head: (x, y, z) => {
      if (z > 0.1 && y < 0.02 && Math.abs(x) < 0.26 - y * 0.2) return WHITE;
      return y > 0.1 && z > -0.1 ? stripes(x * 1.6 + 0.05) : TABBY;
    },
    leg: (_front, y) => (y < -0.38 ? 0xb3a48c : WHITE),
    tail: (t) => (Math.floor(t * 7) % 2 ? DARK_TABBY : TABBY),
    ear: TABBY,
    innerEar: 0xd99a90,
    eye: 0xc9c04a,
    nose: 0xd98078,
    muzzle: WHITE,
    bodyScale: [1.02, 1, 1],
    headScale: 1.12,
    earScale: 0.88,
    size: 1,
    tornEar: 1,
    extras: (torso, head) => {
      for (const side of [-1, 1]) {
        head.ball(0.2, (_x, y) => (y < -0.1 ? WHITE : TABBY), { at: [side * 0.4, -0.12, 0.12], scale: [0.8, 0.9, 1] });
        for (const [y, z] of [[-0.2, 0.05], [-0.05, -0.12]]) head.cone(0.07, 0.24, 3, TABBY, { at: [side * 0.54, y, z], rotate: [0, 0, side * -1.9] });
      }
      // Fur that no brush has ever touched.
      for (const [x, z, tilt] of [[0.08, 0.3, 0.5], [-0.1, 0.05, -0.6], [0.1, -0.2, -0.4], [-0.06, -0.42, -0.9]]) {
        torso.cone(0.08, 0.26, 3, DARK_TABBY, { at: [x, 0.42 - Math.abs(z) * 0.18, z], rotate: [tilt, 0, x * -4] });
      }
      torso
        .tube(0.3, 0.33, 0.07, 9, 0xc23b3b, { at: [0, 0.14, 0.5], rotate: [1.05, 0, 0] })
        .tube(0.15, 0.15, 0.06, 8, 0xffc933, { at: [0, -0.1, 0.68], rotate: [1.35, 0, 0] })
        .box(0.08, 0.08, 0.08, 0x59d7ff, { at: [0, -0.1, 0.71], rotate: [0, 0, Math.PI / 4] });
    },
  },
  // Slender tuxedo: black mask, white muzzle, chest and socks, very large ears.
  kobe: {
    body: (x, y, z) => ((z > 0.34 && y < 0.1 && Math.abs(x) < 0.24) || y < -0.27 ? WHITE : BLACK),
    head: (x, y, z) => (z > 0.12 && y < 0.05 && Math.abs(x) < 0.1 - y * 0.9 ? WHITE : BLACK),
    leg: (_front, y) => (y < -0.24 ? WHITE : BLACK),
    tail: () => BLACK,
    ear: BLACK,
    innerEar: 0xc98f92,
    eye: 0xf4d33a,
    nose: 0x3a3338,
    muzzle: WHITE,
    bodyScale: [0.76, 0.84, 1.04],
    headScale: 0.9,
    earScale: 1.4,
    size: 0.98,
  },
  // Calico: white coat, orange and grey tabby patches, ringed tail.
  taiga: {
    body: (x, y, z) => {
      if (y < -0.12) return WHITE;
      if (z > 0.12 && z < 0.42 && x > -0.25) return ORANGE;
      if (z < 0.12 && z > -0.5 && x < 0.28) return Math.abs(z * 9) % 2 < 0.7 ? DARK_GREY : GREY;
      if (z < -0.42 && x > 0) return ORANGE;
      return WHITE;
    },
    head: (x, y, z) => {
      if (Math.abs(x) < 0.12 && y > 0.12 && z > 0) return ORANGE;
      if (y > -0.02 && (Math.abs(x) > 0.1 || z < 0.1)) return x > 0.25 ? DARK_GREY : GREY;
      return WHITE;
    },
    leg: () => WHITE,
    tail: (t) => (Math.floor(t * 8) % 2 ? DARK_GREY : 0x9a928a),
    ear: GREY,
    innerEar: 0xf2a9a2,
    eye: 0x9fca4a,
    nose: 0xf08d8d,
    muzzle: WHITE,
    bodyScale: [1, 1, 1],
    headScale: 1,
    earScale: 1,
    size: 1,
  },
  // Big white cat with a tabby cap, saddle and spots, and a dark collar.
  wallenna: {
    body: (x, y, z) => {
      if (y > 0.2 && z < 0.3 && z > -0.45) return stripes(z);
      if (x > 0.35 && z > 0.1 && z < 0.4 && y > -0.1) return TABBY;
      return x < -0.3 && z < -0.15 && y > -0.05 ? TABBY : WHITE;
    },
    head: (x, y, z) => (y > 0.13 && (Math.abs(x) > 0.07 || z < 0.2) ? stripes(x * 1.4 + 0.1) : WHITE),
    leg: () => WHITE,
    tail: (t) => (Math.floor(t * 7) % 2 ? DARK_TABBY : TABBY),
    ear: DARK_TABBY,
    innerEar: 0xeaa7a0,
    eye: 0x8fbf5a,
    nose: 0xe88f8a,
    muzzle: WHITE,
    bodyScale: [1.42, 1.32, 1.12],
    headScale: 1.12,
    earScale: 0.85,
    size: 1.14,
    extras: (torso, head) => {
      torso.tube(0.4, 0.44, 0.1, 10, 0x2e2a3a, { at: [0, 0.2, 0.52], rotate: [1.05, 0, 0] });
      // Angry brows: she started this fight.
      for (const side of [-1, 1]) head.box(0.24, 0.06, 0.08, DARK_TABBY, { at: [side * 0.2, 0.24, 0.45], rotate: [0, side * 0.3, side * 0.4] });
    },
  },
};

interface Rig {
  torso: THREE.Mesh;
  head: THREE.Mesh;
  tail: THREE.Mesh[];
  legs: THREE.Mesh[];
}

function sculptHead(look: CatLook): Sculpture {
  const s = look.headScale;
  const e = look.earScale;
  const head = new Sculpture().ball(0.46, look.head, { scale: [s * 1.08, s * 0.92, s * 0.95] }, 1);
  for (const side of [-1, 1]) {
    const torn = side === look.tornEar;
    head
      .tube(torn ? 0.1 * e : 0, 0.2 * e, (torn ? 0.24 : 0.42) * e, 4, look.ear, { at: [side * 0.27 * s, (torn ? 0.39 : 0.46) * s, -0.02], rotate: [torn ? 0.2 : 0, Math.PI / 4, -side * 0.28] })
      .cone(0.12 * e, (torn ? 0.17 : 0.3) * e, 4, look.innerEar, { at: [side * 0.27 * s, (torn ? 0.38 : 0.44) * s, 0.075], rotate: [0.05, Math.PI / 4, -side * 0.28] })
      .box(0.15, 0.15, 0.05, look.eye, { at: [side * 0.19 * s, 0.07, 0.4 * s], rotate: [0, side * 0.32, 0] })
      .box(0.055, 0.14, 0.05, 0x17130f, { at: [side * 0.185 * s, 0.07, 0.425 * s], rotate: [0, side * 0.32, 0] })
      // Heavy eyelids: these cats are not impressed.
      .box(0.19, 0.05, 0.07, look.head(side * 0.3, 0.2, 0.3), { at: [side * 0.19 * s, 0.16, 0.41 * s], rotate: [0, side * 0.32, side * -0.12] })
      .box(0.3, 0.014, 0.014, 0xffffff, { at: [side * 0.42 * s, -0.1, 0.38 * s], rotate: [0, side * 0.3, side * 0.12] })
      .box(0.3, 0.014, 0.014, 0xffffff, { at: [side * 0.42 * s, -0.16, 0.38 * s], rotate: [0, side * 0.3, side * -0.08] });
  }
  return head
    .ball(0.18, look.muzzle, { at: [0, -0.13, 0.39 * s], scale: [1.15, 0.75, 0.8] }, 1)
    .box(0.09, 0.06, 0.05, look.nose, { at: [0, -0.06, 0.53 * s] });
}

/** Animated cat assembled from a handful of meshes. Faces +z. */
export class CatModel {
  readonly root = new THREE.Group();
  private readonly pose = new THREE.Group();
  private readonly rig: Rig;
  private readonly fur = retroMaterial();
  private stride = 0;
  private lean = 0;

  /** The accent marks whose cat this is in co-op, with a ring at its paws. */
  constructor(readonly character: CharacterId, accent?: number, hat?: HatId | null) {
    const look = LOOKS[character];
    const torso = new Sculpture().ball(0.5, look.body, { scale: [0.86 * look.bodyScale[0], 0.8 * look.bodyScale[1], 1.28 * look.bodyScale[2]] }, 2);
    const head = sculptHead(look);
    look.extras?.(torso, head);
    if (hat) addHat(head, hat, look.headScale);
    const mesh = (geometry: THREE.BufferGeometry) => new THREE.Mesh(geometry, this.fur);

    this.rig = { torso: mesh(torso.build()), head: mesh(head.build()), tail: [], legs: [] };
    this.rig.torso.position.y = 0.72;
    this.rig.head.position.set(0, 1.12, 0.66 * look.bodyScale[2]);
    this.pose.add(this.rig.torso, this.rig.head);

    for (const front of [true, false]) {
      for (const side of [-1, 1]) {
        const leg = mesh(
          new Sculpture()
            .tube(0.13, 0.11, 0.5, 5, (_x, y) => look.leg(front, y), { at: [0, -0.22, 0] })
            .box(0.22, 0.12, 0.27, look.leg(front, -1), { at: [0, -0.46, 0.05] })
            .build(),
        );
        leg.position.set(side * 0.25 * look.bodyScale[0], 0.52, (front ? 0.38 : -0.4) * look.bodyScale[2]);
        this.rig.legs.push(leg);
        this.pose.add(leg);
      }
    }

    let parent: THREE.Object3D = this.pose;
    for (let i = 0; i < 5; i++) {
      const segment = mesh(
        new Sculpture()
          .tube(0.085 - i * 0.004, 0.09 - i * 0.004, 0.14, 5, look.tail(i / 5), { at: [0, 0.05, 0] })
          .tube(0.083 - i * 0.004, 0.085 - i * 0.004, 0.14, 5, look.tail(i / 5 + 0.13), { at: [0, 0.18, 0] })
          .build(),
      );
      segment.position.set(0, i ? 0.24 : 0.85, i ? 0 : -0.58 * look.bodyScale[2]);
      parent.add(segment);
      this.rig.tail.push(segment);
      parent = segment;
    }
    this.root.add(this.pose);
    if (accent !== undefined) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1.05, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: accent }));
      ring.position.y = 0.09;
      this.root.add(ring);
    }
    this.root.scale.setScalar(look.size);
  }

  animate(p: Pick<Player, 'moving' | 'grounded' | 'dodgeTime' | 'downed' | 'invulnerable' | 'vy'>, dt: number, time: number): void {
    const { torso, head, tail, legs } = this.rig;
    this.stride += dt * (p.moving ? 15 : 0);
    const run = p.moving && p.grounded ? 1 : 0;
    legs.forEach((leg, i) => {
      const front = i < 2;
      const phase = (i === 0 || i === 3 ? 0 : Math.PI) + (front ? 0 : 0.6);
      leg.rotation.x = p.grounded ? Math.sin(this.stride + phase) * 0.85 * run : front ? -1 : 1;
    });
    torso.position.y = 0.72 + Math.abs(Math.sin(this.stride)) * 0.09 * run + Math.sin(time * 2.4) * 0.012;
    torso.rotation.x = Math.sin(this.stride * 2) * 0.06 * run;
    head.position.y = 1.12 + Math.sin(this.stride * 2 + 0.6) * 0.04 * run + Math.sin(time * 2.4) * 0.016;
    head.rotation.z = p.moving ? 0 : Math.sin(time * 0.9) * 0.08;
    tail.forEach((segment, i) => {
      segment.rotation.x = i === 0 ? -0.75 + run * 0.1 : 0.22;
      segment.rotation.z = Math.sin(time * (p.moving ? 9 : 2.2) - i * 0.7) * 0.2;
    });
    const targetLean = p.downed ? 0 : p.dodgeTime > 0 ? 0.35 : p.grounded ? 0 : -Math.max(-0.4, Math.min(0.4, p.vy * 0.04));
    this.lean += (targetLean - this.lean) * Math.min(1, dt * 16);
    this.pose.rotation.x = this.lean;
    this.pose.rotation.z = p.downed ? Math.PI / 2 : 0;
    this.pose.position.y = p.downed ? 0.35 : 0;
    this.pose.scale.set(1, p.dodgeTime > 0 ? 0.75 : 1, p.dodgeTime > 0 ? 1.3 : 1);
    // One fading glow per bite: blinking would hide the cat and strobe under pressure.
    this.fur.emissive.setRGB(p.dodgeTime > 0 || p.downed ? 0 : Math.min(0.9, p.invulnerable * 1.3), 0, 0);
  }

  dispose(): void {
    this.root.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      o.material.dispose();
    });
    this.root.removeFromParent();
  }
}
