import { beforeEach, expect, test, vi } from 'vitest';
import { Hub, shouldRestart } from '../src/shared/hub.ts';
import type { Room, Send } from '../src/shared/room.ts';

class Fake implements Room {
  log: string[] = [];
  steps = 0;
  broken = '';
  sends = new Map<string, Send>();
  eject?: (names: string[]) => void;
  private maybe(what: string) {
    if (this.broken === what) throw new Error('broken ' + what);
  }
  join(name: string, send: Send) {
    this.maybe('join');
    this.sends.set(name, send);
    send({ hello: name });
  }
  leave(name: string, lost: boolean) {
    this.maybe('leave');
    this.log.push(`${name} left${lost ? ' (lost)' : ''}`);
    this.sends.delete(name);
  }
  input(name: string, m: unknown) {
    this.maybe('input');
    this.log.push(`${name}: ${JSON.stringify(m)}`);
    return m !== 'bad';
  }
  step() {
    this.maybe('step');
    this.steps++;
    for (const s of this.sends.values()) s({ n: this.steps });
  }
}

let burrow: Fake;
let fuse: Fake;
let backbeat: Fake;
let hub: Hub;
let got: Record<string, any[]>;
const enter = (n: string) => hub.enter(n, (m) => (got[n] ??= []).push(structuredClone(m)));
const open = (n: string, game: any) => hub.message(n, { t: 'open', game });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  got = {};
  burrow = new Fake();
  fuse = new Fake();
  backbeat = new Fake();
  hub = new Hub({ burrow, fuse, backbeat });
});

test('enter, open a game, play, and go back to the game page', () => {
  enter('Steve');
  expect(got.Steve).toEqual([{ t: 'lobby', people: { burrow: [], fuse: [], backbeat: [] }, closed: [] }]);
  open('Steve', 'burrow');
  expect(got.Steve.slice(1)).toEqual([{ t: 'opened', game: 'burrow' }, { t: 'play', game: 'burrow', m: { hello: 'Steve' } }]);
  expect(hub.message('Steve', { t: 'play', game: 'burrow', m: 1 })).toBe(true);
  expect(hub.people()).toEqual({ burrow: ['Steve'], fuse: [], backbeat: [] });
  hub.message('Steve', { t: 'menu' });
  expect(burrow.log).toEqual(['Steve: 1', 'Steve left']);
  expect(got.Steve.at(-1)).toMatchObject({ t: 'lobby', people: { burrow: [] } });
  expect(hub.online()).toEqual(['Steve']);
});

test('opening another game leaves the first one; opening the same one again changes nothing', () => {
  enter('Steve');
  open('Steve', 'burrow');
  open('Steve', 'burrow');
  expect(burrow.log).toEqual([]);
  open('Steve', 'fuse');
  expect(burrow.log).toEqual(['Steve left']);
  expect(hub.people()).toEqual({ burrow: [], fuse: ['Steve'], backbeat: [] });
});

test('a late message for the game just left is ignored; a message the game does not know is bad', () => {
  enter('Steve');
  expect(hub.message('Steve', { t: 'play', game: 'burrow', m: 1 })).toBe(true);
  open('Steve', 'fuse');
  expect(hub.message('Steve', { t: 'play', game: 'burrow', m: 1 })).toBe(true);
  expect([burrow.log, fuse.log]).toEqual([[], []]);
  expect(hub.message('Steve', { t: 'play', game: 'fuse', m: 'bad' })).toBe(false);
});

test('nothing reaches a player from a game that they left', () => {
  enter('Steve');
  open('Steve', 'burrow');
  const old = burrow.sends.get('Steve')!;
  open('Steve', 'fuse');
  const n = got.Steve.length;
  old({ late: true });
  expect(got.Steve).toHaveLength(n);
});

test('the game page gets news at each change and once per second; players do not', () => {
  enter('Steve');
  enter('Alex');
  open('Alex', 'fuse');
  expect(got.Steve.at(-1)).toMatchObject({ t: 'lobby', people: { fuse: ['Alex'] } });
  const n = got.Steve.length;
  for (let i = 0; i < 40; i++) hub.step();
  expect(got.Steve).toHaveLength(n + 2);
  expect(got.Alex.slice(1).some((m) => m.t === 'lobby')).toBe(false);
  hub.exit('Alex', true);
  expect(fuse.log).toEqual(['Alex left (lost)']);
  expect(got.Steve.at(-1)).toMatchObject({ people: { fuse: [] } });
});

test.each(['step', 'join', 'input', 'leave'])('a fault in %s closes that game only', (where) => {
  enter('Steve');
  enter('Alex');
  open('Steve', 'burrow');
  if (where !== 'join') open('Alex', 'fuse');
  fuse.broken = where;
  if (where === 'join') open('Alex', 'fuse');
  if (where === 'input') expect(hub.message('Alex', { t: 'play', game: 'fuse', m: 1 })).toBe(true);
  if (where === 'leave') hub.message('Alex', { t: 'menu' });
  hub.step();
  expect(burrow.steps).toBe(1);
  expect(got.Alex.at(-1)).toMatchObject({ t: 'lobby', closed: ['fuse'] });
  expect(got.Alex.some((m) => m.why === 'fault')).toBe(where !== 'leave');
  expect(hub.people()).toEqual({ burrow: ['Steve'], fuse: [], backbeat: [] });
  open('Alex', 'fuse');
  expect(got.Alex.at(-1)).toMatchObject({ t: 'lobby', closed: ['fuse'] });
  expect(shouldRestart(hub)).toBe(false);
  hub.exit('Steve', true);
  expect(shouldRestart(hub)).toBe(true);
});

test('a game can send some of its people to the game page and go on', () => {
  for (const n of ['Steve', 'Alex']) {
    enter(n);
    open(n, 'fuse');
  }
  fuse.eject!(['Alex']);
  expect(got.Alex.at(-1)).toMatchObject({ t: 'lobby', why: 'fault', closed: [] });
  expect(hub.people().fuse).toEqual(['Steve']);
  expect(shouldRestart(hub)).toBe(false);
});

test('a healthy server never wants a restart', () => expect(shouldRestart(hub)).toBe(false));
