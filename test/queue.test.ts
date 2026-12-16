import { expect, test } from 'vitest';
import { InputQueue } from '../src/shared/queue.ts';

const idle = { seq: 0, idle: true };
const seqs = (q: InputQueue<any>) => q.next(idle).map((i: any) => (i.idle ? 'idle' : i.seq));

test('one input per step; the server waits 10 steps for a late one, then the player idles', () => {
  const q = new InputQueue<any>();
  q.push({ seq: 1 });
  q.push({ seq: 2 });
  expect([seqs(q), seqs(q)]).toEqual([[1], [2]]);
  expect(q.ack).toBe(2);
  for (let n = 0; n < 10; n++) expect(seqs(q)).toEqual([]);
  expect(seqs(q)).toEqual(['idle']);
  expect(q.ack).toBe(2);
});

test('after a wait, late inputs catch up two at a time, but only as many as were missed', () => {
  const q = new InputQueue<any>();
  for (let n = 0; n < 2; n++) seqs(q);
  for (let seq = 1; seq <= 6; seq++) q.push({ seq });
  expect([seqs(q), seqs(q), seqs(q)]).toEqual([[1, 2], [3, 4], [5]]);
});

test('keeps at most the 10 newest inputs', () => {
  const q = new InputQueue<any>();
  for (let seq = 1; seq <= 30; seq++) q.push({ seq });
  expect(seqs(q)).toEqual([21]);
});
