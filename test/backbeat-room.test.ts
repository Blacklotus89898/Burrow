import { describe, expect, test } from 'vitest';
import { MARGIN, STYLE_MARGIN, TEMPO_MARGIN } from '../src/games/backbeat/online.ts';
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

describe('compare rounds', () => {
  const rounds = (got: any[]) => got.filter((m) => m.t === 'round');
  const lastRound = (got: any[]) => rounds(got).at(-1);
  /** A started 2-minute round of A and B (C may join later). */
  function started() {
    const s = setup();
    expect(s.room.input('A', { t: 'round', minutes: 2 })).toBe(true);
    return s;
  }

  test('anyone starts a round; each builder gets an empty private stage, only their own', () => {
    const { got } = started();
    for (const n of ['A', 'B'] as const) {
      const r = lastRound(got[n]);
      expect(r).toMatchObject({ phase: 'build', starter: 'A', ends: 220 });
      expect(r.mine.slots.every((x: any) => x.sound === null)).toBe(true);
      expect(JSON.stringify(got[n])).not.toContain('"mixes"');
    }
  });

  test('a round needs 2 people and a known length', () => {
    const time = { now: 100 };
    const room = new BackbeatRoom(() => time.now);
    const got: any[] = [];
    room.join('A', (m) => got.push(structuredClone(m)));
    expect(room.input('A', { t: 'round', minutes: 2 })).toBe(true);
    expect(lastRound(got)).toMatchObject({ phase: null, why: expect.stringContaining('2 people') });
    const { room: r2 } = setup();
    expect(r2.input('A', { t: 'round', minutes: 4 })).toBe(false);
    expect(r2.input('A', { t: 'round', minutes: '2' })).toBe(false);
  });

  test("a builder's changes and presses stay theirs; the shared band does not change", () => {
    const { room, got, last } = started();
    const before = structuredClone(last('B'));
    const bSeen = got.B.length;
    expect(room.input('A', { t: 'put', slot: 0, sound: 'b1' })).toBe(true);
    expect(lastRound(got.A).mine.slots[0].sound).toBe('b1');
    expect(room.input('A', { t: 'mode', slot: 0, mode: 'hit' })).toBe(true);
    expect(room.input('A', { t: 'press', slot: 0, down: true })).toBe(true);
    expect(got.A.filter((m) => m.t === 'press')).toHaveLength(1);
    expect(got.B.length).toBe(bSeen); // B heard nothing of it
    expect(last('A').stage).toEqual(before.stage);
    expect(last('A').claims.every((c: any) => c === null)).toBe(true);
    expect(room.input('A', { t: 'put', slot: 99, sound: 'b1' })).toBe(false);
  });

  test('tempo, play and load wait for the end of the round', () => {
    const { room, got, last } = started();
    const n = rounds(got.A).length;
    expect(room.input('B', { t: 'tempo', bpm: 120 })).toBe(true);
    expect(room.input('B', { t: 'playing', on: false })).toBe(true);
    expect(last('A').stage.bpm).toBe(100);
    expect(last('A').stage.playing).toBe(true);
    expect(rounds(got.B).length).toBeGreaterThan(0);
    expect(rounds(got.A).length).toBe(n);
  });

  test('someone who comes in during a round watches: no stage of their own, but a vote', () => {
    const { time, room, got } = started();
    const c: any[] = [];
    room.join('C', (m) => c.push(structuredClone(m)));
    expect(lastRound(c)).toMatchObject({ phase: 'build' });
    expect(lastRound(c).mine).toBeUndefined();
    room.input('A', { t: 'put', slot: 0, sound: 'b1' });
    room.input('B', { t: 'put', slot: 1, sound: 'v1' });
    time.now = 220.1;
    room.step();
    expect(lastRound(c).phase).toBe('listen');
    time.now = lastRound(c).ends;
    room.step();
    expect(lastRound(c).phase).toBe('vote');
    expect(room.input('C', { t: 'vote', mix: 0 })).toBe(true);
    expect(lastRound(c).voted).toBe(0);
    void got;
  });

  test('a builder who loses the connection gets their stage back on return', () => {
    const { room, got, join } = started();
    room.input('B', { t: 'put', slot: 2, sound: 'v1' });
    room.leave('B', true);
    got.B.length = 0;
    join('B');
    expect(lastRound(got.B).mine.slots[2].sound).toBe('v1');
  });

  test('the round runs through Listen, Vote and Results, then the band is back as it was', () => {
    const { time, room, got, last } = started();
    const band = structuredClone(last('A').stage);
    room.input('A', { t: 'put', slot: 0, sound: 'b1' });
    room.input('B', { t: 'put', slot: 1, sound: 'v1' });
    time.now = 220.1;
    room.step();
    const listen = lastRound(got.A);
    expect(listen.phase).toBe('listen');
    expect(listen.mixes).toHaveLength(2);
    expect(listen.mixes).toEqual(lastRound(got.B).mixes);
    expect(listen.listenFrom).toBeGreaterThanOrEqual(220.3);
    expect([0, 1]).toContain(listen.own);
    expect(lastRound(got.B).own).toBe(1 - listen.own);
    time.now = listen.ends;
    room.step();
    const own = lastRound(got.A).own;
    expect(room.input('A', { t: 'vote', mix: own })).toBe(true); // own mix: nothing changes
    expect(lastRound(got.A).voted ?? null).toBeNull();
    expect(room.input('A', { t: 'vote', mix: 1 - own })).toBe(true);
    expect(room.input('B', { t: 'vote', mix: own })).toBe(true);
    room.step(); // everyone voted
    const res = lastRound(got.B);
    expect(res.phase).toBe('results');
    expect(res.results.map((x: any) => x.votes)).toEqual([1, 1]);
    expect(room.input('A', { t: 'vote', mix: 'x' })).toBe(false);
    expect(room.input('B', { t: 'band' })).toBe(true);
    for (const n of ['A', 'B'] as const) {
      expect(lastRound(got[n]).phase).toBeNull();
      expect(last(n).stage).toEqual(band);
    }
  });

  test('Results end by themselves after 20 s', () => {
    const { time, room, got } = started();
    time.now = 220.1;
    room.step(); // no mixes: straight to Results
    expect(lastRound(got.A).phase).toBe('results');
    time.now += 20;
    room.step();
    expect(lastRound(got.A).phase).toBeNull();
  });

  test('only the starter can cancel', () => {
    const { room, got } = started();
    expect(room.input('B', { t: 'cancel' })).toBe(true);
    expect(lastRound(got.A).phase).toBe('build');
    expect(room.input('A', { t: 'cancel' })).toBe(true);
    expect(lastRound(got.B).phase).toBeNull();
  });

  test('a round minute can be shorter, for tests', () => {
    const time = { now: 0 };
    const room = new BackbeatRoom(() => time.now, 3);
    const got: any[] = [];
    room.join('A', (m) => got.push(m));
    room.join('B', () => {});
    room.input('A', { t: 'round', minutes: 2 });
    expect(lastRound(got).ends).toBe(6);
  });
});

