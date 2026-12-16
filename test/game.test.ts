import { beforeEach, expect, test } from 'vitest';
import { B } from '../src/games/burrow/blocks.ts';
import { Game } from '../src/games/burrow/game.ts';
import { fromB64, type BurrowMsg } from '../src/games/burrow/messages.ts';
import { type Input, NEUTRAL, startingSlots } from '../src/games/burrow/rules.ts';
import { World } from '../src/games/burrow/world.ts';

let w: World;
let g: Game;
const got: Record<string, BurrowMsg[]> = {};
const seq: Record<string, number> = {};
const join = (n: string) => {
  const box: BurrowMsg[] = [];
  got[n] = box;
  seq[n] = 0;
  g.join(n, (m) => box.push(structuredClone(m)));
};
const send = (n: string, i: Partial<Input>) => g.input(n, { ...NEUTRAL, ...i, seq: ++seq[n] });
const steps = (n: number, inputs: Record<string, Partial<Input>> = {}) => {
  for (let k = 0; k < n; k++) {
    for (const [name, i] of Object.entries(inputs)) send(name, i);
    g.step();
  }
};
type StepMsg = Extract<BurrowMsg, { t: 'step' }>;
const last = (n: string) => got[n].filter((m): m is StepMsg => m.t === 'step').at(-1)!;
const changes = (n: string) => got[n].flatMap((m) => (m.t === 'step' ? m.changes : []));
const saved = (name: string, x: number, y: number) => ({ name, x, y, slots: startingSlots() });

beforeEach(() => {
  w = new World(512, 128);
  for (let y = 60; y < 128; y++) for (let x = 0; x < 512; x++) w.set(x, y, B.Stone);
  g = new Game(w, [saved('near', 258.5, 60), saved('far', 20.5, 60), saved('stuck', 100.5, 80)]);
});

test('a new player spawns on the ground with the starting items', () => {
  join('a');
  steps(2, { a: {} });
  expect(last('a').me.body).toMatchObject({ y: 60, grounded: true });
  expect(last('a').me.slots).toEqual(startingSlots());
  expect(last('a').ack).toBe(2);
});

test('a player nearby receives the change, and sees the other player', () => {
  join('a');
  join('near');
  steps(18, { a: { dig: [257, 60] }, near: {} });
  expect(changes('near')).toEqual([{ x: 257, y: 60, b: B.Air }]);
  expect(last('near').others).toEqual([{ name: 'a', x: 256.5, y: 60 }]);
});

test('a player far away gets no change, but the chunk shows it later', () => {
  join('a');
  join('far');
  steps(18, { a: { dig: [257, 60] }, far: {} });
  expect(changes('far')).toEqual([]);
  g.leave('a');
  for (let n = 0; n < 900 && !got.far.some((m) => m.t === 'chunk' && m.cx === 8 && m.cy === 1); n++) steps(1, { far: { right: true } });
  const chunk = got.far.find((m) => m.t === 'chunk' && m.cx === 8 && m.cy === 1) as Extract<BurrowMsg, { t: 'chunk' }>;
  expect(fromB64(chunk.data)[(60 - 32) * 32 + 1]).toBe(B.Air);
});

test('each chunk is sent once', () => {
  join('a');
  steps(30, { a: {} });
  const ids = got.a.flatMap((m) => (m.t === 'chunk' ? [`${m.cx},${m.cy}`] : []));
  expect(ids.length).toBe(new Set(ids).size);
  expect(ids).toContain('8,1');
});

test('two players finish the same block in the same step: exactly one item exists', () => {
  join('a');
  join('near');
  steps(20, { a: { dig: [257, 60] }, near: { dig: [257, 60] } });
  const stones = ['a', 'near'].flatMap((n) => last(n).me.slots).filter((s) => s?.b === B.Stone);
  expect(stones).toEqual([{ b: B.Stone, n: 1 }]);
});

test('without input a running player stops', () => {
  join('a');
  steps(10, { a: { right: true } });
  steps(20);
  const x = last('a').me.body.x;
  steps(20);
  expect(last('a').me.body.x).toBe(x);
  expect(last('a').me.body.vx).toBe(0);
});

test('100 inputs sent at once move the player no faster than 1 input per step', () => {
  join('a');
  const x = 256.5;
  for (let k = 0; k < 100; k++) send('a', { right: true });
  steps(5);
  expect(last('a').me.body.x - x).toBeLessThan(5 * 0.4 + 0.01);
});

test('inputs that arrive late are all used, after a short wait', () => {
  join('a');
  steps(5, { a: { right: true } });
  steps(4);
  for (let k = 0; k < 4; k++) send('a', { right: true });
  steps(6, { a: { right: true } });
  expect(last('a').ack).toBe(15);
});

test('leave, then join: same position and same slots', () => {
  join('a');
  steps(30, { a: { right: true } });
  steps(18, { a: { dig: [265, 60] } });
  steps(3, { a: {} });
  const before = last('a').me;
  g.leave('a');
  expect(g.online()).toEqual([]);
  join('a');
  steps(1, { a: {} });
  expect(last('a').me.body.x).toBeCloseTo(before.body.x);
  expect(last('a').me.slots).toEqual(before.slots);
});

test('joining at a saved position inside stone moves the player up to free space', () => {
  join('stuck');
  steps(5, { stuck: {} });
  expect(last('stuck').me.body).toMatchObject({ x: 100.5, y: 60 });
});

test('a second join with the same name stops messages to the first connection', () => {
  join('a');
  steps(2, { a: {} });
  const first = got.a;
  join('a');
  const n = first.length;
  steps(5, { a: {} });
  expect(first.length).toBe(n);
  expect(got.a.length).toBeGreaterThan(5);
  expect(g.online()).toEqual(['a']);
});

test('after a connection stall the player is soon up to date again', () => {
  join('a');
  steps(5, { a: {} });
  steps(14);
  for (let k = 0; k < 8; k++) send('a', {}); // the stalled inputs arrive together
  steps(30, { a: {} });
  expect(last('a').ack).toBe(seq.a);
});
