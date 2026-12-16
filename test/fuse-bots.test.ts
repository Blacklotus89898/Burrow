import { beforeEach, expect, test } from 'vitest';
import { Bot } from '../src/games/fuse/bots.ts';
import { C, CLOSE_FROM, FLAME, FUSE, P, reach, Round, W } from '../src/games/fuse/rules.ts';

let r: Round;
const set = (x: number, y: number, c: C) => (r.cells[y * W + x] = c);
const run = (bot: Bot, steps: number, n = 0) => {
  for (let i = 0; i < steps; i++) {
    r.act(n, bot.act(r, n));
    r.step();
  }
};

/** Only pillars; the other three stand far away. */
beforeEach(() => {
  r = new Round(1, ['a', 'b', 'c', 'd']);
  for (let i = 0; i < r.cells.length; i++) if (r.cells[i] === C.Block) r.cells[i] = C.Floor;
});

test.each([1, 2, 3, 4, 5])('gets away from a bomb under its feet (seed %i)', (seed) => {
  r.bombs.push({ x: 1, y: 1, owner: 1, age: 0, blast: 5 });
  run(new Bot(seed, 0), FUSE + FLAME);
  expect(r.fighters[0].out).toBe(false);
});

test('does not drop a bomb where it cannot get away', () => {
  set(1, 2, C.Block);
  set(4, 1, C.Block); // a corridor of 3 cells, all within reach of any bomb in it
  run(new Bot(1, 0), 200);
  expect(r.bombs).toHaveLength(0);
  expect(r.fighters[0].out).toBe(false);
});

test('a careless bot sometimes does', () => {
  set(1, 2, C.Block);
  set(4, 1, C.Block);
  run(new Bot(1, 1), 40);
  expect(r.bombs).toHaveLength(1);
});

test('notices the bomb of somebody else after 0.3 s, not at once', () => {
  Object.assign(r.fighters[0], { x: 5, y: 5 });
  const plans = (age: number) => {
    r.bombs = [{ x: 5, y: 5, owner: 1, age, blast: 2 }];
    return new Bot(1, 0).sees(r, 0).inDanger;
  };
  expect([plans(5), plans(6)]).toEqual([false, true]);
});

test('fetches a gift that is near', () => {
  r.gifts.push({ x: 4, y: 1, p: P.Bomb });
  run(new Bot(1, 0), 40);
  expect(r.gifts).toHaveLength(0);
});

test('walks to blocks and breaks them', () => {
  for (const y of [3, 5, 7]) set(3, y, C.Block);
  run(new Bot(2, 0), 400);
  expect(r.cells.filter((c) => c === C.Block).length).toBeLessThan(3);
});

test('200 rounds with 4 bots: they end, are no suicide club, and are quick to decide', () => {
  let early = 0;
  let beforeWalls = 0;
  let decisions = 0;
  let ms = 0;
  let length = 0;
  for (let seed = 1; seed <= 200; seed++) {
    r = new Round(seed, ['a', 'b', 'c', 'd']);
    const bots = [0, 1, 2, 3].map((n) => new Bot(seed * 10 + n));
    let blasts: { owner: number; from: number; until: number; at: Set<number> }[] = [];
    let self = false;
    while (r.result() === undefined) {
      const t = performance.now();
      const acts = bots.map((b, n) => (r.fighters[n].out ? null : b.act(r, n)));
      ms += performance.now() - t;
      decisions++;
      acts.forEach((a, n) => a && r.act(n, a));
      for (const b of r.bombs) if (b.age === FUSE - 1) blasts.push({ owner: b.owner, from: r.tick - FUSE, until: r.tick + FLAME, at: new Set(reach(r.cells, b).map((c) => c.y * W + c.x)) });
      const alive = r.fighters.map((f) => !f.out);
      const bombs = r.bombs.map((b) => ({ ...b, from: r.tick - b.age }));
      r.step();
      blasts = blasts.filter((b) => b.until >= r.tick);
      r.fighters.forEach((f, n) => {
        if (!alive[n] || !f.out || r.tick >= 400) return;
        const hit = blasts.filter((b) => b.at.has(Math.round(f.y) * W + Math.round(f.x)));
        if (!hit.length || hit.some((b) => b.owner !== n)) return;
        // Somebody who closes the way out with a later bomb has won that fight; that is no mistake.
        const dropped = Math.min(...hit.map((b) => b.from));
        const closedIn = bombs.some((b) => b.owner !== n && b.from >= dropped - 6 && Math.abs(b.x - f.x) + Math.abs(b.y - f.y) <= 4);
        if (!closedIn) self = true;
      });
      if (r.tick > 2400) throw new Error(`round ${seed} does not end`);
    }
    if (self) early++;
    if (r.tick < CLOSE_FROM) beforeWalls++;
    length += r.tick / 20 / 200;
  }
  console.log(`own mistake in the first 20 s: ${early}/200, over before the walls: ${beforeWalls}/200, mean ${length.toFixed(0)} s, ${(ms / decisions).toFixed(2)} ms for 4 bots`);
  expect(early).toBeLessThanOrEqual(20);
  expect(beforeWalls).toBeGreaterThanOrEqual(120);
  expect(ms / decisions).toBeLessThan(2);
}, 300_000);
