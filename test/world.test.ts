import { expect, test } from 'vitest';
import { B, BLOCKS } from '../src/games/burrow/blocks.ts';
import { World } from '../src/games/burrow/world.ts';

test('every block number has a definition', () => {
  for (let b = B.Air; b <= B.Bedrock; b++) expect(BLOCKS[b].name).toBeTruthy();
  expect(BLOCKS[B.Bedrock].digTicks).toBe(Infinity);
  expect(BLOCKS[B.Grass].drop).toBe(B.Dirt);
});

test('outside the world: solid at sides and bottom, open sky above', () => {
  const w = new World(64, 64);
  expect(w.isSolid(-1, 5)).toBe(true);
  expect(w.isSolid(64, 5)).toBe(true);
  expect(w.isSolid(5, 64)).toBe(true);
  expect(w.isSolid(5, -1)).toBe(false);
  w.set(-1, 0, B.Dirt);
  expect(w.blocks.every((b) => b === 0)).toBe(true);
});

test('a chunk copied to another world gives the same blocks', () => {
  const a = new World(64, 64);
  const b = new World(64, 64);
  a.set(33, 40, B.Gold);
  a.walls[40 * 64 + 34] = B.Stone;
  b.setChunk(1, 1, a.chunk(1, 1));
  expect(b.get(33, 40)).toBe(B.Gold);
  expect(b.wall(34, 40)).toBe(B.Stone);
});
