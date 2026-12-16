import { beforeEach, expect, test } from 'vitest';
import { C, closingOrder, CLOSE_FROM, type Dir, H, P, Round, W } from '../src/games/fuse/rules.ts';
import { walk } from '../src/games/fuse/walk.ts';

const UP = 1, RIGHT = 2, DOWN = 3, LEFT = 4;
let r: Round;
let seq = 0;
const me = () => r.fighters[0];
const go = (dir: number, steps = 1, n = 0) => {
  for (let i = 0; i < steps; i++) {
    r.act(n, { seq: ++seq, dir: dir as Dir, bomb: false });
    r.step();
  }
};
const bomb = (n = 0) => r.act(n, { seq: ++seq, dir: 0, bomb: true });
const wait = (steps: number) => go(0, steps);
const put = (n: number, x: number, y: number) => Object.assign(r.fighters[n], { x, y });
const set = (x: number, y: number, c: C) => (r.cells[y * W + x] = c);
const cell = (x: number, y: number) => r.cells[y * W + x];
const burning = () => r.flames.map((f) => `${f.x},${f.y}`).sort();

/** An empty field with only the pillars; fighters 1 to 3 stand far away. */
beforeEach(() => {
  r = new Round(1, ['a', 'b', 'c', 'd']);
  for (let i = 0; i < r.cells.length; i++) if (r.cells[i] === C.Block) r.cells[i] = C.Floor;
});

test('the field: pillars, walls, free start corners, the same for the same seed', () => {
  const a = new Round(5, ['a', 'b', 'c', 'd']);
  expect(a.cells).toEqual(new Round(5, ['a', 'b', 'c', 'd']).cells);
  expect(a.cells).not.toEqual(new Round(6, ['a', 'b', 'c', 'd']).cells);
  expect(a.fighters.map((f) => [f.x, f.y])).toEqual([[1, 1], [13, 11], [13, 1], [1, 11]]);
  const at = (x: number, y: number) => a.cells[y * W + x];
  expect([at(0, 5), at(14, 3), at(3, 12), at(2, 2), at(12, 10)]).toEqual([C.Wall, C.Wall, C.Wall, C.Pillar, C.Pillar]);
  for (const [x, y] of [[1, 1], [2, 1], [1, 2], [13, 11], [12, 11], [13, 10], [13, 1], [12, 1], [13, 2], [1, 11], [2, 11], [1, 10]]) expect(at(x, y)).toBe(C.Floor);
  const blocks = a.cells.filter((c) => c === C.Block).length;
  expect(blocks).toBeGreaterThan(60);
  expect(blocks).toBeLessThan(95);
});

test('walks 1.7 cells in 10 steps, and stops in the middle of the last free cell', () => {
  go(RIGHT, 10);
  expect(me().x).toBeCloseTo(2.7);
  go(LEFT, 60);
  expect([me().x, me().y]).toEqual([1, 1]);
});

test('turns a corner when a bit off the lane, but not from the middle of a pillar', () => {
  put(0, 3.4, 1);
  go(DOWN, 12);
  expect(me().x).toBe(3);
  expect(me().y).toBeGreaterThan(2);
  put(0, 2.4, 1); // in front of a pillar, nearer to column 2 but leaning to column 3
  go(DOWN, 20);
  expect(me().x).toBe(3);
  expect(me().y).toBeGreaterThan(2);
  put(0, 2, 1);
  go(DOWN, 10);
  expect([me().x, me().y]).toEqual([2, 1]);
});

test('never ends in a cell that is not free, wherever it walks', () => {
  const a = new Round(3, ['a']);
  const f = a.fighters[0];
  const blocked = (x: number, y: number) => a.cells[y * W + x] !== C.Floor;
  for (let i = 0; i < 5000; i++) {
    walk(f, (1 + (Math.imul(i >> 3, 2654435761) >>> 30)) as Dir, blocked);
    expect(blocked(Math.round(f.x), Math.round(f.y))).toBe(false);
    expect(Number.isInteger(f.x) || Number.isInteger(f.y)).toBe(true);
  }
});

test('walks off the own bomb but not back on it; others cannot walk onto it', () => {
  bomb();
  go(RIGHT, 12);
  expect(me().x).toBeGreaterThan(2);
  go(LEFT, 10);
  expect(me().x).toBe(2);
  put(1, 1, 3);
  go(UP, 10, 1);
  expect(r.fighters[1].y).toBe(2);
});

test('only as many bombs as allowed, and never two in one cell', () => {
  bomb();
  me().bombs = 2;
  bomb();
  expect(r.bombs).toHaveLength(1);
  put(0, 3, 1);
  bomb();
  put(0, 5, 1);
  bomb();
  expect(r.bombs).toHaveLength(2);
  wait(51);
  bomb();
  expect(r.bombs).toHaveLength(1);
});

