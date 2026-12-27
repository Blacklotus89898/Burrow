import { expect, test } from 'vitest';
import { audioTime, offset, type Sample } from '../src/games/backbeat/sync.ts';

// The server's clock runs 500 s ahead of the page's.
const AHEAD = 500;
const sample = (sent: number, up: number, down: number): Sample => ({ sent, server: sent + up + AHEAD, got: sent + up + down });

test('the ping with the shortest round trip sets the offset', () => {
  const s = [sample(1, 0.15, 0.4), sample(2, 0.15, 0.15), sample(3, 0.6, 0.15), sample(4, 0.3, 0.3)];
  expect(offset(s)).toBeCloseTo(AHEAD, 9); // the symmetric one, 150 ms each way
});

test('jitter on the others moves it by less than 10 ms', () => {
  const s = [sample(1, 0.155, 0.16), sample(2, 0.2, 0.4), sample(3, 0.3, 0.17)];
  expect(Math.abs(offset(s) - AHEAD)).toBeLessThan(0.01);
});

test('no samples: no offset', () => {
  expect(offset([])).toBe(0);
});

test('server time to audio time', () => {
  const off = AHEAD; // server = page + 500
  // page clock 20 s, audio clock 3 s: server time 521 is page 21, audio 4
  expect(audioTime(521, off, 20, 3)).toBeCloseTo(4, 9);
});
