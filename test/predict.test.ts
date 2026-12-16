import { beforeEach, expect, test } from 'vitest';
import { Predictor } from '../src/games/burrow/predict.ts';
import { B } from '../src/games/burrow/blocks.ts';
import { Game } from '../src/games/burrow/game.ts';
import { type BurrowMsg } from '../src/games/burrow/messages.ts';
import { type Input, NEUTRAL, startingSlots } from '../src/games/burrow/rules.ts';
import { generate } from '../src/games/burrow/worldgen.ts';
import { World } from '../src/games/burrow/world.ts';

let world: World;
let game: Game;
let p: Predictor;
let toServer: { at: number; i: Input }[];
let toClient: { at: number; m: BurrowMsg }[];
let now: number;
let seq: number;
const DELAY = 5;

/** One step of 50 ms with the same delay in both directions. */
function tick(i: Partial<Input> | null) {
  now++;
  while (toClient[0]?.at <= now) p.server(toClient.shift()!.m);
  if (i && p.me) {
    const full = { ...NEUTRAL, ...i, seq: ++seq };
    p.local(full);
    toServer.push({ at: now + DELAY, i: structuredClone(full) });
  }
  while (toServer[0]?.at <= now) game.input('a', toServer.shift()!.i);
  game.step();
}

beforeEach(() => {
  world = generate(7, 512, 256);
  game = new Game(world);
  toServer = [];
  toClient = [];
  now = seq = 0;
  p = new Predictor(512, 256, 'a');
  game.join('a', (m) => toClient.push({ at: now + DELAY, m: structuredClone(m) }));
  for (let k = 0; k < 40; k++) tick({});
});

test('your own player moves in the same step, before the server answers', () => {
  const x = p.me!.body.x;
  tick({ right: true });
  expect(p.me!.body.x).toBeGreaterThan(x);
});

test('predictor and game agree after 200 random inputs sent with a 5-step delay', () => {
  let r = 1;
  const rnd = (n: number) => (r = (r * 48271) % 2147483647) % n;
  let i: Partial<Input> = {};
  for (let k = 0; k < 200; k++) {
    if (k % 12 === 0) {
      const { x, y } = p.me!.body;
      const near = (): [number, number] => [Math.floor(x) + rnd(7) - 3, Math.floor(y) + rnd(6) - 3];
      i = { left: rnd(3) === 0, right: rnd(2) === 0, jump: rnd(2) === 0, dig: rnd(2) ? near() : null, place: rnd(2) ? near() : null };
    }
    tick(i);
  }
  for (let k = 0; k < 2 * DELAY + 2; k++) tick({});
  for (let k = 0; k < 2 * DELAY + 2; k++) tick(null);
  const real = game.players()[0];
  expect(seq).toBeGreaterThan(200);
  expect(p.me!.body.x).toBeCloseTo(real.x, 6);
  expect(p.me!.body.y).toBeCloseTo(real.y, 6);
  expect(p.me!.slots).toEqual(real.slots);
  expect(real.slots).not.toEqual(startingSlots()); // it really dug or placed something
  const cx = Math.floor(real.x / 32);
  const cy = Math.floor(real.y / 32);
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) expect(p.world.chunk(cx + dx, cy + dy)).toEqual(world.chunk(cx + dx, cy + dy));
});

test('a placed block that the server refuses disappears and the item comes back', () => {
  const { x, y } = p.me!.body;
  const at: [number, number] = [Math.floor(x) + 2, Math.floor(y) - 1];
  for (const dy of [-1, 0]) for (const w of [world, p.world]) w.set(at[0], at[1] + dy, B.Air);
  for (const w of [world, p.world]) w.set(at[0], at[1] + 1, B.Stone);
  // Someone else fills the place on the server; this browser does not know yet.
  world.set(at[0], at[1], B.Gold);
  tick({ place: at });
  expect(p.world.get(...at)).toBe(B.Plank);
  expect(p.me!.slots[0]!.n).toBe(49);
  for (let k = 0; k < 2 * DELAY + 2; k++) tick({});
  expect(p.world.get(...at)).not.toBe(B.Plank);
  expect(p.me!.slots[0]!.n).toBe(50);
});
