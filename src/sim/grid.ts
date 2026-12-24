interface Positioned {
  x: number;
  z: number;
}

const CELL = 4;
const SIDE = 64;
const HALF = SIDE / 2;

const cellOf = (v: number) => Math.min(SIDE - 1, Math.max(0, Math.floor(v / CELL) + HALF));

/** Uniform grid over the arena; rebuilt every step without allocating. */
export class SpatialGrid<T extends Positioned> {
  private readonly heads = new Int32Array(SIDE * SIDE);
  private next = new Int32Array(1024);
  private items: T[] = [];

  rebuild(items: T[]): void {
    this.items = items;
    if (items.length > this.next.length) this.next = new Int32Array(items.length * 2);
    this.heads.fill(-1);
    for (let i = 0; i < items.length; i++) {
      const cell = cellOf(items[i].z) * SIDE + cellOf(items[i].x);
      this.next[i] = this.heads[cell];
      this.heads[cell] = i;
    }
  }

  /** Visits candidates in cells touching the circle; callers do the exact distance check. */
  near(x: number, z: number, radius: number, visit: (item: T) => void): void {
    const x0 = cellOf(x - radius);
    const x1 = cellOf(x + radius);
    const z0 = cellOf(z - radius);
    const z1 = cellOf(z + radius);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (let i = this.heads[cz * SIDE + cx]; i !== -1; i = this.next[i]) visit(this.items[i]);
      }
    }
  }
}
