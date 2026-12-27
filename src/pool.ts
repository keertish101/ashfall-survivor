/**
 * Object Pooling, Deterministic PRNG, and O(n) Spatial Hash Grid.
 * Designed for zero hot-loop allocations inside requestAnimationFrame.
 */

/**
 * Fast deterministic 32-bit seeded PRNG (Mulberry32).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Poolable {
  active: boolean;
}

/**
 * Fixed-capacity swap-free object pool with zero runtime allocations after init.
 */
export class ObjectPool<T extends Poolable> {
  public readonly items: T[];
  public readonly capacity: number;
  private cursor = 0;
  private activeCountInternal = 0;

  constructor(capacity: number, factory: (index: number) => T) {
    this.capacity = capacity;
    this.items = new Array<T>(capacity);
    for (let i = 0; i < capacity; i++) {
      const item = factory(i);
      item.active = false;
      this.items[i] = item;
    }
  }

  public get activeCount(): number {
    return this.activeCountInternal;
  }

  public get utilization(): number {
    return this.capacity > 0 ? this.activeCountInternal / this.capacity : 0;
  }

  /**
   * Acquire an inactive slot (or oldest slot when saturated to guarantee zero drops/stalls).
   */
  public acquire(overwriteOldest = true): T | null {
    const len = this.capacity;
    for (let i = 0; i < len; i++) {
      const idx = (this.cursor + i) % len;
      const item = this.items[idx];
      if (!item.active) {
        item.active = true;
        this.cursor = (idx + 1) % len;
        this.activeCountInternal++;
        return item;
      }
    }
    if (overwriteOldest && len > 0) {
      const idx = this.cursor;
      const item = this.items[idx];
      this.cursor = (idx + 1) % len;
      return item;
    }
    return null;
  }

  public release(item: T): void {
    if (item.active) {
      item.active = false;
      this.activeCountInternal = Math.max(0, this.activeCountInternal - 1);
    }
  }

  public clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      this.items[i].active = false;
    }
    this.activeCountInternal = 0;
    this.cursor = 0;
  }
}

export interface SpatialItem {
  id: number;
  x: number;
  z: number;
  radius: number;
}

/**
 * Zero-allocation Spatial Hash Grid using integer packed cell keys
 * and pre-allocated bucket arrays for O(n) broadphase collision detection.
 */
export class SpatialHashGrid<T extends SpatialItem> {
  private readonly cellSize: number;
  private readonly invCellSize: number;
  private readonly buckets: Map<number, T[]>;
  private readonly usedKeys: number[];
  private readonly bucketPool: T[][];
  private poolCursor = 0;
  private itemCountInternal = 0;

  constructor(cellSize: number, preallocatedBuckets = 256) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.buckets = new Map<number, T[]>();
    this.usedKeys = [];
    this.bucketPool = [];
    for (let i = 0; i < preallocatedBuckets; i++) {
      this.bucketPool.push([]);
    }
  }

  public get cellCount(): number {
    return this.usedKeys.length;
  }

  public get itemCount(): number {
    return this.itemCountInternal;
  }

  private packKey(cx: number, cz: number): number {
    // Biased 16-bit packing supports cells in [-32768, 32767] with zero string allocation
    const bx = (cx + 32768) & 0xffff;
    const bz = (cz + 32768) & 0xffff;
    return bx * 65536 + bz;
  }

  public clear(): void {
    for (let i = 0; i < this.usedKeys.length; i++) {
      const key = this.usedKeys[i];
      const arr = this.buckets.get(key);
      if (arr) {
        arr.length = 0;
        this.bucketPool[this.poolCursor++] = arr;
      }
      this.buckets.delete(key);
    }
    this.usedKeys.length = 0;
    this.itemCountInternal = 0;
  }

  public insert(item: T): void {
    const cx = Math.floor(item.x * this.invCellSize);
    const cz = Math.floor(item.z * this.invCellSize);
    const key = this.packKey(cx, cz);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = this.poolCursor > 0 ? this.bucketPool[--this.poolCursor] : [];
      bucket.length = 0;
      this.buckets.set(key, bucket);
      this.usedKeys.push(key);
    }
    bucket.push(item);
    this.itemCountInternal++;
  }

  /**
   * Append all items within radius into the caller-supplied `out` array (zero allocation).
   */
  public queryRadius(x: number, z: number, radius: number, out: T[]): number {
    out.length = 0;
    const minCx = Math.floor((x - radius) * this.invCellSize);
    const maxCx = Math.floor((x + radius) * this.invCellSize);
    const minCz = Math.floor((z - radius) * this.invCellSize);
    const maxCz = Math.floor((z + radius) * this.invCellSize);

    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const bucket = this.buckets.get(this.packKey(cx, cz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const item = bucket[i];
          const dx = item.x - x;
          const dz = item.z - z;
          const sumR = radius + item.radius;
          if (dx * dx + dz * dz <= sumR * sumR) {
            out.push(item);
          }
        }
      }
    }
    return out.length;
  }

  /**
   * Fast access to cell size for telemetry & debugging.
   */
  public getCellSize(): number {
    return this.cellSize;
  }
}
