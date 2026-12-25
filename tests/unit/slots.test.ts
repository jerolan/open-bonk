import { expect, test } from 'vitest';
import { neutral, PlayInput } from '../../src/input/controls.ts';
import { Devices } from '../../src/input/devices.ts';
import { PlayerSlots } from '../../src/input/slots.ts';

const pad = (index: number, moveX = 0, pressed: number[] = []) => ({
  index,
  connected: true,
  axes: [moveX, 0, 0, 0],
  buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: Number(pressed.includes(i)) })),
});

function twoPads() {
  let pads: (ReturnType<typeof pad> | null)[] = [pad(0), pad(1)];
  const devices = new Devices({ sample: neutral }, () => pads);
  const slots = new PlayerSlots(2);
  for (const id of [...devices.sample(0.016).keys()].slice(1)) slots.claim(id);
  const plug = (next: typeof pads) => {
    pads = next;
    return devices.sample(0.016);
  };
  return { devices, slots, plug };
}

test('each controller moves only its own player', () => {
  const { slots, plug } = twoPads();
  const sampled = plug([pad(0, 1), pad(1, -1)]);
  expect(slots.controls(0, sampled).moveX).toBeCloseTo(1);
  expect(slots.controls(1, sampled).moveX).toBeCloseTo(-1);
});

test('losing one controller mid-movement neutralizes only that player', () => {
  const { slots, plug } = twoPads();
  plug([pad(0, 1), pad(1, 1)]);
  const sampled = plug([pad(0, 1), null]);
  expect(slots.dropMissing(sampled)).toBe(true);
  expect(slots.controls(0, sampled).moveX).toBeCloseTo(1);
  expect(slots.controls(1, sampled)).toEqual(neutral());
});

test('a reconnected controller waits for its slot instead of taking the index it lands on', () => {
  const { slots, plug } = twoPads();
  slots.dropMissing(plug([null, null]));
  // Player 2's controller comes back first and the browser hands it index 0.
  let sampled = plug([pad(0, 1), null]);
  expect(slots.controls(0, sampled)).toEqual(neutral());
  expect(slots.controls(1, sampled)).toEqual(neutral());
  sampled = plug([pad(0, 1), pad(1, -1)]);
  const [, first, second] = [...sampled.keys()];
  expect([slots.claim(second), slots.claim(first)]).toEqual([0, 1]);
  expect(slots.controls(0, sampled).moveX).toBeCloseTo(-1);
  expect(slots.controls(1, sampled).moveX).toBeCloseTo(1);
});

test('a button held while reconnecting does not claim a slot until it is pressed again', () => {
  const { plug } = twoPads();
  plug([null, null]);
  const confirms = (sampled: ReturnType<typeof plug>) => [...sampled.values()].some((c) => c.confirm);
  expect(confirms(plug([null, pad(1, 0, [0])]))).toBe(false);
  expect(confirms(plug([null, pad(1)]))).toBe(false);
  expect(confirms(plug([null, pad(1, 0, [0])]))).toBe(true);
});

test('a disconnect and reconnect between two frames still ends the old connection', () => {
  const { devices, slots, plug } = twoPads();
  devices.disconnected(0);
  expect(slots.dropMissing(plug([pad(0), pad(1)]))).toBe(true);
  expect(slots.owners[0]).toBeNull();
  expect(slots.owners[1]).not.toBeNull();
});

test('a held button acts once and a drifting stick does nothing', () => {
  const { slots, plug } = twoPads();
  expect(slots.controls(0, plug([pad(0, 0.1, [0]), pad(1)]))).toMatchObject({ jump: true, moveX: 0 });
  expect(slots.controls(0, plug([pad(0, 0.1, [0]), pad(1)])).jump).toBe(false);
});

test('a solo handoff before the next step drops the former owner’s Buy', () => {
  const input = new PlayInput();
  input.latch('keyboard', { ...neutral(), buy: true });
  input.latch('keyboard', neutral());
  expect(input.buy).toBe(true);
  input.latch('pad1', { ...neutral(), jump: true });
  expect(input).toMatchObject({ buy: false, jump: true });
  input.clearPresses();
  input.latch('pad1', { ...neutral(), buy: true });
  input.latch('touch', { ...neutral(), dodge: true });
  expect(input).toMatchObject({ buy: false, jump: false, dodge: true });
});
