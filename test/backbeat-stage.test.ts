import { expect, test } from 'vitest';
import { apply, audible, decode, encode, newStage } from '../src/games/backbeat/stage.ts';

test('put, move and empty', () => {
  const s = newStage();
  expect(apply(s, { t: 'put', slot: 0, sound: 'b1' })).toBe(true);
  expect(apply(s, { t: 'put', slot: 3, sound: 'b1' })).toBe(true);
  expect(s.slots[0].sound).toBeNull();
  expect(s.slots[3].sound).toBe('b1');
  expect(apply(s, { t: 'put', slot: 3, sound: null })).toBe(true);
  expect(s.slots[3].sound).toBeNull();
});

test.each([
  { t: 'put', slot: 8, sound: 'b1' },
  { t: 'put', slot: 1.5, sound: 'b1' },
  { t: 'put', slot: 0, sound: 'nope' },
  { t: 'put', slot: 0, sound: 'toString' },
  { t: 'toggle', slot: -1 },
  { t: 'tempo', bpm: 69 },
  { t: 'tempo', bpm: 141 },
  { t: 'tempo', bpm: 100.5 },
  { t: 'playing', on: 'yes' },
  { t: 'load', code: 'garbage' },
  { t: 'dance' },
  null,
  'put',
])('refuses %j and changes nothing', (m) => {
  const s = newStage();
  const before = structuredClone(s);
  expect(apply(s, m)).toBe(false);
  expect(s).toEqual(before);
});

test('toggle, playing and tempo', () => {
  const s = newStage();
  expect(apply(s, { t: 'toggle', slot: 2 })).toBe(true);
  expect(s.slots[2].on).toBe(false);
  expect(apply(s, { t: 'playing', on: false })).toBe(true);
  expect(s.playing).toBe(false);
  expect(apply(s, { t: 'tempo', bpm: 140 })).toBe(true);
  expect(s.bpm).toBe(140);
});

test('solo wins over the rest, mute wins over solo', () => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'b1' });
  apply(s, { t: 'put', slot: 1, sound: 'l1' });
  apply(s, { t: 'solo', slot: 1 });
  expect([audible(s, 0), audible(s, 1)]).toEqual([false, true]);
  apply(s, { t: 'mute', slot: 1 });
  expect(audible(s, 1)).toBe(false);
  expect(audible(s, 5)).toBe(false); // empty
});

test('save code round-trips and refuses junk', () => {
  const s = newStage();
  apply(s, { t: 'put', slot: 2, sound: 'v4' });
  apply(s, { t: 'put', slot: 7, sound: 'c1' });
  apply(s, { t: 'tempo', bpm: 128 });
  apply(s, { t: 'mute', slot: 2 });
  apply(s, { t: 'toggle', slot: 7 });
  apply(s, { t: 'solo', slot: 0 });
  expect(decode(encode(s))).toEqual(s);
  expect(encode(s).length).toBeLessThan(80);
  expect(decode('x'.repeat(201))).toBeNull();
  expect(decode(encode(s).replace('v4', 'zz'))).toBeNull();
  expect(decode(encode(s).replace('128', '200'))).toBeNull();
});

test('a sound twice in a code is refused', () => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'b1' });
  const code = encode(s);
  apply(s, { t: 'put', slot: 1, sound: 'l1' });
  expect(decode(encode(s).replace('l1', 'b1'))).toBeNull();
  expect(decode(code)).not.toBeNull();
});

test('load replaces the stage', () => {
  const a = newStage();
  apply(a, { t: 'put', slot: 4, sound: 'l3' });
  const b = newStage();
  expect(apply(b, { t: 'load', code: encode(a) })).toBe(true);
  expect(b).toEqual(a);
});
