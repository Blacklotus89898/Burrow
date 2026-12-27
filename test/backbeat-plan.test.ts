import { expect, test } from 'vitest';
import { gateCatchUp, gateStop, newPresses, plan, planHits } from '../src/games/backbeat/plan.ts';
import { apply, newStage } from '../src/games/backbeat/stage.ts';

const c = { start: 0, bpm: 120 }; // 2 s bars
const one = () => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'b1' });
  return s;
};

test('books the next bar once, inside the window', () => {
  const s = one();
  const a = plan(c, s, -Infinity, 1.9);
  expect(a.segments).toEqual([{ slot: 0, sound: 'b1', at: 2, offset: 2, length: 2, bar: 1 }]);
  expect(plan(c, s, a.booked, 1.95).segments).toEqual([]); // no double booking
});

test('a late wake skips past bars', () => {
  const r = plan(c, one(), 0, 9.5); // woke 3 bars late
  expect(r.segments).toEqual([]);
  expect(plan(c, one(), r.booked, 9.95).segments.map((x) => x.bar)).toEqual([5]);
});

test('a change mid-bar shows only from the next bar', () => {
  const s = one();
  const r = plan(c, s, -Infinity, 1.95);
  apply(s, { t: 'put', slot: 0, sound: null });
  expect(plan(c, s, r.booked, 3.95).segments).toEqual([]);
});

test('stopped stage books nothing', () => {
  const s = one();
  apply(s, { t: 'playing', on: false });
  expect(plan(c, s, -Infinity, 1.95).segments).toEqual([]);
});

test('even bars play the first half of the loop', () => {
  const r = plan(c, one(), -Infinity, 3.95);
  expect(r.segments[0]).toMatchObject({ bar: 2, offset: 0 });
});

test('10 simulated minutes with a jittery timer: every bar once, in order', () => {
  const s = one();
  let booked = -Infinity;
  const bars: number[] = [];
  for (let t = 0; t < 599.8; t += 0.02 + Math.random() * 0.03) {
    const r = plan(c, s, booked, t);
    booked = r.booked;
    bars.push(...r.segments.map((x) => x.bar));
  }
  expect(bars).toEqual([...Array(300).keys()]);
});

const withMode = (mode: 'hit' | 'gate') => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'c2' });
  apply(s, { t: 'mode', slot: 0, mode });
  return s;
};

test('a gate plays its bar only while held', () => {
  const s = withMode('gate');
  expect(plan(c, s, -Infinity, 1.95).segments).toEqual([]);
  expect(plan(c, s, -Infinity, 1.95, new Set([0])).segments.map((x) => x.bar)).toEqual([1]);
});

test('a gate stops on the next beat', () => expect(gateStop(c, 1.2)).toBeCloseTo(1.5));

test("a short tap plays one hit on the next beat, with that beat's chord", () => {
  const s = withMode('hit');
  const p = newPresses();
  p.tapped.add(0);
  expect(planHits(c, s, p, 1.1)).toEqual([{ slot: 0, sound: 'c2', chord: 1, at: 1.5, beat: 3 }]);
  expect(planHits(c, s, p, 1.2)).toEqual([]);
});

test('holding repeats once per beat', () => {
  const s = withMode('hit');
  const p = newPresses();
  p.held.add(0);
  p.tapped.add(0);
  const beats: number[] = [];
  for (let t = 1.1; t < 3.0; t += 0.025) beats.push(...planHits(c, s, p, t).map((h) => h.beat));
  expect(beats).toEqual([3, 4, 5, 6]);
});

test('a loop or muted slot books no hits and drops its presses', () => {
  const s = withMode('hit');
  apply(s, { t: 'mute', slot: 0 });
  const p = newPresses();
  p.held.add(0);
  expect(planHits(c, s, p, 1)).toEqual([]);
  expect(p.held.size).toBe(0);
  const loop = one();
  const q = newPresses();
  q.tapped.add(0);
  expect(planHits(c, loop, q, 1)).toEqual([]);
  expect(q.tapped.size).toBe(0);
});

test('a gate pressed again after its next bar was booked still plays that bar', () => {
  const s = withMode('gate');
  // bar 1 (starts at 2 s) was booked at 1.95 while the key was up; pressed again at 1.97
  expect(gateCatchUp(c, s, 0, 1, 1.97)).toEqual({ slot: 0, sound: 'c2', at: 2, offset: 2, length: 2, bar: 1 });
  expect(gateCatchUp(c, s, 0, 0, 1.97)).toBeNull(); // not booked yet: the normal booking does it
  expect(gateCatchUp(c, one(), 0, 1, 1.97)).toBeNull(); // not a gate
});
