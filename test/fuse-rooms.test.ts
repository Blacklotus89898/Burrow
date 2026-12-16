import { beforeEach, expect, test, vi } from 'vitest';
import type { FuseMsg } from '../src/games/fuse/messages.ts';
import { FuseRooms } from '../src/games/fuse/rooms.ts';

let rooms: FuseRooms;
let last: Record<string, FuseMsg>;
let faults: unknown[];

const join = (...names: string[]) => names.forEach((n) => rooms.join(n, (m) => (last[n] = structuredClone(m) as FuseMsg)));
const ready = (...names: string[]) => names.forEach((n) => expect(rooms.input(n, { t: 'ready', on: true })).toBe(true));
const bots = (n: string, on: boolean) => expect(rooms.input(n, { t: 'bots', on })).toBe(true);
const steps = (n = 1) => {
  for (let i = 0; i < n; i++) rooms.step();
};
const round = (room = 0) => rooms.rooms[room].round!;
/** Everybody but one is out. Bots in the way of a test are out too. */
const win = (seat: number) => {
  round().fighters.forEach((f, i) => (f.out = i !== seat));
  steps();
};
const quiet = () => round().fighters.forEach((f, i) => i > 1 && (f.out = true));

beforeEach(() => {
  last = {};
  faults = [];
  rooms = new FuseRooms(1, (e) => faults.push(e));
});

test('one person who is ready plays a round with 3 bots', () => {
  join('Ann');
  steps();
  expect(last.Ann).toMatchObject({ t: 'state', phase: 'wait', bots: true, you: 0, people: [{ name: 'Ann', ready: false, away: false }] });
  expect(last.Ann.seats.map((s) => [s.name, s.bot])).toEqual([['Ann', false], ['Bot Fern', true], ['Bot Moss', true], ['Bot Reed', true]]);
  ready('Ann');
  steps();
  expect(last.Ann.phase).toBe('round');
  expect(last.Ann.round!.fighters).toHaveLength(4);
  expect(last.Ann.round!.cells).toHaveLength(15 * 13);
});

test('without bots one person cannot start, two can', () => {
  join('Ann');
  bots('Ann', false);
  ready('Ann');
  steps(5);
  expect(last.Ann).toMatchObject({ phase: 'wait', bots: false, seats: [{ name: 'Ann' }] });
  join('Bob');
  ready('Bob');
  steps();
  expect(last.Bob).toMatchObject({ phase: 'round', you: 1 });
  expect(last.Bob.round!.fighters).toHaveLength(2);
});

test('everybody must be ready, but nobody waits for people who are away', () => {
  join('Ann', 'Bob');
  ready('Ann');
  steps(5);
  expect(last.Ann.phase).toBe('wait');
  rooms.leave('Bob', true);
  steps();
  expect(last.Ann.phase).toBe('round');
  expect(last.Ann.people[1]).toMatchObject({ name: 'Bob', away: true });
});

test('ready can be taken back', () => {
  join('Ann', 'Bob');
  ready('Ann');
  rooms.input('Ann', { t: 'ready', on: false });
  ready('Bob');
  steps(3);
  expect(last.Ann.phase).toBe('wait');
});

test('who comes during a round watches, and takes the place of a bot in the next one', () => {
  join('Ann');
  ready('Ann');
  steps();
  join('Bob');
  steps();
  expect(last.Bob).toMatchObject({ phase: 'round', you: -1 });
  expect(rooms.input('Bob', { t: 'act', a: { seq: 1, dir: 2, bomb: true } })).toBe(true);
  win(0);
  expect(last.Bob).toMatchObject({ phase: 'end', winner: 'Ann' });
  expect(last.Bob.round).toBeDefined();
  steps(59);
  expect(last.Bob.phase).toBe('end');
  steps(1);
  expect(last.Bob).toMatchObject({ phase: 'wait', you: 1 });
  expect(last.Bob.seats.map((s) => s.bot)).toEqual([false, false, true, true]);
  expect(last.Bob.seats[0].wins).toBe(1);
  expect(last.Ann.people.every((p) => !p.ready)).toBe(true);
});

test('the inputs of a person move their fighter and are confirmed', () => {
  join('Ann');
  ready('Ann');
  steps();
  const x = round().fighters[0].x;
  rooms.input('Ann', { t: 'act', a: { seq: 7, dir: 2, bomb: true } });
  steps();
  expect(last.Ann.ack).toBe(7);
  expect(round().fighters[0].x).toBeGreaterThan(x);
  expect(round().bombs.some((b) => b.owner === 0)).toBe(true);
});

test('a fifth person gets a new room', () => {
  join('A1', 'A2', 'A3', 'A4', 'A5');
  steps();
  expect(rooms.rooms).toHaveLength(2);
  expect(last.A5.people.map((p) => p.name)).toEqual(['A5']);
  expect(last.A1.seats.map((s) => s.name)).toEqual(['A1', 'A2', 'A3', 'A4']);
});

