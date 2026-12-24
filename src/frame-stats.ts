const SIZE = 7200;

/** Rolling record of real frame intervals and main-thread work, in milliseconds. */
export class FrameStats {
  private readonly intervals = new Float32Array(SIZE);
  private readonly work = new Float32Array(SIZE);
  private count = 0;

  record(interval: number, work: number): void {
    this.intervals[this.count % SIZE] = interval;
    this.work[this.count % SIZE] = work;
    this.count++;
  }

  reset(): void {
    this.count = 0;
  }

  summary() {
    const n = Math.min(this.count, SIZE);
    const describe = (source: Float32Array) => {
      const sorted = source.slice(0, n).sort();
      const at = (q: number) => Number((sorted[Math.min(n - 1, Math.floor(q * n))] ?? 0).toFixed(2));
      return { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
    };
    let total = 0;
    let over = 0;
    for (let i = 0; i < n; i++) {
      total += this.intervals[i];
      // One millisecond of slack: a 60 Hz display reports 16.6 to 16.8 ms.
      if (this.intervals[i] > 17.67) over++;
    }
    return {
      frames: n,
      fps: total ? Number(((n * 1000) / total).toFixed(1)) : 0,
      interval: describe(this.intervals),
      work: describe(this.work),
      overBudget: n ? Number((over / n).toFixed(4)) : 0,
    };
  }
}
