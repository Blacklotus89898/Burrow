import { expect, test } from 'vitest';
import { fromB64, parseInput, toB64 } from '../src/games/burrow/messages.ts';
import { parseClient, PROTOCOL } from '../src/shared/protocol.ts';
import { NEUTRAL } from '../src/games/burrow/rules.ts';

const input = (over: object) => ({ i: { ...NEUTRAL, seq: 1, ...over } });

test.each([
  '', '{', 'null', '[]', '5', '{"t":"x"}', '{"t":"open"}', '{"t":"open","game":"chess"}',
  '{"t":"open","game":"constructor"}', '{"t":"play","m":1}', '{"t":"play","game":["burrow"]}',
  JSON.stringify({ t: 'join', v: 1, name: 'x'.repeat(5000), password: 'p' }),
  JSON.stringify({ t: 'join', v: 1, name: 5, password: 'p' }),
  JSON.stringify({ t: 'join', v: 1, name: 'abc' }),
  JSON.stringify({ t: 'join', v: 1, name: 'abc', password: 'p', key: {} }),
])('refuses %s', (raw) => expect(parseClient(raw)).toBeNull());

test.each([
  { dig: [1.5, 2] }, { dig: [-1, 2] }, { dig: [1e9, 2] }, { dig: [1] }, { dig: [1, 2, 3] }, { dig: ['1', 2] },
  { place: [0, -5] }, { slot: -1 }, { slot: 8 }, { slot: 0.5 }, { left: 1 }, { seq: -1 }, { seq: 1.5 },
])('refuses input with %o', (bad) => expect(parseInput(input(bad))).toBeNull());

test.each([undefined, null, 5, {}, { i: null }, { i: { seq: 1 } }])('refuses %j as an input', (m) => expect(parseInput(m)).toBeNull());

test('accepts a good input and a good join, and drops unknown fields', () => {
  expect(parseInput(input({ right: true, dig: [3, 4], evil: 1 }))).toEqual({ ...NEUTRAL, seq: 1, right: true, dig: [3, 4] });
  expect(parseClient('{"t":"open","game":"fuse","x":1}')).toEqual({ t: 'open', game: 'fuse' });
  expect(parseClient('{"t":"play","game":"burrow","m":{"i":1}}')).toEqual({ t: 'play', game: 'burrow', m: { i: 1 } });
  expect(parseClient(JSON.stringify({ t: 'join', v: PROTOCOL, name: 'Steve', password: 'p', key: 'k' }))).toEqual({
    t: 'join', v: PROTOCOL, name: 'Steve', password: 'p', key: 'k',
  });
});

test('base64 keeps every byte', () => {
  const all = Uint8Array.from({ length: 2048 }, (_, i) => i % 256);
  expect(fromB64(toB64(all))).toEqual(all);
});
