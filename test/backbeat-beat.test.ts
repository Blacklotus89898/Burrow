import { expect, test } from 'vitest';
import { clockAt, clockKey, barAt, barLength, barStart, beatLength, beatStart, chordAtBeat, nextBar, nextBeat } from '../src/games/backbeat/beat.ts';
import { ROLES, SOUNDS, soundById } from '../src/games/backbeat/sounds.ts';

test('bar length at 100 bpm is 2.4 s', () => expect(barLength(100)).toBeCloseTo(2.4));

test('barAt and barStart agree', () => {
  const c = { start: 10, bpm: 100 };
  expect(barAt(c, 10)).toBe(0);
  expect(barAt(c, 12.39)).toBe(0);
  expect(barAt(c, 12.4)).toBe(1);
  expect(barAt(c, 9)).toBe(-1);
  expect(barStart(c, 3)).toBeCloseTo(17.2);
});

test('nextBar counts a bar that starts exactly now', () => {
  const c = { start: 0, bpm: 120 }; // 2 s bars
  expect(nextBar(c, 4)).toBe(2);
  expect(nextBar(c, 4.001)).toBe(3);
});

test('20 sounds, 5 per role, unique ids', () => {
  expect(SOUNDS).toHaveLength(20);
  for (const r of ROLES) expect(SOUNDS.filter((s) => s.role === r)).toHaveLength(5);
  expect(new Set(SOUNDS.map((s) => s.id)).size).toBe(20);
  expect(soundById('v3')?.role).toBe('voices');
  expect(soundById('nope')).toBeUndefined();
});

test('beats and chords', () => {
  const c = { start: 0, bpm: 120 }; // 0.5 s beats
  expect(beatLength(120)).toBeCloseTo(0.5);
  expect(nextBeat(c, 1)).toBe(2);
  expect(nextBeat(c, 1.01)).toBe(3);
  expect(Object.is(nextBeat(c, -0.0000001), 0)).toBe(true);
  expect(beatStart(c, 3)).toBeCloseTo(1.5);
  expect([0, 1, 2, 3, 6, 7, 8, -1].map(chordAtBeat)).toEqual([0, 0, 1, 1, 3, 3, 0, 3]);
});

test('until a new tempo starts, the clock heard is still the old one', () => {
  const old = { start: 0, bpm: 100 };
  const fresh = { start: 12, bpm: 140 };
  expect(clockAt(old, fresh, 11.9)).toBe(old);
  expect(clockAt(old, fresh, 12)).toBe(fresh);
  expect(clockAt(null, fresh, 3)).toBe(fresh);
});

test('clockKey names the chorus apart from the verse', () => {
  expect(clockKey({ start: 0, bpm: 104, style: 'funk' })).toBe('funk@104');
  expect(clockKey({ start: 0, bpm: 104, style: 'funk', part: 'chorus' })).toBe('funk@104#chorus');
  expect(clockKey({ start: 0, bpm: 104, style: 'funk', part: 'verse' })).toBe('funk@104');
});
