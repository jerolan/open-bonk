import { expect, test } from 'vitest';
import { neutral, PlayInput } from '../../src/input/controls.ts';
import { Devices, TOUCH } from '../../src/input/devices.ts';
import { PlayerSlots } from '../../src/input/slots.ts';
import { STICK_REACH, TouchDevice } from '../../src/input/touch.ts';

function playing() {
  const touch = new TouchDevice();
  touch.listen(true);
  return touch;
}

test('the stick starts wherever the thumb lands and leans in proportion', () => {
  const touch = playing();
  touch.press(1, 'move', 200, 300);
  expect(touch.sample()).toEqual(neutral());
  touch.move(1, 200 + STICK_REACH / 2, 300);
  const half = touch.sample();
  expect(half.moveX).toBeGreaterThan(0.2);
  expect(half.moveX).toBeLessThan(0.8);
  // Up on the screen is forward.
  touch.move(1, 200, 300 - STICK_REACH);
  expect(touch.sample()).toMatchObject({ moveX: 0, moveY: 1 });
});

test('a resting thumb does not creep and a long diagonal is no faster', () => {
  const touch = playing();
  touch.press(1, 'move', 200, 300);
  touch.move(1, 203, 297);
  expect(touch.sample()).toEqual(neutral());
  touch.move(1, 900, -400);
  const { moveX, moveY } = touch.sample();
  expect(Math.hypot(moveX, moveY)).toBeCloseTo(1);
  expect(moveX).toBeCloseTo(moveY);
});

test('a second finger neither moves the stick nor stops it by leaving', () => {
  const touch = playing();
  touch.press(1, 'move', 200, 300);
  touch.move(1, 300, 300);
  touch.press(2, 'move', 100, 100);
  touch.move(2, 0, 100);
  expect(touch.sample().moveX).toBeCloseTo(1);
  touch.release(2);
  expect(touch.sample().moveX).toBeCloseTo(1);
  touch.release(1);
  expect(touch.sample()).toEqual(neutral());
});

test('a finger held across a menu does nothing until it touches again', () => {
  const touch = playing();
  touch.press(1, 'move', 200, 300);
  touch.move(1, 300, 300);
  touch.listen(false);
  expect(touch.sample()).toEqual(neutral());
  touch.press(2, 'move', 200, 300);
  touch.move(2, 300, 300);
  expect(touch.sample()).toEqual(neutral());
  touch.listen(true);
  touch.move(1, 320, 300);
  touch.move(2, 320, 300);
  expect(touch.sample()).toEqual(neutral());
  touch.press(3, 'move', 200, 300);
  touch.move(3, 300, 300);
  expect(touch.sample().moveX).toBeCloseTo(1);
});

test('touch takes over a solo Run by moving, and never a co-op slot', () => {
  const touch = playing();
  const devices = new Devices({ sample: neutral }, () => [], touch);
  const solo = new PlayerSlots(1);
  solo.claim('keyboard');
  touch.press(1, 'move', 200, 300);
  solo.followActiveDevice(devices.sample(0.016));
  expect(solo.owners).toEqual(['keyboard']);
  touch.move(1, 300, 300);
  const coop = new PlayerSlots(2);
  const sampled = devices.sample(0.016);
  solo.followActiveDevice(sampled);
  coop.followActiveDevice(sampled);
  expect(solo.owners).toEqual([TOUCH]);
  expect(solo.controls(0, sampled).moveX).toBeCloseTo(1);
  expect(coop.owners).toEqual([null, null]);
});

test('both thumbs work at once: moving, looking and evading do not disturb each other', () => {
  const touch = playing();
  touch.press(1, 'move', 200, 300);
  touch.move(1, 300, 300);
  touch.press(2, 'look', 600, 200);
  touch.move(2, 640, 180);
  touch.press(3, 'dodge', 700, 300);
  // A thumb sliding off its button is not a look.
  touch.move(3, 400, 100);
  const c = touch.sample();
  expect(c).toMatchObject({ dodge: true, jump: false });
  expect(c.moveX).toBeCloseTo(1);
  // Right turns right, up looks up, only by what the looking finger traveled.
  expect(c.lookYaw).toBeGreaterThan(0);
  expect(c.lookPitch).toBeGreaterThan(0);
  const alone = playing();
  alone.press(2, 'look', 600, 200);
  alone.move(2, 640, 180);
  expect(alone.sample()).toMatchObject({ lookYaw: c.lookYaw, lookPitch: c.lookPitch });
  // A finger at rest stops the camera while the other thumb keeps running.
  expect(touch.sample()).toMatchObject({ lookYaw: 0, lookPitch: 0, moveX: c.moveX });
  touch.release(2);
  expect(touch.sample().moveX).toBeCloseTo(1);
});

test('a button acts once per press, even when tapped between two frames', () => {
  const touch = playing();
  touch.press(1, 'jump', 700, 300);
  expect(touch.sample().jump).toBe(true);
  expect(touch.sample().jump).toBe(false);
  touch.release(1);
  touch.press(2, 'jump', 700, 300);
  touch.release(2);
  expect(touch.sample().jump).toBe(true);
  expect(touch.sample()).toEqual(neutral());
});

test('nothing pressed or dragged before a menu survives it', () => {
  const touch = playing();
  touch.press(1, 'jump', 700, 300);
  touch.press(2, 'look', 600, 200);
  touch.move(2, 700, 200);
  touch.listen(false);
  touch.listen(true);
  touch.move(2, 800, 200);
  expect(touch.sample()).toEqual(neutral());
});

test('Buy fires once per touch and never survives a screen change', () => {
  const touch = playing();
  touch.press(1, 'buy', 400, 300);
  expect(touch.sample().buy).toBe(true);
  expect(touch.sample().buy).toBe(false);
  touch.release(1);
  touch.press(2, 'buy', 400, 300);
  touch.listen(false);
  touch.listen(true);
  expect(touch.sample().buy).toBe(false);
});

test.each(['buy', 'jump', 'dodge', 'pause'] as const)('canceling %s drops only that contact, unlike a quick tap', part => {
  const touch = playing();
  touch.press(1, 'move', 200, 300);
  touch.move(1, 300, 300);
  touch.press(2, part, 400, 300);
  touch.cancel(2);
  expect(touch.sample()).toEqual({ ...neutral(), moveX: 1 });
  touch.press(3, part, 400, 300);
  touch.release(3);
  touch.cancel(3); // lostpointercapture follows a normal pointerup too.
  touch.press(4, part, 400, 300);
  touch.cancel(4);
  expect(touch.sample()[part === 'pause' ? 'menu' : part]).toBe(true);
  expect(touch.sample()).toEqual({ ...neutral(), moveX: 1 });
});

test('a cancel after sampling but before the next step revokes a pending Buy', () => {
  const input = new PlayInput();
  const touch = new TouchDevice(part => { input[part] = false; });
  touch.listen(true);
  touch.press(1, 'buy', 400, 300);
  input.latch(TOUCH, touch.sample());
  expect(input.buy).toBe(true);
  touch.cancel(1);
  expect(input.buy).toBe(false);
});

test('canceling a second Buy keeps the tap completed before it in the same sample', () => {
  const input = new PlayInput();
  const touch = new TouchDevice(part => { input[part] = false; });
  touch.listen(true);
  touch.press(1, 'buy', 400, 300);
  touch.release(1);
  touch.press(2, 'buy', 400, 300);
  input.latch(TOUCH, touch.sample());
  touch.cancel(2);
  expect(input.buy).toBe(true);
});
