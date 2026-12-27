import { expect, test } from 'vitest';
import { barAt, barLength, barStart, nextBar } from '../src/games/backbeat/beat.ts';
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
