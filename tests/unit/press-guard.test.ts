import { expect, it } from 'vitest';
import { PressGuard } from '../../src/input/press-guard.ts';

it('counts from when the screen was first seen, however long drawing it took', () => {
  let now = 1000;
  const guard = new PressGuard(() => now);
  guard.start(450);
  // Drawing the screen takes longer than the guard itself.
  now = 1900;
  expect(guard.allows({ timeStamp: 1890 })).toBe(false);
  expect(guard.frame()).toBe(false);
  now = 2000;
  expect(guard.allows({ timeStamp: 2000 })).toBe(false);
  expect(guard.frame()).toBe(false);
  expect(guard.allows({ timeStamp: 2351 })).toBe(true);
});

it('ignores a press from before the guard ended, even if a slow frame delivers it late', () => {
  let now = 1000;
  const guard = new PressGuard(() => now);
  guard.start(450);
  guard.frame();
  // This frame took 700 ms, so its press may be as old as the previous frame.
  now = 1700;
  expect(guard.frame()).toBe(false);
  now = 1716;
  expect(guard.frame()).toBe(true);
});

it('accepts at once when there is nothing to guard', () => {
  const guard = new PressGuard(() => 5);
  guard.start(0);
  expect(guard.frame()).toBe(true);
});
