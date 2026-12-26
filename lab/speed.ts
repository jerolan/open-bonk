import { STEP } from '../src/sim/types.ts';

export const SPEEDS = [1, 2, 5] as const;
export type Speed = (typeof SPEEDS)[number];

const WINDOW_MS = 1000;

/** How fast the clock of the Run really went, compared with the clock on the wall. */
export class SpeedMeter {
  private frames: { ms: number; steps: number }[] = [];

  /** Call when play resumes or the speed changes, so a pause never counts as slowness. */
  reset(): void {
    this.frames = [];
  }

  record(ms: number, steps: number): void {
    this.frames.push({ ms, steps });
    let total = this.frames.reduce((sum, f) => sum + f.ms, 0);
    while (total - this.frames[0].ms >= WINDOW_MS) total -= this.frames.shift()!.ms;
  }

  /** Undefined until there is enough to tell. */
  get reached(): { speed: number; stepsPerSecond: number } | undefined {
    const ms = this.frames.reduce((sum, f) => sum + f.ms, 0);
    if (ms < WINDOW_MS / 2) return undefined;
    const stepsPerSecond = (this.frames.reduce((sum, f) => sum + f.steps, 0) / ms) * 1000;
    return { speed: stepsPerSecond * STEP, stepsPerSecond };
  }
}