test('away for 99 steps and back: same place, stood still', () => {
  join('Ann', 'Bob');
  ready('Ann', 'Bob');
  steps();
  quiet();
  rooms.input('Bob', { t: 'act', a: { seq: 1, dir: 4, bomb: false } });
  steps();
  const at = { x: round().fighters[1].x, y: round().fighters[1].y };
  rooms.leave('Bob', true);
  steps(99);
  join('Bob');
  steps();
  expect(round().fighters[1]).toMatchObject({ ...at, dir: 0, out: false });
  expect(last.Bob).toMatchObject({ phase: 'round', you: 1, ack: 0 });
  steps(150);
  expect(round().fighters[1].out).toBe(false);
});

test('away for 100 steps: out', () => {
  join('Ann', 'Bob');
  ready('Ann', 'Bob');
  steps();
  quiet();
  rooms.leave('Bob', true);
  steps(99);
  expect(last.Ann.phase).toBe('round');
  steps();
  expect(last.Ann).toMatchObject({ phase: 'end', winner: 'Ann', people: [{ name: 'Ann' }] });
});

test('who goes to the game page is out at once', () => {
  join('Ann', 'Bob');
  ready('Ann', 'Bob');
  steps();
  rooms.leave('Bob', false);
  expect(round().fighters[1].out).toBe(true);
  steps();
  expect(last.Ann.people.map((p) => p.name)).toEqual(['Ann']);
});

test('a room closes when the last person goes, or after 100 steps when all are away', () => {
  join('Ann');
  rooms.leave('Ann', false);
  expect(rooms.rooms).toHaveLength(0);
  join('Ann', 'Bob');
  rooms.leave('Ann', true);
  rooms.leave('Bob', true);
  steps(99);
  expect(rooms.rooms).toHaveLength(1);
  steps();
  expect(rooms.rooms).toHaveLength(0);
});

test('3 wins end the match, and then all start from 0', () => {
  join('Ann', 'Bob');
  for (const seat of [0, 1, 0, 0]) {
    ready('Ann', 'Bob');
    steps();
    win(seat);
    if (last.Ann.match === undefined) steps(60);
  }
  expect(last.Ann).toMatchObject({ phase: 'end', winner: 'Ann', match: 'Ann' });
  expect(last.Ann.seats.map((s) => s.wins)).toEqual([3, 1, 0, 0]);
  steps(60);
  expect(last.Ann.seats.map((s) => s.wins)).toEqual([0, 0, 0, 0]);
  expect(last.Ann.match).toBeUndefined();
});

test('a draw gives nobody a win', () => {
  join('Ann');
  ready('Ann');
  steps();
  win(-1);
  expect(last.Ann).toMatchObject({ phase: 'end', winner: null });
  expect(last.Ann.seats.every((s) => s.wins === 0)).toBe(true);
});

test('when only bots are left, the round runs 4 times as fast', () => {
  join('Ann');
  ready('Ann');
  steps();
  let t = round().tick;
  steps();
  expect(round().tick - t).toBe(1);
  round().fighters[0].out = true;
  t = round().tick;
  steps();
  expect(round().tick - t).toBe(4);
});

test('a room with a fault closes and sends its people away; another room goes on', () => {
  join('A1', 'A2', 'A3', 'A4', 'A5');
  rooms.leave('A2', true);
  const eject = vi.fn();
  (rooms as any).eject = eject;
  rooms.rooms[0].step = () => {
    throw new Error('broken');
  };
  last = {};
  steps(2);
  expect(eject.mock.calls).toEqual([[['A1', 'A3', 'A4']]]); // A2 is away, and may be in another game
  expect(faults).toHaveLength(1);
  expect(rooms.rooms).toHaveLength(1);
  expect(Object.keys(last)).toEqual(['A5']);
  join('A1');
  steps();
  expect(last.A1.people.map((p) => p.name)).toEqual(['A5', 'A1']);
});

test.each([
  null, 'x', {}, { t: 'x'.repeat(5000) },
  { t: 'ready' }, { t: 'ready', on: 1 }, { t: 'bots', on: 'no' },
  { t: 'act' }, { t: 'act', a: null },
  { t: 'act', a: { seq: 1, dir: 5, bomb: false } }, { t: 'act', a: { seq: 1, dir: 1.5, bomb: false } },
  { t: 'act', a: { seq: 1, dir: '1', bomb: false } }, { t: 'act', a: { seq: 1, dir: 0, bomb: 1 } },
  { t: 'act', a: { seq: -1, dir: 0, bomb: false } }, { t: 'act', a: { seq: NaN, dir: 0, bomb: false } },
])('refuses a bad message: %j', (m) => {
  join('Ann');
  expect(rooms.input('Ann', m)).toBe(false);
});
