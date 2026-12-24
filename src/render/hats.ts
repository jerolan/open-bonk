import type { HatId } from '../unlocks.ts';
import type { Sculpture } from './retro.ts';

const GOLD = 0xffcf3f;

/** Each hat is built around the middle of the crown of the head. */
const HATS: Record<HatId, (head: Sculpture, top: number) => void> = {
  party: (head, top) =>
    head
      .cone(0.22, 0.56, 7, (_x, y) => (Math.floor((y - top) * 9) % 2 ? 0x59d7ff : 0xff5fa2), { at: [0, top + 0.24, 0], rotate: [-0.12, 0, 0] })
      .ball(0.085, GOLD, { at: [0, top + 0.54, -0.04] }),
  flower: (head, top) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      head.ball(0.11, 0xffffff, { at: [Math.cos(a) * 0.15, top + 0.13 + Math.sin(a) * 0.15, 0.16], scale: [1, 1, 0.45] });
    }
    head.ball(0.1, GOLD, { at: [0, top + 0.13, 0.2], scale: [1, 1, 0.6] }).cone(0.09, 0.26, 4, 0x4fae3a, { at: [0.2, top - 0.03, 0.12], rotate: [0, 0, -1.2] });
  },
  wizard: (head, top) =>
    head
      .tube(0.44, 0.47, 0.05, 10, 0x3d3a9e, { at: [0, top + 0.02, -0.02] })
      .tube(0.17, 0.29, 0.34, 8, 0x4a47bd, { at: [0, top + 0.2, -0.02] })
      .tube(0.3, 0.31, 0.07, 8, GOLD, { at: [0, top + 0.08, -0.02] })
      .cone(0.18, 0.42, 7, 0x4a47bd, { at: [0.08, top + 0.52, -0.08], rotate: [-0.35, 0, -0.4] })
      .box(0.11, 0.11, 0.04, GOLD, { at: [0, top + 0.24, 0.24], rotate: [-0.3, 0, Math.PI / 4] }),
  crown: (head, top) => {
    head.tube(0.25, 0.22, 0.16, 10, GOLD, { at: [0, top + 0.07, 0] });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.PI / 2;
      const [x, z] = [Math.cos(a) * 0.21, Math.sin(a) * 0.21];
      head.cone(0.08, 0.2, 4, GOLD, { at: [x, top + 0.22, z] }).ball(0.04, 0xff5a4e, { at: [x, top + 0.32, z] }, 0);
    }
    head.box(0.09, 0.09, 0.05, 0xff5a4e, { at: [0, top + 0.07, 0.24], rotate: [0, 0, Math.PI / 4] });
  },
};

/** Puts a hat on a head of the given relative size. */
export const addHat = (head: Sculpture, hat: HatId, headScale: number): void => HATS[hat](head, 0.38 * headScale);
