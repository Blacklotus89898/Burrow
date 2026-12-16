import { beforeEach, expect, test } from 'vitest';
import { B } from '../src/games/burrow/blocks.ts';
import { addItem, applyInput, type Input, NEUTRAL, type Player, type Slot, startingSlots } from '../src/games/burrow/rules.ts';
import { World } from '../src/games/burrow/world.ts';

let w: World;
let p: Player;
const go = (i: Partial<Input>, n = 1, others: Player['body'][] = []) => {
  const all = [];
  for (let k = 0; k < n; k++) all.push(...applyInput(w, p, { seq: 0, ...NEUTRAL, ...i }, others));
  return all;
};
const slots = (...s: Slot[]): Slot[] => [...s, ...Array(8 - s.length).fill(null)];

// Player stands on stone (y 40) at x 10.5. Block (12, 39) is next to the feet.
beforeEach(() => {
  w = new World(64, 64);
  for (let y = 40; y < 64; y++) for (let x = 0; x < 64; x++) w.set(x, y, B.Stone);
  p = { name: 'a', body: { x: 10.5, y: 40, vx: 0, vy: 0, grounded: true }, slots: slots(), dig: null };
});

test('stone breaks after 18 steps, not 17, and goes to the inventory', () => {
  expect(go({ dig: [12, 40] }, 17)).toEqual([]);
  expect(w.get(12, 40)).toBe(B.Stone);
  expect(go({ dig: [12, 40] })).toEqual([{ x: 12, y: 40, b: B.Air }]);
  expect(w.get(12, 40)).toBe(B.Air);
  expect(p.slots[0]).toEqual({ b: B.Stone, n: 1 });
});

test('changing the target or letting go restarts the dig', () => {
  go({ dig: [12, 40] }, 17);
  go({ dig: [8, 40] });
  go({ dig: [12, 40] });
  expect(w.get(12, 40)).toBe(B.Stone);
  go({ dig: [12, 40] }, 16);
  go({});
  go({ dig: [12, 40] });
  expect(w.get(12, 40)).toBe(B.Stone);
});

test('a block 6 away cannot be dug or used for placing', () => {
  p.slots = slots({ b: B.Plank, n: 5 });
  expect(go({ dig: [16, 40] }, 40)).toEqual([]);
  expect(go({ place: [16, 39] })).toEqual([]);
  expect(p.slots[0]).toEqual({ b: B.Plank, n: 5 });
});

test('bedrock and air cannot be dug', () => {
  w.set(12, 40, B.Bedrock);
  expect(go({ dig: [12, 40] }, 200)).toEqual([]);
  expect(go({ dig: [12, 39] }, 200)).toEqual([]);
});

test('with a full inventory the block breaks and slots stay the same', () => {
  p.slots = Array.from({ length: 8 }, () => ({ b: B.Coal, n: 999 }));
  const before = structuredClone(p.slots);
  expect(go({ dig: [12, 40] }, 18)).toHaveLength(1);
  expect(p.slots).toEqual(before);
});

test('the 1000th dirt uses a second slot', () => {
  const s = slots({ b: B.Dirt, n: 999 });
  expect(addItem(s, B.Dirt)).toBe(true);
  expect(s[0]).toEqual({ b: B.Dirt, n: 999 });
  expect(s[1]).toEqual({ b: B.Dirt, n: 1 });
});

test('placing uses one item and an empty stack becomes null', () => {
  p.slots = slots({ b: B.Plank, n: 2 });
  expect(go({ place: [12, 39] })).toEqual([{ x: 12, y: 39, b: B.Plank }]);
  expect(p.slots[0]).toEqual({ b: B.Plank, n: 1 });
  go({ place: [13, 39] });
  expect(p.slots[0]).toBeNull();
});

test('a block cannot float: needs a neighbour block or a wall behind it', () => {
  p.slots = slots({ b: B.Plank, n: 9 });
  expect(go({ place: [12, 37] })).toEqual([]);
  expect(go({ place: [12, 39] })).toHaveLength(1);
  w.walls[37 * 64 + 12] = B.Dirt;
  expect(go({ place: [12, 37] })).toHaveLength(1);
});

test('a solid block cannot be placed inside me or another player; a torch can', () => {
  p.slots = slots({ b: B.Plank, n: 9 }, { b: B.Torch, n: 9 });
  const other = { x: 12.5, y: 40, vx: 0, vy: 0, grounded: true };
  expect(go({ place: [10, 39] })).toEqual([]);
  expect(go({ place: [12, 39] }, 1, [other])).toEqual([]);
  expect(go({ place: [12, 39], slot: 1 }, 1, [other])).toHaveLength(1);
});

test('placing where a block already is does nothing', () => {
  p.slots = slots({ b: B.Plank, n: 9 });
  expect(go({ place: [12, 40] })).toEqual([]);
  expect(p.slots[0]!.n).toBe(9);
});

test('placing with an empty slot or slot 99 does nothing', () => {
  expect(go({ place: [12, 39], slot: 3 })).toEqual([]);
  expect(go({ place: [12, 39], slot: 99 })).toEqual([]);
});

test('a new player has 50 planks and 20 torches', () => {
  expect(startingSlots()).toEqual(slots({ b: B.Plank, n: 50 }, { b: B.Torch, n: 20 }));
});
