import { expect, test } from 'vitest';
import { MARGIN, TEMPO_MARGIN } from '../src/games/backbeat/online.ts';
import { BackbeatRoom } from '../src/games/backbeat/room.ts';
import { encode, newStage } from '../src/games/backbeat/stage.ts';

function setup() {
  const time = { now: 100 };
  const room = new BackbeatRoom(() => time.now);
  const got: Record<string, any[]> = { A: [], B: [] };
  const join = (n: 'A' | 'B') => room.join(n, (m) => got[n].push(structuredClone(m)));
  join('A');
  join('B');
  const last = (n: 'A' | 'B', t = 'stage') => got[n].filter((m) => m.t === t).at(-1);
  return { time, room, got, join, last };
}

test('everyone plays on one stage, with the clock and who holds what', () => {
  const { room, last } = setup();
  expect(room.input('A', { t: 'put', slot: 0, sound: 'b1' })).toBe(true);
  for (const n of ['A', 'B'] as const) {
    expect(last(n).stage.slots[0].sound).toBe('b1');
    expect(last(n).claims[0]).toBe('A');
    expect(last(n).clock).toEqual({ start: 100, bpm: 100 });
  }
});

test("another player's character: nothing changes, and only the sender hears back", () => {
  const { room, got, last } = setup();
  room.input('A', { t: 'put', slot: 0, sound: 'b1' });
  const before = got.A.length;
  expect(room.input('B', { t: 'put', slot: 0, sound: 'b2' })).toBe(true); // a lost race must not close B's connection
  expect(got.A.length).toBe(before);
  expect(last('B').stage.slots[0].sound).toBe('b1');
});

test('a broken message is refused and answered with nothing', () => {
  const { room, got } = setup();
  const before = got.A.length;
  expect(room.input('A', { t: 'put', slot: 99, sound: 'b1' })).toBe(false);
  expect(room.input('A', { t: 'press', slot: 0, down: 'yes' })).toBe(false);
  expect(room.input('A', { t: 'ping', c: 'x' })).toBe(false);
  expect(got.A.length).toBe(before);
});

test('input from somebody who is not in the room is refused', () => {
  expect(new BackbeatRoom(() => 0).input('Ghost', { t: 'toggle', slot: 0 })).toBe(false);
});

test('a ping is answered with the server time, to the sender only', () => {
  const { room, got, last } = setup();
  const b = got.B.length;
  expect(room.input('A', { t: 'ping', c: 7.5 })).toBe(true);
  expect(last('A', 'pong')).toEqual({ t: 'pong', c: 7.5, s: 100 });
  expect(got.B.length).toBe(b);
});

test('a press goes to everyone with a beat at least MARGIN ahead, and claims the character', () => {
  const { time, room, last } = setup();
  time.now = 101.234;
  expect(room.input('A', { t: 'press', slot: 3, down: true })).toBe(true);
  const p = last('B', 'press');
  expect(p).toMatchObject({ t: 'press', slot: 3, down: true });
  expect(p.at).toBeGreaterThanOrEqual(time.now + MARGIN - 1e-9);
  expect(p.at).toBeLessThan(time.now + MARGIN + 0.6);
  expect(last('A', 'press')).toEqual(p);
  expect(last('B').claims[3]).toBe('A');
});

test('more than 20 presses a second are dropped, without closing the connection', () => {
  const { time, room, got } = setup();
  for (let i = 0; i < 60; i++) expect(room.input('A', { t: 'press', slot: 1, down: i % 2 === 0 })).toBe(true);
  expect(got.B.filter((m) => m.t === 'press')).toHaveLength(40); // 20 downs and their releases
  time.now += 1.01;
  room.input('A', { t: 'press', slot: 1, down: true });
  expect(got.B.filter((m) => m.t === 'press')).toHaveLength(41);
});

test('a new tempo starts for everyone on a bar line TEMPO_MARGIN ahead', () => {
  const { time, room, last } = setup();
  time.now = 103.3;
  room.input('B', { t: 'tempo', bpm: 120 });
  const s = last('A');
  expect(s.stage.bpm).toBe(120);
  expect(s.clock.bpm).toBe(120);
  expect(s.clock.start).toBeGreaterThanOrEqual(103.3 + TEMPO_MARGIN);
  expect(s).toMatchObject({ by: 'B', did: 'tempo' });
});

test('loading a code keeps the others, and a new tempo in it retimes the clock', () => {
  const { room, last } = setup();
  room.input('B', { t: 'put', slot: 0, sound: 'b1' });
  const s = newStage();
  s.bpm = 90;
  s.slots[0].sound = 'v1';
  s.slots[1].sound = 'v2';
  room.input('A', { t: 'load', code: encode(s) });
  const got = last('B');
  expect(got.stage.slots[0].sound).toBe('b1');
  expect(got.stage.slots[1].sound).toBe('v2');
  expect(got.clock.bpm).toBe(90);
  expect(got).toMatchObject({ by: 'A', did: 'load' });
});

