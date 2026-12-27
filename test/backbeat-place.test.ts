import { expect, test } from 'vitest';
import { placeSound } from '../src/games/backbeat/place.ts';

test('back left, front right, middle', () => {
  expect(placeSound(0, 0)).toEqual({ pan: -1, volume: 0.6, room: 0.5 });
  expect(placeSound(100, 100)).toEqual({ pan: 1, volume: 1, room: 0.1 });
  const m = placeSound(50, 50);
  expect(m.pan).toBeCloseTo(0);
  expect(m.volume).toBeCloseTo(0.8);
  expect(m.room).toBeCloseTo(0.3);
});
