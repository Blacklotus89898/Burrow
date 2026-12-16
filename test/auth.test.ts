import { createHash } from 'node:crypto';
import { beforeEach, expect, test } from 'vitest';
import { Auth } from '../src/server/auth.ts';
import type { SavedPlayer } from '../src/shared/game.ts';
import { PROTOCOL } from '../src/shared/protocol.ts';

let now: number;
let auth: Auth;
let known: Map<string, SavedPlayer>;
const ask = (over: object = {}, address = '1.1.1.1') =>
  auth.check({ t: 'join', v: PROTOCOL, name: 'Steve', password: 'open sesame', ...over }, address, known);
const remember = (r: ReturnType<typeof ask>) => {
  if (!r.ok) throw new Error(r.why);
  known.set(r.name.toLowerCase(), { name: r.name, keyHash: r.keyHash, x: 0, y: 0, slots: [] });
  return r.key;
};

beforeEach(() => {
  now = 0;
  auth = new Auth('open sesame', () => now);
  known = new Map();
});

test('right password and new name: a key, of which only the hash is kept', () => {
  const r = ask();
  expect(r).toMatchObject({ ok: true, name: 'Steve' });
  if (!r.ok) return;
  expect(r.key).toMatch(/^[\w-]{43}$/);
  expect(r.keyHash).toBe(createHash('sha256').update(r.key).digest('hex'));
});

test('known name without the key, or with a wrong key: taken; with the key: welcome', () => {
  const key = remember(ask());
  expect(ask()).toEqual({ ok: false, why: 'taken' });
  expect(ask({ key: 'x'.repeat(43) })).toEqual({ ok: false, why: 'taken' });
  expect(ask({ key })).toMatchObject({ ok: true, key });
});

test('name is the same in upper and lower case, and keeps its first spelling', () => {
  const key = remember(ask());
  expect(ask({ name: 'STEVE' })).toEqual({ ok: false, why: 'taken' });
  expect(ask({ name: 'sTEVE', key })).toMatchObject({ ok: true, name: 'Steve' });
});

test('unknown name with a key from before a crash: registered again with that key', () => {
  const first = ask();
  if (!first.ok) throw new Error();
  expect(ask({ key: first.key })).toMatchObject({ ok: true, key: first.key, keyHash: first.keyHash });
  const odd = ask({ key: 'short' });
  expect(odd.ok && odd.key).toMatch(/^[\w-]{43}$/);
});

test('a released name belongs to the next browser', () => {
  remember(ask());
  known.get('steve')!.keyHash = '';
  expect(ask()).toMatchObject({ ok: true, name: 'Steve' });
});

test('after 5 wrong passwords: wait, even with the right one; works after 60 s; other address not affected', () => {
  for (let i = 0; i < 5; i++) expect(ask({ password: 'no' })).toEqual({ ok: false, why: 'password' });
  expect(ask()).toEqual({ ok: false, why: 'wait' });
  expect(ask({}, '2.2.2.2').ok).toBe(true);
  now = 59_000;
  expect(ask()).toEqual({ ok: false, why: 'wait' });
  now = 61_000;
  expect(ask().ok).toBe(true);
});

test.each(['ab', 'a'.repeat(17), 'a b', 'é__', '<b>x', '', '__proto__!'])('name %j is refused', (name) =>
  expect(ask({ name })).toEqual({ ok: false, why: 'name' }));

test('old page: version', () => expect(ask({ v: PROTOCOL - 1, password: 'no' })).toEqual({ ok: false, why: 'version' }));

test('an empty server password is not allowed', () => expect(() => new Auth('')).toThrow());
