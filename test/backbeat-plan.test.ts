import { expect, test } from 'vitest';
import { plan } from '../src/games/backbeat/plan.ts';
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
