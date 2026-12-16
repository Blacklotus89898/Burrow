import { expect, test } from 'vitest';
import { computeLight } from '../src/games/burrow/light.ts';
import { B } from '../src/games/burrow/blocks.ts';
import { World } from '../src/games/burrow/world.ts';

test('light: 15 in the open, 14 at a torch, 13 next to it, 0 deep in rock', () => {
  const w = new World(128, 128);
  for (let y = 20; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      w.set(x, y, B.Stone);
      if (y > 20) w.walls[y * 128 + x] = B.Stone;
    }
  for (let x = 60; x < 64; x++) w.set(x, 90, B.Air);
  w.set(60, 90, B.Torch);
  const at = (x: number, y: number) => computeLight(w, x - 3, y - 2, 8, 6)[2 * 8 + 3];
  expect(at(50, 10)).toBe(15);
  expect(at(50, 20)).toBe(12);
  expect(at(60, 90)).toBe(14);
  expect(at(61, 90)).toBe(13);
  expect(at(60, 91)).toBe(11);
  expect(at(60, 60)).toBe(0);
});
