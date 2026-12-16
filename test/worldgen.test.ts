import { expect, test } from 'vitest';
import { B } from '../src/games/burrow/blocks.ts';
import { generate, spawnPoint } from '../src/games/burrow/worldgen.ts';

const w = generate(42);
const count = (b: B, y0: number, y1: number) =>
  w.blocks.subarray(y0 * w.w, y1 * w.w).reduce((n, x) => n + (x === b ? 1 : 0), 0);

test('same seed, same world; other seed, other world', () => {
  expect(Buffer.compare(generate(42).blocks, w.blocks)).toBe(0);
  expect(Buffer.compare(generate(43).blocks, w.blocks)).not.toBe(0);
});

test('bottom row is bedrock', () => {
  for (let x = 0; x < w.w; x++) expect(w.get(x, 511)).toBe(B.Bedrock);
});

test('gold is only deep and rarer than coal', () => {
  expect(count(B.Gold, 0, 256)).toBe(0);
  expect(count(B.Gold, 256, 512)).toBeGreaterThan(200);
  expect(count(B.Coal, 0, 512)).toBeGreaterThan(count(B.Gold, 0, 512) * 2);
});

test('there are trees, and caves fill 10 to 35 percent of the underground', () => {
  expect(count(B.Leaves, 0, 256)).toBeGreaterThan(500);
  const air = count(B.Air, 256, 511) / (2048 * 255);
  expect(air).toBeGreaterThan(0.1);
  expect(air).toBeLessThan(0.35);
});

test('spawn is free and stands on ground, for 20 seeds', () => {
  for (let s = 0; s < 20; s++) {
    const g = generate(s);
    const p = spawnPoint(g);
    const x = Math.floor(p.x);
    expect(g.isSolid(x, p.y)).toBe(true);
    expect(g.isSolid(x, p.y - 1) || g.isSolid(x, p.y - 2)).toBe(false);
  }
}, 30_000);

test('the ground around the start is easy: at most 4 blocks up or down within 6 blocks', () => {
  for (let s = 0; s < 10; s++) {
    const g = generate(s);
    const p = spawnPoint(g);
    for (let dx = -6; dx <= 6; dx++) {
      let y = 0;
      while (!g.isSolid(Math.floor(p.x) + dx, y)) y++;
      expect(Math.abs(y - p.y)).toBeLessThanOrEqual(4);
    }
  }
}, 30_000);
