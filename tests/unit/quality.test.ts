import { expect, test } from 'vitest';
import { AutoQuality } from '../../src/render/quality.ts';

/** Plays for some seconds on a device where each detail level costs that many milliseconds per frame. */
function play(auto: AutoQuality, seconds: number, cost: (level: number, second: number) => number): number[] {
  const seen = [auto.level];
  for (let t = 0; t < seconds * 1000; ) {
    const interval = Math.max(1000 / 60, cost(auto.level, t / 1000));
    auto.record(interval);
    t += interval;
    if (auto.level !== seen.at(-1)) seen.push(auto.level);
  }
  return seen;
}

test('a fast device keeps full detail, even through short spikes', () => {
  const auto = new AutoQuality();
  expect(play(auto, 300, (_, s) => (s % 10 < 0.3 ? 60 : 8))).toEqual([0]);
});

test('a device that falls behind settles where it keeps up', () => {
  // One step is enough for this one; trying more detail again fails, and is not repeated.
  expect(play(new AutoQuality(), 600, (level) => [24, 16, 12][level])).toEqual([0, 1, 0, 1]);
  // This one needs the least detail, and gets a few tries at most in ten minutes.
  const seen = play(new AutoQuality(), 600, (level) => [40, 26, 15][level]);
  expect(seen.at(-1)).toBe(2);
  expect(seen.length).toBeLessThanOrEqual(5);
});

test('detail comes back when the crowd is gone', () => {
  const auto = new AutoQuality();
  play(auto, 15, (level) => [40, 26, 15][level]);
  expect(auto.level).toBe(2);
  auto.newRun();
  play(auto, 60, () => 8);
  expect(auto.level).toBe(0);
});

test('a capped frame rate does not cost detail that would not help', () => {
  const auto = new AutoQuality();
  play(auto, 30, () => 33.3);
  expect(play(auto, 300, () => 33.3)).toEqual([0]);
});

test('an overloaded device stays on the least detail when full detail is worse', () => {
  // The crowd grows meanwhile, so the least detail is no faster than full detail was at first.
  const auto = new AutoQuality();
  play(auto, 60, (level, s) => (s < 6 ? 30 : [70, 50, 32][level]));
  expect(play(auto, 300, (level) => [70, 50, 32][level])).toEqual([2]);
});

test('a later Run can still lose detail after full detail was tried again', () => {
  const crowd = (level: number) => [70, 50, 32][level];
  for (const cost of [crowd, () => 33.3]) {
    const auto = new AutoQuality();
    play(auto, 60, (level, s) => (s < 6 ? 30 : cost(level)));
    auto.newRun();
    play(auto, 60, () => 8);
    expect(auto.level).toBe(0);
    play(auto, 60, (level) => [40, 26, 15][level]);
    expect(auto.level).toBe(2);
  }
});

test('hidden time and pauses are not slow frames', () => {
  const auto = new AutoQuality();
  for (let i = 0; i < 20; i++) {
    auto.record(5000);
    play(auto, 1.5, () => 40);
    auto.interrupt();
  }
  expect(auto.level).toBe(0);
});
