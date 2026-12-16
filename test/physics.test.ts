import { beforeEach, expect, test } from 'vitest';
import { B } from '../src/games/burrow/blocks.ts';
import { type Body, type Move, PLAYER_W, stepBody } from '../src/games/burrow/physics.ts';
import { World } from '../src/games/burrow/world.ts';

let world: World;
const at = (x: number, y: number): Body => ({ x, y, vx: 0, vy: 0, grounded: false });
function run(n: number, m: Partial<Move>, b = at(10, 40)): Body {
  for (let i = 0; i < n; i++) stepBody(world, b, { left: false, right: false, jump: false, ...m });
  return b;
}

beforeEach(() => {
  world = new World(64, 160);
  for (let y = 40; y < 160; y++) for (let x = 0; x < 64; x++) world.set(x, y, B.Stone);
});

test('stands still on the ground', () => {
  const b = run(40, {});
  expect(b.y).toBeCloseTo(40);
  expect(b.grounded).toBe(true);
});

test('runs about 8 blocks in a second', () => {
  const b = run(20, { right: true });
  expect(b.x - 10).toBeGreaterThan(7);
  expect(b.x - 10).toBeLessThan(8.1);
});

test('jumps 3 blocks high but not 4', () => {
  const b = run(2, {});
  let top = b.y;
  for (let i = 0; i < 20; i++) top = Math.min(top, run(1, { jump: true }, b).y);
  expect(40 - top).toBeGreaterThan(3);
  expect(40 - top).toBeLessThan(4);
});

test('stops at a wall without entering it', () => {
  world.set(14, 39, B.Stone);
  world.set(14, 38, B.Stone);
  expect(run(60, { right: true }).x).toBeCloseTo(14 - PLAYER_W / 2, 2);
});

test('does not fall through a 1-block floor from 100 blocks up', () => {
  world.blocks.fill(B.Air);
  world.set(10, 120, B.Stone);
  const b = run(200, {}, at(10.5, 20));
  expect(b.grounded).toBe(true);
  expect(b.y).toBeCloseTo(120);
});

test('does not leave the world at the left side', () => {
  expect(run(200, { left: true }).x).toBeCloseTo(PLAYER_W / 2, 2);
});

test('hits its head on a low ceiling and fits in a gap 2 blocks high', () => {
  for (let x = 12; x < 30; x++) world.set(x, 37, B.Stone);
  const b = run(30, { right: true, jump: false });
  expect(b.x).toBeGreaterThan(15);
  expect(run(1, { jump: true }, b).y).toBeGreaterThan(39.7);
});

test('walks up steps of 1 block without jumping, but not under a low ceiling', () => {
  for (let s = 0; s < 4; s++) for (let x = 14 + s * 2; x < 40; x++) world.set(x, 39 - s, B.Stone);
  const b = run(40, { right: true });
  expect(b.x).toBeGreaterThan(22);
  expect(b.y).toBeCloseTo(36);
  world.set(13, 37, B.Stone);
  world.set(14, 37, B.Stone);
  expect(run(40, { right: true }).x).toBeLessThan(14);
});