describe('styles', () => {
  test('a style switch starts on the first bar at least 2 s ahead, with the style\'s tempo', () => {
    const { time, room, last } = setup();
    time.now = 101.3;
    expect(room.input('A', { t: 'style', style: 'lofi' })).toBe(true);
    const s = last('B');
    expect(s.stage).toMatchObject({ style: 'lofi', bpm: 80 });
    expect(s.clock).toMatchObject({ style: 'lofi', bpm: 80 });
    expect(s.oldClock).toEqual({ start: 100, bpm: 100 });
    expect(STYLE_MARGIN).toBe(2);
    expect(s.clock.start).toBeGreaterThanOrEqual(101.3 + STYLE_MARGIN);
    const bars = (s.clock.start - 100) / 2.4;
    expect(bars).toBeCloseTo(Math.round(bars), 9);
    expect(s.clock.start - 2.4).toBeLessThan(101.3 + STYLE_MARGIN); // the first such bar
  });

  test('the switch is told to everyone with did style and who did it', () => {
    const { room, last } = setup();
    room.input('B', { t: 'style', style: 'lofi' });
    for (const n of ['A', 'B'] as const) expect(last(n)).toMatchObject({ by: 'B', did: 'style' });
  });

  test('two switches before the first starts: the second replaces it, the old clock stays the one playing', () => {
    const { time, room, last } = setup();
    time.now = 100.5;
    room.input('A', { t: 'style', style: 'lofi' });
    time.now = 101;
    room.input('B', { t: 'style', style: 'dusk' });
    const s = last('A');
    expect(s.oldClock).toEqual({ start: 100, bpm: 100 });
    expect(s.clock).toMatchObject({ style: 'dusk', bpm: 100 });
    expect(s.stage).toMatchObject({ style: 'dusk', bpm: 100 });
  });

  test('loading a code takes its tempo and style; a bb2 code makes the band Dusk', () => {
    const { room, last } = setup();
    const lo = { ...newStage(), style: 'lofi' as const, bpm: 85 };
    room.input('A', { t: 'load', code: encode(lo) });
    expect(last('B').stage).toMatchObject({ style: 'lofi', bpm: 85 });
    expect(last('B').clock).toMatchObject({ style: 'lofi', bpm: 85 });
    const old = encode({ ...newStage(), bpm: 120 }).replace('bb3-d-120-', 'bb2-120-');
    room.input('B', { t: 'load', code: old });
    expect(last('A').stage).toMatchObject({ style: 'dusk', bpm: 120 });
    expect(last('A').clock).toMatchObject({ style: 'dusk', bpm: 120 });
  });

  test('a style message during a compare round changes nothing and returns true', () => {
    const { room, last, got } = setup();
    room.input('A', { t: 'round', minutes: 2 });
    expect(room.input('B', { t: 'style', style: 'lofi' })).toBe(true);
    expect(last('A').stage.style).toBe('dusk');
    const r = got.B.filter((m) => m.t === 'round').at(-1);
    expect(r.mine.style).toBe('dusk');
  });

  test('a round\'s private stages take the band\'s style and tempo', () => {
    const { room, got } = setup();
    room.input('A', { t: 'style', style: 'lofi' });
    room.input('A', { t: 'round', minutes: 2 });
    const r = got.B.filter((m) => m.t === 'round').at(-1);
    expect(r.mine).toMatchObject({ style: 'lofi', bpm: 80 });
  });

  test('a style switch lets go of held characters', () => {
    const { room, got } = setup();
    room.input('A', { t: 'press', slot: 3, down: true });
    room.input('B', { t: 'style', style: 'lofi' });
    expect(pressesOf(got.B, 3).at(-1)).toMatchObject({ down: false });
    const n = pressesOf(got.B, 3).length;
    room.input('A', { t: 'press', slot: 3, down: false }); // already let go: no second release
    expect(pressesOf(got.B, 3).length).toBe(n);
  });

  test('a tempo change while a switch waits still gives the new style its 2 s', () => {
    const { time, room, last } = setup();
    time.now = 100.1;
    room.input('A', { t: 'style', style: 'lofi' }); // waits for 102.4
    time.now = 101.3;
    room.input('B', { t: 'tempo', bpm: 90 });
    const s = last('A');
    expect(s.clock).toMatchObject({ style: 'lofi', bpm: 90 });
    expect(s.clock.start).toBeGreaterThanOrEqual(101.3 + STYLE_MARGIN);
  });

  test('a switch undone before it starts still lets go of what was held in between', () => {
    const { time, room, got } = setup();
    time.now = 100.5;
    room.input('A', { t: 'style', style: 'lofi' });
    room.input('B', { t: 'press', slot: 4, down: true });
    time.now = 101;
    room.input('A', { t: 'style', style: 'dusk' }); // the page shows another style: it lets go
    expect(pressesOf(got.A, 4).at(-1)).toMatchObject({ down: false });
  });

  test('a switch to the style already playing changes nothing', () => {
    const { room, last } = setup();
    room.input('A', { t: 'style', style: 'dusk' });
    expect(last('B').clock).toEqual({ start: 100, bpm: 100 });
  });
});

