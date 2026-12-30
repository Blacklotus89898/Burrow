import { expect, test } from 'vitest';
import { sameBonus } from '../src/games/backbeat/audio.ts';

test('a bonus that the clock sync moves a little is the same bonus', () => {
  expect(sameBonus({ id: 'dusk-1', at: 10 }, { id: 'dusk-1', at: 10.03 })).toBe(true);
  expect(sameBonus({ id: 'dusk-1', at: 10 }, { id: 'dusk-1', at: 12.4 })).toBe(false);
  expect(sameBonus({ id: 'dusk-1', at: 10 }, { id: 'dusk-2', at: 10 })).toBe(false);
  expect(sameBonus(null, { id: 'dusk-1', at: 10 })).toBe(false);
});