test('explodes at step 50, in a cross that stops at pillars and takes one block per side', () => {
  put(0, 3, 5);
  me().blast = 3;
  set(5, 5, C.Block);
  set(6, 5, C.Block);
  set(3, 4, C.Pillar);
  bomb();
  put(0, 13, 5);
  wait(49);
  expect([r.bombs.length, r.flames.length]).toEqual([1, 0]);
  wait(1);
  expect(r.bombs).toHaveLength(0);
  expect(burning()).toEqual(['1,5', '2,5', '3,5', '3,6', '3,7', '3,8', '4,5', '5,5'].sort());
  expect([cell(5, 5), cell(6, 5), cell(3, 4)]).toEqual([C.Floor, C.Block, C.Pillar]);
  wait(10);
  expect(r.flames).toHaveLength(0);
});

test('the normal blast reaches 2 cells, and one bomb sets off the next in the same step', () => {
  put(0, 5, 5);
  bomb();
  wait(20);
  put(1, 7, 5);
  bomb(1);
  put(0, 13, 9);
  put(1, 11, 9);
  wait(30);
  expect(r.bombs).toHaveLength(0);
  expect(burning()).toContain('9,5');
  expect(burning()).not.toContain('10,5');
});

test('who leaves within 2 steps of the flames lives; at the third step it is too late', () => {
  for (const [late, out] of [[2, false], [3, true]] as const) {
    put(0, 5, 5);
    me().out = false;
    bomb();
    wait(50);
    wait(late - 1);
    put(0, 13, 5);
    if (out) put(0, 5, 5);
    wait(1);
    expect(me().out).toBe(out);
    wait(12);
  }
  put(0, 5, 5);
  expect(r.flames).toHaveLength(0);
});

test('a broken block can leave a gift; its own blast spares it, a later blast destroys it', () => {
  r.drop = () => P.Blast;
  put(0, 3, 5);
  set(5, 5, C.Block);
  bomb();
  put(0, 13, 5);
  wait(61);
  expect(r.gifts).toEqual([{ x: 5, y: 5, p: P.Blast }]);
  put(0, 4, 5);
  bomb();
  put(0, 13, 5);
  wait(51);
  expect(r.gifts).toEqual([]);
});

test('gifts make you stronger, up to a limit', () => {
  for (let i = 0; i < 9; i++) {
    for (const p of [P.Bomb, P.Blast, P.Speed]) {
      r.gifts.push({ x: 1, y: 1, p });
      wait(1);
    }
  }
  expect(r.gifts).toEqual([]);
  expect([me().bombs, me().blast]).toEqual([6, 7]);
  expect(me().speed).toBeCloseTo(0.245);
});

test('about a third of the blocks leave a gift', () => {
  let n = 0;
  for (let i = 0; i < 2000; i++) if (r.drop() !== null) n++;
  expect(n / 2000).toBeGreaterThan(0.3);
  expect(n / 2000).toBeLessThan(0.4);
});

test('the last one wins; two out in the same step is a draw', () => {
  expect(r.result()).toBeUndefined();
  r.knockOut(1);
  r.knockOut(2);
  expect(r.result()).toBeUndefined();
  r.knockOut(3);
  expect(r.result()).toBe(0);
  r.fighters[3].out = false;
  put(3, 5, 5);
  put(0, 5, 6);
  bomb(3);
  wait(53);
  expect(r.result()).toBeNull();
});

test('someone who is out does nothing any more', () => {
  r.knockOut(0);
  bomb();
  go(RIGHT, 5);
  expect([r.bombs.length, me().x]).toEqual([0, 1]);
});

test('the walls close from step 1800, clockwise, and take what is in their way', () => {
  expect(closingOrder.slice(0, 2)).toEqual([[1, 1], [2, 1]]);
  expect(new Set(closingOrder.map(String)).size).toBe((W - 2) * (H - 2));
  put(0, 2, 1);
  wait(CLOSE_FROM - 1);
  expect(cell(1, 1)).toBe(C.Floor);
  r.gifts.push({ x: 3, y: 1, p: P.Bomb });
  wait(1);
  expect([cell(1, 1), me().out]).toEqual([C.Wall, false]);
  wait(4);
  expect([cell(2, 1), me().out, r.gifts.length]).toEqual([C.Wall, true, 1]);
  wait(4);
  expect(r.gifts).toHaveLength(0);
});

test.each([1, 2, 3])('four people who do nothing: the round still ends in 2 minutes (seed %i)', (seed) => {
  const a = new Round(seed, ['a', 'b', 'c', 'd']);
  while (a.result() === undefined && a.tick < 3000) a.step();
  expect(a.tick).toBeLessThanOrEqual(2400);
});