describe('live moves', () => {
  const onBar = (t: number, start: number, bar: number) => {
    const n = (t - start) / bar;
    expect(n).toBeCloseTo(Math.round(n), 9);
  };

  test('a switch to the chorus starts a chorus clock on a bar 1 s ahead, same style and tempo, and tells everyone who did it', () => {
    const { time, room, last } = setup();
    time.now = 101.7;
    expect(room.input('A', { t: 'switch', to: 'chorus' })).toBe(true);
    for (const n of ['A', 'B'] as const) {
      const s = last(n);
      expect(s).toMatchObject({ by: 'A', did: 'switch' });
      expect(s.clock).toMatchObject({ bpm: 100, part: 'chorus' });
      expect(s.oldClock).toEqual({ start: 100, bpm: 100 });
      expect(s.clock.start).toBeGreaterThanOrEqual(101.7 + TEMPO_MARGIN);
      expect(s.clock.start - 2.4).toBeLessThan(101.7 + TEMPO_MARGIN);
      onBar(s.clock.start, 100, 2.4);
    }
  });

  test('a switch to the part already waiting or playing changes nothing', () => {
    const { room, got, last } = setup();
    const before = got.A.length;
    expect(room.input('A', { t: 'switch', to: 'verse' })).toBe(true);
    expect(got.A.length).toBe(before);
    room.input('A', { t: 'switch', to: 'chorus' });
    const clock = last('A').clock;
    const n = got.A.length;
    expect(room.input('B', { t: 'switch', to: 'chorus' })).toBe(true);
    expect(got.A.length).toBe(n);
    expect(last('A').clock).toEqual(clock);
  });

  test('a switch does not let go of held characters', () => {
    const { room, got } = setup();
    room.input('A', { t: 'press', slot: 3, down: true });
    room.input('B', { t: 'switch', to: 'chorus' });
    expect(pressesOf(got.B, 3).at(-1)).toMatchObject({ down: true });
  });

  test('a tempo or style change keeps the chorus', () => {
    const { room, last } = setup();
    room.input('A', { t: 'switch', to: 'chorus' });
    room.input('A', { t: 'tempo', bpm: 120 });
    expect(last('A').clock).toMatchObject({ bpm: 120, part: 'chorus' });
    room.input('A', { t: 'style', style: 'funk' });
    expect(last('A').clock).toMatchObject({ style: 'funk', bpm: 104, part: 'chorus' });
  });

  test('a switch with a bad part is refused', () => {
    const { room } = setup();
    expect(room.input('A', { t: 'switch', to: 'bridge' })).toBe(false);
    expect(room.input('A', { t: 'switch' })).toBe(false);
  });

  test('a drop picks the first bar at least 1 s ahead; a second drop while one waits or plays does nothing', () => {
    const { time, room, got, last } = setup();
    time.now = 101.7;
    expect(room.input('B', { t: 'drop' })).toBe(true);
    for (const n of ['A', 'B'] as const) expect(last(n)).toMatchObject({ by: 'B', did: 'drop', drop: 104.8 });
    const n = got.A.length;
    expect(room.input('A', { t: 'drop' })).toBe(true);
    time.now = 105;
    expect(room.input('A', { t: 'drop' })).toBe(true); // playing now
    expect(got.A.length).toBe(n);
  });

  test('a tempo or style change cancels a waiting drop', () => {
    const { room, last } = setup();
    room.input('A', { t: 'drop' });
    room.input('A', { t: 'tempo', bpm: 120 });
    expect(last('A').drop).toBeNull();
    room.input('A', { t: 'drop' });
    room.input('A', { t: 'style', style: 'chip' });
    expect(last('A').drop).toBeNull();
  });

  test("a switch while a drop waits starts at the drop's end", () => {
    const { time, room, last } = setup();
    time.now = 101.7;
    room.input('A', { t: 'drop' }); // 104.8
    room.input('B', { t: 'switch', to: 'chorus' });
    expect(last('A').clock).toMatchObject({ start: 104.8 + 2.4, part: 'chorus' });
    expect(last('A').drop).toBe(104.8);
  });

  test('the drop is cleared once its bar is over', () => {
    const { time, room, last } = setup();
    room.input('A', { t: 'drop' }); // 102.4 to 104.8
    time.now = 104.7;
    room.step();
    expect(room.input('A', { t: 'put', slot: 0, sound: 'b1' })).toBe(true);
    expect(last('A').drop).toBe(102.4);
    time.now = 104.9;
    room.step();
    room.input('A', { t: 'put', slot: 1, sound: 'b2' });
    expect(last('A').drop).toBeNull();
  });

  test('in a round, drop and switch are ignored and the connection stays; starting a round cancels a waiting drop', () => {
    const { room, last } = setup();
    room.input('A', { t: 'drop' });
    room.input('A', { t: 'round', minutes: 2 });
    expect(last('A').drop).toBeNull();
    const clock = last('A').clock;
    expect(room.input('B', { t: 'switch', to: 'chorus' })).toBe(true);
    expect(room.input('B', { t: 'drop' })).toBe(true);
    expect(last('A').clock).toEqual(clock);
    expect(last('A').drop).toBeNull();
  });
});

