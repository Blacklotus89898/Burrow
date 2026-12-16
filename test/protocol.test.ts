import { expect, test } from 'vitest';
import { fromB64, parseClient, PROTOCOL, toB64 } from '../src/shared/protocol.ts';
import { NEUTRAL } from '../src/games/burrow/rules.ts';

const input = (over: object) => JSON.stringify({ t: 'input', i: { ...NEUTRAL, seq: 1, ...over } });

test.each([
  '', '{', 'null', '[]', '5', '{"t":"x"}', '{"t":"input"}', '{"t":"input","i":null}',
  '{"t":"input","i":{"seq":1e999}}',
  JSON.stringify({ t: 'join', v: 1, name: 'x'.repeat(5000), password: 'p' }),
  JSON.stringify({ t: 'join', v: 1, name: 5, password: 'p' }),
  JSON.stringify({ t: 'join', v: 1, name: 'abc' }),
  JSON.stringify({ t: 'join', v: 1, name: 'abc', password: 'p', key: {} }),
])('refuses %s', (raw) => expect(parseClient(raw)).toBeNull());

test.each([
  { dig: [1.5, 2] }, { dig: [-1, 2] }, { dig: [1e9, 2] }, { dig: [1] }, { dig: [1, 2, 3] }, { dig: ['1', 2] },
  { place: [0, -5] }, { slot: -1 }, { slot: 8 }, { slot: 0.5 }, { left: 1 }, { seq: -1 }, { seq: 1.5 },
])('refuses input with %o', (bad) => expect(parseClient(input(bad))).toBeNull());

test('accepts a good input and a good join, and drops unknown fields', () => {
  expect(parseClient(input({ right: true, dig: [3, 4], evil: 1 }))).toEqual({
    t: 'input', i: { ...NEUTRAL, seq: 1, right: true, dig: [3, 4] },
  });
  expect(parseClient(JSON.stringify({ t: 'join', v: PROTOCOL, name: 'Steve', password: 'p', key: 'k' }))).toEqual({
    t: 'join', v: PROTOCOL, name: 'Steve', password: 'p', key: 'k',
  });
});

test('base64 keeps every byte', () => {
  const all = Uint8Array.from({ length: 2048 }, (_, i) => i % 256);
  expect(fromB64(toB64(all))).toEqual(all);
});
