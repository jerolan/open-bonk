import { expect, it } from 'vitest';
import { PressGuard } from '../../src/input/press-guard.ts';

it('ignores a press from before the guard ended, even if a slow frame delivers it late', () => {
  let now = 1000;
  const guard = new PressGuard(() => now);
  guard.start(450);
  now = 1016;
  expect(guard.frame()).toBe(false);
  // This frame took 700 ms, so its press may be as old as the previous frame.
  now = 1716;
  expect(guard.frame()).toBe(false);
  now = 1732;
  expect(guard.frame()).toBe(true);
});

it('accepts at once when there is nothing to guard', () => {
  const guard = new PressGuard(() => 5);
  guard.start(0);
  expect(guard.frame()).toBe(true);
});