describe('a playing drop', () => {
  test('a tempo or style change while the drop plays keeps it to its bar end', () => {
    const { time, room, last } = setup();
    room.input('A', { t: 'drop' }); // 102.4 to 104.8
    time.now = 103;
    room.input('A', { t: 'tempo', bpm: 120 });
    expect(last('A').drop).toBe(102.4);
    room.input('A', { t: 'style', style: 'chip' });
    expect(last('A').drop).toBe(102.4);
  });

  test('a round started while the drop plays keeps it to its bar end', () => {
    const { time, room, last } = setup();
    room.input('A', { t: 'drop' });
    time.now = 103;
    room.input('A', { t: 'round', minutes: 2 });
    expect(last('A').drop).toBe(102.4);
  });
});

describe('combos', () => {
  const NIGHT = ['b1', 'l3', 'v4']; // dusk-1
  /** Moves the room's time to `to`, stepping every 0.1 s. */
  const go = (time: { now: number }, room: BackbeatRoom, to: number) => {
    while (time.now < to - 1e-9) {
      time.now = Math.round((time.now + 0.1) * 10) / 10;
      room.step();
    }
  };
  const putAll = (room: BackbeatRoom, who: 'A' | 'B', sounds: string[], from = 0) => sounds.forEach((sound, i) => room.input(who, { t: 'put', slot: from + i, sound }));

  test('the room books a combo bonus for everyone on a loop line', () => {
    const { time, room, last } = setup();
    room.step();
    putAll(room, 'A', NIGHT);
    expect(last('A').bonus).toBeNull();
    go(time, room, 105);
    for (const n of ['A', 'B'] as const) {
      expect(last(n).bonus.id).toBe('dusk-1');
      expect(last(n).bonus.at).toBeCloseTo(109.6, 6);
    }
  });

  test('a joiner during a bonus gets it', () => {
    const { time, room, got, join, last } = setup();
    room.step();
    putAll(room, 'A', NIGHT);
    go(time, room, 112);
    room.leave('B', false);
    got.B = [];
    join('B');
    expect(last('B').bonus).toMatchObject({ id: 'dusk-1' });
  });

  test('a tempo change before the bonus starts cancels it', () => {
    const { time, room, last } = setup();
    room.step();
    putAll(room, 'A', NIGHT);
    go(time, room, 105);
    room.input('B', { t: 'tempo', bpm: 120 });
    expect(last('A').bonus).toBeNull();
    go(time, room, 140);
    const b = last('A').bonus ?? room['watch'].bonus(time.now);
    const c = last('A').clock;
    if (b) expect(((b.at - c.start) / 4) % 1).toBeCloseTo(0, 6); // only ever on a loop line of the new clock
  });

  test('a style change cuts a playing bonus at the new clock start', () => {
    const { time, room, last } = setup();
    room.step();
    putAll(room, 'A', NIGHT);
    go(time, room, 110);
    room.input('A', { t: 'style', style: 'chip' });
    const start = last('A').clock.start;
    expect(last('A').bonus).toMatchObject({ id: 'dusk-1' });
    go(time, room, start + 0.1);
    room.input('A', { t: 'put', slot: 7, sound: 'c1' });
    expect(last('A').bonus).toBeNull();
  });

  test('stopping the band cancels a waiting bonus', () => {
    const { time, room, last } = setup();
    room.step();
    putAll(room, 'A', NIGHT);
    go(time, room, 105);
    room.input('B', { t: 'playing', on: false });
    expect(last('A').bonus).toBeNull();
  });

  test('during Build a builder own combo is booked in their round message only', () => {
    const { time, room, got, last } = setup();
    room.input('A', { t: 'round', minutes: 2 });
    room.step();
    putAll(room, 'B', NIGHT);
    go(time, room, 106);
    expect(last('B', 'round').bonus).toMatchObject({ id: 'dusk-1' });
    expect(got.A.filter((m) => m.t === 'round').some((m) => m.bonus)).toBe(false);
    expect(last('A').bonus ?? null).toBeNull();
  });

  /** Every bonus the room told A about sits on a loop line of the clock it plays on. */
  const onLoopLines = (got: Record<string, any[]>) => {
    for (const m of got.A.filter((x) => x.t === 'stage' && x.bonus)) {
      const c = m.clock.start <= m.bonus.at + 1e-6 ? m.clock : m.oldClock;
      const loop = (2 * 4 * 60) / c.bpm;
      const k = (m.bonus.at - c.start) / loop;
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6);
    }
  };

  test('no bonus is booked on the old clock while a tempo change waits', () => {
    const { time, room, got } = setup();
    room.step();
    putAll(room, 'A', NIGHT);
    go(time, room, 104);
    room.input('B', { t: 'tempo', bpm: 120 }); // new clock from 107.2; old loop line 104.8 comes first
    go(time, room, 125);
    onLoopLines(got);
    expect(got.A.some((m) => m.t === 'stage' && m.bonus)).toBe(true);
  });

  test('a Switch moves a waiting bonus to the new loop lines', () => {
    const { time, room, got } = setup();
    room.step();
    putAll(room, 'A', NIGHT);
    go(time, room, 105); // booked for 109.6
    room.input('B', { t: 'switch', to: 'chorus' });
    go(time, room, 125);
    onLoopLines(got);
    expect(got.A.some((m) => m.t === 'stage' && m.bonus && m.clock.part === 'chorus')).toBe(true);
  });

  test('starting a round cancels the band waiting bonus', () => {
    const { time, room, last } = setup();
    room.step();
    putAll(room, 'A', NIGHT);
    go(time, room, 105);
    room.input('A', { t: 'round', minutes: 2 });
    expect(last('A').bonus).toBeNull();
  });
});
