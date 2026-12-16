import { expect, test } from 'vitest';
import { stepsDue } from '../src/shared/loop.ts';

test('slow timers still give 20 steps per second', () => {
  const due = stepsDue(0);
  let n = 0;
  for (let t = 57; t <= 10_000; t += 57) n += due(t);
  expect(n).toBeGreaterThanOrEqual(198);
  expect(n).toBeLessThanOrEqual(200);
});

test('after a long pause it continues and does not replay everything', () => {
  const due = stepsDue(0);
  expect(due(60_000)).toBe(5);
  expect(due(60_050)).toBe(1);
});
