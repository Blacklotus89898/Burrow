import { B } from './blocks.ts';
import { World } from './world.ts';

/** Integer hash to 0..1: the same on every machine, unlike Math.random. */
function hash(seed: number, x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Value noise, 0..1 */
function noise(seed: number, x: number, y: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smooth(x - x0);
  const fy = smooth(y - y0);
  const top = hash(seed, x0, y0) * (1 - fx) + hash(seed, x0 + 1, y0) * fx;
  const low = hash(seed, x0, y0 + 1) * (1 - fx) + hash(seed, x0 + 1, y0 + 1) * fx;
  return top * (1 - fy) + low * fy;
}

const noise2 = (seed: number, x: number, y: number) =>
  noise(seed, x, y) * 0.67 + noise(seed + 1, x * 2, y * 2) * 0.33;

const SURFACE_TOP = 120;
const SURFACE_LOW = 200;

function surfaceAt(seed: number, x: number): number {
  const n = noise(seed, x / 130, 0) * 0.6 + noise(seed + 1, x / 45, 0) * 0.3 + noise(seed + 2, x / 13, 0) * 0.1;
  return Math.round(SURFACE_TOP + n * (SURFACE_LOW - SURFACE_TOP));
}

/** [block, first depth, size of a vein, how much of the rock it fills] */
const ORES: [B, number, number, number][] = [
  [B.Gold, 300, 5, 0.06],
  [B.Iron, 225, 5, 0.1],
  [B.Coal, 150, 6, 0.13],
];

export function generate(seed: number, w = 2048, h = 512): World {
  const world = new World(w, h);
  const surface = Array.from({ length: w }, (_, x) => surfaceAt(seed, x));

  for (let x = 0; x < w; x++) {
    const top = surface[x];
    const dirt = 5 + Math.floor(noise(seed + 10, x / 9, 0) * 8);
    const sandy = noise(seed + 11, x / 60, 0) > 0.78;
    for (let y = top; y < h; y++) {
      const i = y * w + x;
      const depth = y - top;
      let b = depth < dirt ? (sandy ? B.Sand : depth === 0 ? B.Grass : B.Dirt) : B.Stone;
      if (b === B.Stone) {
        for (let o = 0; o < ORES.length; o++) {
          const [ore, from, size, share] = ORES[o];
          if (y >= from && noise2(seed + 20 + o * 2, x / size, y / size) < 0.12 + share) {
            b = ore;
            break;
          }
        }
      }
      if (depth > 0) world.walls[i] = depth < dirt ? B.Dirt : B.Stone;

      // Long tunnels, a few of which reach the surface, and round caves deeper down.
      const tunnel = Math.abs(noise2(seed + 40, x / 34, y / 22) - 0.5);
      const cave = noise2(seed + 50, x / 24, y / 15);
      const open = depth > 14 || noise(seed + 60, x / 40, 0) > 0.72;
      if (open && (tunnel < 0.03 || (depth > 40 && cave > 0.7))) b = B.Air;
      if (y === h - 1) b = B.Bedrock;
      world.blocks[i] = b;
    }
  }

  let next = 6;
  for (let x = 4; x < w - 4; x++) {
    if (x < next || world.get(x, surface[x]) !== B.Grass || hash(seed + 70, x, 0) > 0.35) continue;
    plantTree(world, x, surface[x] - 1, 5 + Math.floor(hash(seed + 71, x, 0) * 5));
    next = x + 6;
  }
  return world;
}

function plantTree(world: World, x: number, foot: number, height: number): void {
  const crown = foot - height;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (Math.abs(dx) + Math.abs(dy) > 3) continue;
      if (world.get(x + dx, crown + dy) === B.Air) world.set(x + dx, crown + dy, B.Leaves);
    }
  }
  for (let y = foot; y > crown; y--) world.set(x, y, B.Wood);
}

function groundAt(world: World, x: number): number {
  let y = 0;
  while (!world.isSolid(x, y)) y++;
  return y;
}

/** Feet of a new player: near the middle, on ground that is as flat as possible. */
export function spawnPoint(world: World): { x: number; y: number } {
  const middle = Math.floor(world.w / 2);
  let best = { x: middle, y: groundAt(world, middle), rough: Infinity };
  for (let step = 0; step < world.w - 20 && best.rough > 2; step++) {
    const x = middle + (step % 2 ? (step + 1) / 2 : -step / 2);
    const y = groundAt(world, x);
    if (y < 2) continue;
    let rough = 0;
    for (let dx = -6; dx <= 6; dx++) rough = Math.max(rough, Math.abs(groundAt(world, x + dx) - y));
    if (rough < best.rough) best = { x, y, rough };
  }
  return { x: best.x + 0.5, y: best.y };
}
