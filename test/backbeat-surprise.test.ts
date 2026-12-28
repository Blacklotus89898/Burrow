import { expect, test } from 'vitest';
import { soundById, ROLES } from '../src/games/backbeat/sounds.ts';
import { apply, decode, encode, newStage } from '../src/games/backbeat/stage.ts';
import { surprise } from '../src/games/backbeat/surprise.ts';

/** A seeded random, so each case is the same every run. */
function seeded(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
}

test('a surprise mix: 1 or 2 different looping sounds of every role, the rest empty', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const s = surprise(newStage(), seeded(seed));
    const sounds = s.slots.map((x) => x.sound).filter((x): x is string => !!x);
    expect(new Set(sounds).size).toBe(sounds.length);
    for (const role of ROLES) {
      const n = sounds.filter((id) => soundById(id)!.role === role).length;
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(2);
    }
    for (const x of s.slots.filter((x) => x.sound)) expect(x).toMatchObject({ on: true, mute: false, solo: false, mode: 'loop' });
  }
});

test('a surprise keeps the tempo, play/stop and where each character stands, and makes a valid code', () => {
  const base = newStage();
  apply(base, { t: 'tempo', bpm: 120 });
  apply(base, { t: 'playing', on: false });
  apply(base, { t: 'move', slot: 3, x: 7, y: 9 });
  const s = surprise(base, seeded(3));
  expect(s.bpm).toBe(120);
  expect(s.playing).toBe(false);
  expect(s.slots.map((x) => [x.x, x.y])).toEqual(base.slots.map((x) => [x.x, x.y]));
  expect(decode(encode(s))).toEqual(s);
});

test('two surprises differ', () => {
  expect(encode(surprise(newStage(), seeded(1)))).not.toBe(encode(surprise(newStage(), seeded(2))));
});

test('Surprise keeps the style and its tempo', () => {
  const base = { ...newStage(), style: 'lofi' as const, bpm: 85 };
  expect(surprise(base)).toMatchObject({ style: 'lofi', bpm: 85 });
});
