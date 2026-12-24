import { expect, test } from 'vitest';
import { neutral } from '../../src/input/controls.ts';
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