test('a lost player keeps their characters for 30 s, a returning one gets them back', () => {
  const { time, room, join, last } = setup();
  room.input('A', { t: 'toggle', slot: 2 });
  room.leave('A', true);
  time.now += 29;
  room.step();
  expect(last('B').claims[2]).toBe('A');
  join('A');
  time.now += 10;
  room.step();
  expect(last('B').claims[2]).toBe('A');
  room.leave('A', true);
  time.now += 31;
  room.step();
  expect(last('B').claims[2]).toBeNull();
});

test('leaving on purpose frees the characters at once; let go frees one', () => {
  const { room, last } = setup();
  room.input('A', { t: 'toggle', slot: 2 });
  room.input('A', { t: 'toggle', slot: 4 });
  room.input('A', { t: 'letgo', slot: 2 });
  expect(last('B').claims[2]).toBeNull();
  expect(last('B').claims[4]).toBe('A');
  room.leave('A', false);
  expect(last('B').claims[4]).toBeNull();
});

test('the stage stays when everyone has gone', () => {
  const { room, join, last } = setup();
  room.input('A', { t: 'put', slot: 0, sound: 'b1' });
  room.leave('A', false);
  room.leave('B', false);
  join('B');
  expect(last('B').stage.slots[0].sound).toBe('b1');
});

test('two tempo changes within a second: the second starts on a bar of the tempo still playing', () => {
  const { time, room, last } = setup();
  time.now = 101.45; // the 140 waits until 104.8, more than one of its bars away
  room.input('A', { t: 'tempo', bpm: 140 });
  time.now = 101.5;
  room.input('B', { t: 'tempo', bpm: 80 });
  const s = last('A');
  expect(s.oldClock).toEqual({ start: 100, bpm: 100 });
  expect(s.clock.bpm).toBe(80);
  const bars = (s.clock.start - 100) / 2.4; // bars of 2.4 s at 100 bpm
  expect(bars).toBeCloseTo(Math.round(bars), 9);
  expect(s.clock.start).toBeGreaterThanOrEqual(102.5);
});

test('a quiet stage still says something every second, so pages know they are connected', () => {
  const { time, room, got } = setup();
  const ticks = () => got.B.filter((m) => m.t === 'tick').length;
  for (let i = 0; i < 100; i++) {
    time.now += 0.03;
    room.step();
  }
  expect(ticks()).toBeGreaterThanOrEqual(2);
  expect(ticks()).toBeLessThanOrEqual(3);
});

const pressesOf = (got: any[], slot: number) => got.filter((m) => m.t === 'press' && m.slot === slot);

test('a release is never dropped by the limit, so nothing stays held on the others', () => {
  const { time, room, got } = setup();
  expect(room.input('A', { t: 'press', slot: 2, down: false })).toBe(true); // a release of nothing held: dropped
  expect(pressesOf(got.B, 2)).toEqual([]);
  for (let i = 0; i < 9; i++) {
    room.input('A', { t: 'press', slot: 0, down: true });
    room.input('A', { t: 'press', slot: 0, down: false });
    time.now += 0.01;
  }
  room.input('A', { t: 'press', slot: 5, down: true });
  room.input('A', { t: 'press', slot: 1, down: true }); // the 20th message in a second
  room.input('A', { t: 'press', slot: 1, down: false });
  expect(pressesOf(got.B, 1).map((m) => m.down)).toEqual([true, false]);
});

test('leaving or losing the connection while holding releases for everyone', () => {
  for (const lost of [true, false]) {
    const { room, got } = setup();
    room.input('A', { t: 'press', slot: 3, down: true });
    room.leave('A', lost);
    expect(pressesOf(got.B, 3).at(-1)).toMatchObject({ down: false });
  }
});

test('let go of a held character releases it', () => {
  const { room, got } = setup();
  room.input('A', { t: 'press', slot: 3, down: true });
  room.input('A', { t: 'letgo', slot: 3 });
  expect(pressesOf(got.B, 3).at(-1)).toMatchObject({ down: false });
});

test('start and stop land on a bar line at least MARGIN ahead, for everyone', () => {
  const { time, room, last } = setup();
  time.now = 102.3; // bars of 2.4 s from 100: the next bar line is 102.4, less than MARGIN away
  room.input('B', { t: 'playing', on: false });
  for (const n of ['A', 'B'] as const) {
    expect(last(n).stage.playing).toBe(false);
    expect(last(n).playFrom).toBeCloseTo(104.8);
  }
});
