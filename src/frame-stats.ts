/** Holds a minute of play on a 120 Hz screen. */
const SIZE = 7200;
/** How much of the most recent play a summary describes, in milliseconds. */
const WINDOW = 60_000;

const range = (values: Float32Array) => ({
  min: values.length ? Math.min(...values) : 0,
  mean: values.length ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1)) : 0,
  max: values.length ? Math.max(...values) : 0,
});

/** The last minute of real play: frame intervals and main-thread work in milliseconds, and what was on screen. */
export class FrameStats {
  private readonly intervals = new Float32Array(SIZE);
  private readonly work = new Float32Array(SIZE);
  private readonly enemies = new Float32Array(SIZE);
  private readonly detail = new Float32Array(SIZE);
  private count = 0;
  private skip = true;

  record(interval: number, work: number, enemies: number, detail: number): void {
    if (this.skip) {
      this.skip = false;
      return;
    }
    const at = this.count++ % SIZE;
    this.intervals[at] = interval;
    this.work[at] = work;
    this.enemies[at] = enemies;
    this.detail[at] = detail;
  }

  /** The next interval began before play did, so it says nothing about play. */
  interrupt(): void {
    this.skip = true;
  }

  reset(): void {
    this.count = 0;
    this.skip = true;
  }

  summary() {
    const kept = Math.min(this.count, SIZE);
    let n = 0;
    let total = 0;
    let over = 0;
    while (n < kept && total < WINDOW) {
      const interval = this.intervals[(this.count - 1 - n) % SIZE];
      total += interval;
      // One millisecond of slack: a 60 Hz display reports 16.6 to 16.8 ms.
      if (interval > 17.67) over++;
      n++;
    }
    const recent = (source: Float32Array) => Float32Array.from({ length: n }, (_, i) => source[(this.count - 1 - i) % SIZE]);
    const describe = (source: Float32Array) => {
      const sorted = recent(source).sort();
      const at = (q: number) => Number((sorted[Math.min(n - 1, Math.floor(q * n))] ?? 0).toFixed(2));
      return { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
    };
    return {
      frames: n,
      seconds: Number((total / 1000).toFixed(1)),
      fps: total ? Number(((n * 1000) / total).toFixed(1)) : 0,
      interval: describe(this.intervals),
      work: describe(this.work),
      overBudget: n ? Number((over / n).toFixed(4)) : 0,
      enemies: range(recent(this.enemies)),
      detail: range(recent(this.detail)),
    };
  }
}
