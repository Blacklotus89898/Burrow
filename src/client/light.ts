import { B, BLOCKS } from '../shared/blocks.ts';
import type { World } from '../shared/world.ts';

export const FULL = 15;

/** Light 0..15 for an area. Light from up to 15 blocks outside the area counts too. */
export function computeLight(w: World, x0: number, y0: number, w0: number, h0: number): Uint8Array {
  const W = w0 + 2 * FULL;
  const H = h0 + 2 * FULL;
  const left = x0 - FULL;
  const top = y0 - FULL;
  const light = new Uint8Array(W * H);
  const solid = new Uint8Array(W * H);
  const todo: number[][] = Array.from({ length: FULL + 1 }, () => []);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const b = w.get(left + x, top + y);
      solid[i] = w.isSolid(left + x, top + y) ? 1 : 0;
      const sky = !solid[i] && w.wall(left + x, top + y) === B.Air;
      const own = sky ? FULL : BLOCKS[b].light;
      if (own > 0) {
        light[i] = own;
        todo[own].push(i);
      }
    }
  }

  for (let level = FULL; level > 0; level--) {
    const spread = (n: number) => {
      const next = level - (solid[n] ? 3 : 1);
      if (next > light[n]) {
        light[n] = next;
        todo[next].push(n);
      }
    };
    for (const i of todo[level]) {
      if (light[i] !== level) continue;
      const x = i % W;
      if (x > 0) spread(i - 1);
      if (x < W - 1) spread(i + 1);
      if (i >= W) spread(i - W);
      if (i < W * (H - 1)) spread(i + W);
    }
  }

  const out = new Uint8Array(w0 * h0);
  for (let y = 0; y < h0; y++) out.set(light.subarray((y + FULL) * W + FULL, (y + FULL) * W + FULL + w0), y * w0);
  return out;
}
