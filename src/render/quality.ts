export type Quality = 'auto' | 'high' | 'low';
export const QUALITIES: readonly Quality[] = ['auto', 'high', 'low'];

/** What each step draws. It changes the picture only; the Run never knows. */
export interface Detail {
  /** Share of the full number of lines. The HUD is not part of the picture and stays sharp. */
  lines: number;
  /** Share of the flying bits. */
  sparks: number;
}

export const DETAILS: readonly Detail[] = [
  { lines: 1, sparks: 1 },
  { lines: 0.8, sparks: 0.6 },
  { lines: 0.64, sparks: 0.35 },
];
const LOWEST = DETAILS.length - 1;

const WINDOW = 2000;
/** Average milliseconds per frame: worse than 54 FPS, and as good as 58. */
const SLOW = 18.5;
const FAST = 17.2;
/** Longer frames are a hidden page or a system hiccup, not the price of the picture. */
const HICCUP = 250;
const SLOW_WINDOWS = 2;
const FAST_WINDOWS = 10;

/**
 * Finds the best detail a device can keep up with. It judges whole seconds
 * rather than frames, steps down fast and up slowly, and does not repeat a
 * step that failed, so the picture settles instead of flickering.
 */
export class AutoQuality {
  level = 0;
  private time = 0;
  private frames = 0;
  private slow = 0;
  private fast = 0;
  /** Average frame at full detail, before the first step down. */
  private before = 0;
  private raised = false;
  private mayRaise = true;
  /** Trying full detail again, once per Run, because less of it had not helped. */
  private probe: { state: 'open' | 'running' | 'kept' | 'undone'; low: number } = { state: 'open', low: 0 };

  /** A new Run starts calm, so everything is worth another try. */
  newRun(): void {
    this.mayRaise = true;
    this.probe.state = 'open';
    this.interrupt();
  }

  /** Time outside play says nothing about how play performs. */
  interrupt(): void {
    this.time = this.frames = this.slow = this.fast = 0;
  }

  record(interval: number): void {
    if (interval > HICCUP) return;
    this.time += interval;
    this.frames++;
    if (this.time < WINDOW) return;
    const average = this.time / this.frames;
    this.time = this.frames = 0;
    this.judge(average);
  }

  private judge(average: number): void {
    if (this.probe.state === 'running') {
      // Less detail did help after all: go back to it.
      const helped = average > this.probe.low * 1.1;
      if (helped) this.level = LOWEST;
      this.probe.state = helped ? 'undone' : 'kept';
      return;
    }
    this.slow = average > SLOW ? this.slow + 1 : 0;
    this.fast = average < FAST ? this.fast + 1 : 0;
    if (this.slow >= SLOW_WINDOWS) this.lower(average);
    else if (this.fast >= FAST_WINDOWS && this.level > 0 && this.mayRaise) {
      this.level--;
      this.raised = true;
      this.fast = 0;
    }
  }

  private lower(average: number): void {
    this.slow = 0;
    if (this.raised) this.raised = this.mayRaise = false;
    if (this.level < LOWEST) {
      // A probe that kept full detail found the picture is not what costs the time.
      if (this.level === 0 && this.probe.state === 'kept') return;
      if (this.level === 0) this.before = average;
      this.level++;
    } else if (this.probe.state === 'open' && average > this.before * 0.9) {
      // A battery saver caps the frame rate whatever is drawn. Do not blur the picture for nothing.
      this.probe = { state: 'running', low: average };
      this.level = 0;
    }
  }
}
