import { expect, test } from 'vitest';
import { apply, audible, decode, encode, newStage, playable } from '../src/games/backbeat/stage.ts';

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
  expect(encode(s).length).toBeLessThan(82) // 80 before styles, + "d-";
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

test('mode and move', () => {
  const s = newStage();
  expect(apply(s, { t: 'mode', slot: 1, mode: 'gate' })).toBe(true);
  expect(apply(s, { t: 'move', slot: 1, x: 0, y: 100 })).toBe(true);
  expect(s.slots[1]).toMatchObject({ mode: 'gate', x: 0, y: 100 });
  apply(s, { t: 'put', slot: 1, sound: 'v1' });
  expect(s.slots[1]).toMatchObject({ mode: 'gate', x: 0, y: 100, sound: 'v1' });
});

test.each([
  { t: 'mode', slot: 0, mode: 'drone' },
  { t: 'move', slot: 0, x: 101, y: 0 },
  { t: 'move', slot: 0, x: 5, y: -1 },
  { t: 'move', slot: 0, x: 5.5, y: 1 },
])('refuses %j', (m) => {
  const s = newStage();
  expect(apply(s, m)).toBe(false);
  expect(s).toEqual(newStage());
});

test('only loop characters are audible by themselves', () => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'b1' });
  apply(s, { t: 'mode', slot: 0, mode: 'hit' });
  expect([playable(s, 0), audible(s, 0)]).toEqual([true, false]);
});

test('bb2 round-trips a full stage; bb1 codes still load', () => {
  const s = newStage();
  ['b1', 'b2', 'l1', 'c1', 'v1', 'v2', 'c5', 'l5'].forEach((id, i) => {
    apply(s, { t: 'put', slot: i, sound: id });
    apply(s, { t: 'mode', slot: i, mode: 'gate' });
    apply(s, { t: 'move', slot: i, x: 100, y: 100 });
    apply(s, { t: 'mute', slot: i });
    apply(s, { t: 'solo', slot: i });
    apply(s, { t: 'toggle', slot: i });
  });
  apply(s, { t: 'tempo', bpm: 140 });
  expect(encode(s).startsWith('bb3-d-140-')).toBe(true);
  expect(decode(encode(s))).toEqual(s);
  const old = decode('bb1-120-p-v3-_-_-_-_-_-_-_')!;
  expect(old.slots[0]).toMatchObject({ sound: 'v3', mode: 'loop', x: 15, y: 30 });
});

test('a new stage is Dusk, and a bb3 code keeps the style', () => {
  const s = newStage();
  expect(s.style).toBe('dusk');
  expect(encode(s).startsWith('bb3-d-100-p-')).toBe(true);
  expect(decode(encode(s))).toEqual(s);
});

test('bb2 and bb1 codes load as Dusk, at their own tempo', () => {
  const b2 = encode(newStage()).replace('bb3-d-100-', 'bb2-120-');
  expect(decode(b2)).toMatchObject({ style: 'dusk', bpm: 120 });
  expect(decode('bb1-90-p-v3-_-_-_-_-_-_-_')).toMatchObject({ style: 'dusk', bpm: 90 });
});

test('a bb3 code with an unknown style, or without one, is refused', () => {
  const good = encode(newStage());
  expect(decode(good.replace('bb3-d-', 'bb3-z-'))).toBeNull();
  expect(decode(good.replace('bb3-d-', 'bb3-'))).toBeNull();
});

test('a style message sets the style and its tempo; an unknown one is refused', () => {
  const s = newStage();
  apply(s, { t: 'tempo', bpm: 130 });
  expect(apply(s, { t: 'style', style: 'dusk' })).toBe(true);
  expect(s).toMatchObject({ style: 'dusk', bpm: 100 });
  expect(apply(s, { t: 'style', style: 'disco' } as never)).toBe(false);
  expect(s.style).toBe('dusk');
});

test('a Lo-fi stage round-trips as a bb3-l code', () => {
  const s = newStage();
  apply(s, { t: 'style', style: 'lofi' });
  expect(encode(s).startsWith('bb3-l-80-p-')).toBe(true);
  expect(decode(encode(s))).toEqual(s);
});

test('a Funk stage round-trips as a bb3-f code at 104', () => {
  const s = newStage();
  expect(apply(s, { t: 'style', style: 'funk' })).toBe(true);
  expect(encode(s).startsWith('bb3-f-104-p-')).toBe(true);
  expect(decode(encode(s))).toEqual(s);
});

test('a Chip stage round-trips as a bb3-c code at 128', () => {
  const s = newStage();
  expect(apply(s, { t: 'style', style: 'chip' })).toBe(true);
  expect(encode(s).startsWith('bb3-c-128-p-')).toBe(true);
  expect(decode(encode(s))).toEqual(s);
});
