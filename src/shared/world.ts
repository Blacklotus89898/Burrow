import { B, BLOCKS } from './blocks.ts';

export const CHUNK = 32;
const AREA = CHUNK * CHUNK;

export class World {
  readonly blocks: Uint8Array;
  readonly walls: Uint8Array;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.blocks = new Uint8Array(w * h);
    this.walls = new Uint8Array(w * h);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  get(x: number, y: number): B {
    return this.inside(x, y) ? this.blocks[y * this.w + x] : B.Air;
  }

  set(x: number, y: number, b: B): void {
    if (this.inside(x, y)) this.blocks[y * this.w + x] = b;
  }

  wall(x: number, y: number): B {
    return this.inside(x, y) ? this.walls[y * this.w + x] : B.Air;
  }

  /** Outside the world is solid, except above it (open sky). */
  isSolid(x: number, y: number): boolean {
    if (x < 0 || x >= this.w || y >= this.h) return true;
    if (y < 0) return false;
    return BLOCKS[this.blocks[y * this.w + x]].solid;
  }

  /** 1024 blocks, then 1024 walls. */
  chunk(cx: number, cy: number): Uint8Array {
    const out = new Uint8Array(AREA * 2);
    for (let y = 0; y < CHUNK; y++) {
      for (let x = 0; x < CHUNK; x++) {
        const wx = cx * CHUNK + x;
        const wy = cy * CHUNK + y;
        out[y * CHUNK + x] = this.get(wx, wy);
        out[AREA + y * CHUNK + x] = this.wall(wx, wy);
      }
    }
    return out;
  }

  setChunk(cx: number, cy: number, data: Uint8Array): void {
    for (let y = 0; y < CHUNK; y++) {
      for (let x = 0; x < CHUNK; x++) {
        const wx = cx * CHUNK + x;
        const wy = cy * CHUNK + y;
        if (!this.inside(wx, wy)) continue;
        this.blocks[wy * this.w + wx] = data[y * CHUNK + x];
        this.walls[wy * this.w + wx] = data[AREA + y * CHUNK + x];
      }
    }
  }
}
