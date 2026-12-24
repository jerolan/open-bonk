import { expect, test } from 'vitest';
import { FrameStats } from '../../src/frame-stats.ts';

function play(stats: FrameStats, frames: number, interval: number, enemies = 10, detail = 0): void {
  for (let i = 0; i < frames; i++) stats.record(interval, 5, enemies, detail);
}

test('a summary describes only the last minute of play', () => {
  const stats = new FrameStats();
  play(stats, 3000, 40, 10, 0);
  play(stats, 3000, 20, 300, 1);
  expect(stats.summary()).toMatchObject({ frames: 3000, seconds: 60, fps: 50, overBudget: 1, enemies: { min: 300, mean: 300, max: 300 }, detail: { min: 1, max: 1 } });
});

test('it stays correct after the record has wrapped around', () => {
  const stats = new FrameStats();
  play(stats, 7000, 100);
  play(stats, 3000, 10);
  play(stats, 3000, 10);
  const { frames, seconds, interval } = stats.summary();
  // 6000 frames of 10 ms fill the minute exactly; the slow ones before are gone.
  expect([frames, seconds, interval.max]).toEqual([6000, 60, 10]);
});

test('the gap that ends a pause is left out', () => {
  const stats = new FrameStats();
  play(stats, 101, 16);
  stats.interrupt();
  play(stats, 1, 9000);
  play(stats, 100, 16);
  expect(stats.summary()).toMatchObject({ frames: 200, seconds: 3.2, overBudget: 0, interval: { max: 16 } });
});

test('a new Run starts an empty sample', () => {
  const stats = new FrameStats();
  play(stats, 50, 16);
  stats.reset();
  expect(stats.summary()).toMatchObject({ frames: 0, seconds: 0, fps: 0, overBudget: 0, interval: { p99: 0 }, enemies: { max: 0 } });
});
