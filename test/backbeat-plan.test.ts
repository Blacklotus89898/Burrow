import { describe, expect, test } from 'vitest';
import { gateCatchUp, gateHeld, gateStop, listenStage, newPresses, plan, planHits, sameClock } from '../src/games/backbeat/plan.ts';
import { apply, newStage } from '../src/games/backbeat/stage.ts';

const c = { start: 0, bpm: 120 }; // 2 s bars
const one = () => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'b1' });
  return s;
};

test('books the next bar once, inside the window', () => {
  const s = one();
  const a = plan(c, s, -Infinity, 1.9);
  expect(a.segments).toEqual([{ slot: 0, sound: 'b1', at: 2, offset: 2, length: 2, bar: 1 }]);
  expect(plan(c, s, a.booked, 1.95).segments).toEqual([]); // no double booking
});

test('a late wake skips past bars', () => {
  const r = plan(c, one(), 0, 9.5); // woke 3 bars late
  expect(r.segments).toEqual([]);
  expect(plan(c, one(), r.booked, 9.95).segments.map((x) => x.bar)).toEqual([5]);
});

test('a change mid-bar shows only from the next bar', () => {
  const s = one();
  const r = plan(c, s, -Infinity, 1.95);
  apply(s, { t: 'put', slot: 0, sound: null });
  expect(plan(c, s, r.booked, 3.95).segments).toEqual([]);
});

test('stopped stage books nothing', () => {
  const s = one();
  apply(s, { t: 'playing', on: false });
  expect(plan(c, s, -Infinity, 1.95).segments).toEqual([]);
});

test('even bars play the first half of the loop', () => {
  const r = plan(c, one(), -Infinity, 3.95);
  expect(r.segments[0]).toMatchObject({ bar: 2, offset: 0 });
});

test('10 simulated minutes with a jittery timer: every bar once, in order', () => {
  const s = one();
  let booked = -Infinity;
  const bars: number[] = [];
  for (let t = 0; t < 599.8; t += 0.02 + Math.random() * 0.03) {
    const r = plan(c, s, booked, t);
    booked = r.booked;
    bars.push(...r.segments.map((x) => x.bar));
  }
  expect(bars).toEqual([...Array(300).keys()]);
});

const withMode = (mode: 'hit' | 'gate') => {
  const s = newStage();
  apply(s, { t: 'put', slot: 0, sound: 'c2' });
  apply(s, { t: 'mode', slot: 0, mode });
  return s;
};

test('a gate plays its bar only while held', () => {
  const s = withMode('gate');
  expect(plan(c, s, -Infinity, 1.95).segments).toEqual([]);
  expect(plan(c, s, -Infinity, 1.95, new Set([0])).segments.map((x) => x.bar)).toEqual([1]);
});

test('a gate stops on the next beat', () => expect(gateStop(c, 1.2)).toBeCloseTo(1.5));

test("a short tap plays one hit on the next beat, with that beat's chord", () => {
  const s = withMode('hit');
  const p = newPresses();
  p.tapped.add(0);
  expect(planHits(c, s, p, 1.1)).toEqual([{ slot: 0, sound: 'c2', chord: 1, at: 1.5, beat: 3 }]);
  expect(planHits(c, s, p, 1.2)).toEqual([]);
});

test('holding repeats once per beat', () => {
  const s = withMode('hit');
  const p = newPresses();
  p.held.add(0);
  p.tapped.add(0);
  const beats: number[] = [];
  for (let t = 1.1; t < 3.0; t += 0.025) beats.push(...planHits(c, s, p, t).map((h) => h.beat));
  expect(beats).toEqual([3, 4, 5, 6]);
});

test('a loop or muted slot books no hits and drops its presses', () => {
  const s = withMode('hit');
  apply(s, { t: 'mute', slot: 0 });
  const p = newPresses();
  p.held.add(0);
  expect(planHits(c, s, p, 1)).toEqual([]);
  expect(p.held.size).toBe(0);
  const loop = one();
  const q = newPresses();
  q.tapped.add(0);
  expect(planHits(c, loop, q, 1)).toEqual([]);
  expect(q.tapped.size).toBe(0);
});

test('a gate pressed again after its next bar was booked still plays that bar', () => {
  const s = withMode('gate');
  // bar 1 (starts at 2 s) was booked at 1.95 while the key was up; pressed again at 1.97
  expect(gateCatchUp(c, s, 0, 1, 1.97)).toEqual({ slot: 0, sound: 'c2', at: 2, offset: 2, length: 2, bar: 1 });
  expect(gateCatchUp(c, s, 0, 0, 1.97)).toBeNull(); // not booked yet: the normal booking does it
  expect(gateCatchUp(c, one(), 0, 1, 1.97)).toBeNull(); // not a gate
});

// Online: bars across a tempo handover, and Hits pressed by others at server-given times.
import { planOn, remoteHits, type Remote } from '../src/games/backbeat/plan.ts';

describe('planOn', () => {
  const ready = () => true;
  test('one clock: like plan, by time', () => {
    const s = one();
    const a = planOn(null, c, s, -Infinity, 1.9, new Set(), ready);
    expect(a.segments).toEqual([{ slot: 0, sound: 'b1', at: 2, offset: 2, length: 2, bar: 1, key: 'dusk@120' }]);
    expect(planOn(null, c, s, a.bookedUntil, 1.95, new Set(), ready).segments).toEqual([]);
  });

  test('a clock moved by a few ms (new clock offset) books nothing twice', () => {
    const s = one();
    const a = planOn(null, c, s, -Infinity, 1.9, new Set(), ready);
    expect(planOn(null, { start: 0.01, bpm: 120 }, s, a.bookedUntil, 1.95, new Set(), ready).segments).toEqual([]);
    expect(planOn(null, { start: -0.01, bpm: 120 }, s, a.bookedUntil, 1.95, new Set(), ready).segments).toEqual([]);
  });

  test('the old tempo plays until the new one starts, and then only the new one', () => {
    const s = one();
    const old = { start: 0, bpm: 120 };
    const cur = { start: 6, bpm: 60 }; // 4 s bars from 6 s
    let r = planOn(old, cur, s, -Infinity, 3.95, new Set(), ready);
    expect(r.segments.map((x) => [x.at, x.key])).toEqual([[4, 'dusk@120']]);
    r = planOn(old, cur, s, r.bookedUntil, 5.95, new Set(), ready);
    expect(r.segments.map((x) => [x.at, x.key, x.bar])).toEqual([[6, 'dusk@60', 0]]);
    r = planOn(old, cur, s, r.bookedUntil, 9.95, new Set(), ready);
    expect(r.segments.map((x) => [x.at, x.key])).toEqual([[10, 'dusk@60']]);
  });

  test('a new style that is not ready yet keeps the old clock playing until its start, then books nothing until ready', () => {
    const s = one();
    const old = { start: 0, bpm: 120 };
    const cur = { start: 6, bpm: 120, style: 'lofi' as const };
    const lofiReady = { now: false };
    const ready = (k: { style?: string }) => (k.style ?? 'dusk') === 'dusk' || lofiReady.now;
    let r = planOn(old, cur, s, -Infinity, 3.95, new Set(), ready);
    expect(r.segments.map((x) => [x.at, x.key])).toEqual([[4, 'dusk@120']]);
    r = planOn(old, cur, s, r.bookedUntil, 5.95, new Set(), ready);
    expect(r.segments).toEqual([]); // lofi's first bar at 6: not ready, and Dusk does not go on past it
    r = planOn(old, cur, s, r.bookedUntil, 7.95, new Set(), ready);
    expect(r.segments).toEqual([]);
    lofiReady.now = true;
    r = planOn(old, cur, s, r.bookedUntil, 9.95, new Set(), ready);
    expect(r.segments.map((x) => [x.at, x.key])).toEqual([[10, 'lofi@120']]);
  });

  test('a slower new clock books none of its bars before its start, even one between the old bars', () => {
    const s = one();
    const old = { start: 0, bpm: 100 }; // 2.4 s bars: 0, 2.4, 4.8, 7.2
    const cur = { start: 7.2, bpm: 80, style: 'lofi' as const }; // 3 s bars; bar -1 would be at 4.2
    let r = planOn(old, cur, s, -Infinity, 2.35, new Set(), () => true);
    const all = [...r.segments];
    for (const now of [4.15, 4.75, 7.15]) {
      r = planOn(old, cur, s, r.bookedUntil, now, new Set(), () => true);
      all.push(...r.segments);
    }
    expect(all.map((x) => [x.at, x.key])).toEqual([
      [2.4, 'dusk@100'],
      [4.8, 'dusk@100'],
      [7.2, 'lofi@80'],
    ]);
  });

  test('segments carry the key of the clock they were booked on', () => {
    const s = one();
    const old = { start: 0, bpm: 100 };
    const cur = { start: 4.8, bpm: 80, style: 'lofi' as const }; // 3 s bars from 4.8
    let r = planOn(old, cur, s, -Infinity, 2.35, new Set(), () => true);
    expect(r.segments.map((x) => x.key)).toEqual(['dusk@100']);
    r = planOn(old, cur, s, r.bookedUntil, 4.75, new Set(), () => true);
    expect(r.segments.map((x) => [x.at, x.key])).toEqual([[4.8, 'lofi@80']]);
  });

  test('sounds for the new tempo not ready yet: its bars wait, none are played late', () => {
    const s = one();
    const old = { start: 0, bpm: 120 };
    const cur = { start: 6, bpm: 60 };
    let r = planOn(old, cur, s, 4, 5.95, new Set(), (k) => k.bpm === 120);
    expect(r.segments).toEqual([]);
    r = planOn(old, cur, s, r.bookedUntil, 6.5, new Set(), ready);
    expect(r.segments).toEqual([]);
    r = planOn(old, cur, s, r.bookedUntil, 9.95, new Set(), ready);
    expect(r.segments.map((x) => x.at)).toEqual([10]);
  });
});

describe('remoteHits', () => {
  const hitStage = () => {
    const s = one();
    apply(s, { t: 'mode', slot: 0, mode: 'hit' });
    return s;
  };
  const at = (hits: { at: number }[]) => hits.map((h) => h.at);

  test('a tap plays once on its beat, even when that beat is beyond the window', () => {
    const held = new Map<number, Remote>([[0, { from: 2.5, until: 2.5 }]]);
    expect(at(remoteHits(null, c, hitStage(), held, 1.0))).toEqual([2.5]);
    expect(held.size).toBe(0);
  });

  test('a hold plays every beat until its end', () => {
    const s = hitStage();
    const held = new Map<number, Remote>([[0, { from: 2.5, until: null }]]);
    expect(at(remoteHits(null, c, s, held, 2.4))).toEqual([2.5]);
    expect(at(remoteHits(null, c, s, held, 2.45))).toEqual([]);
    expect(at(remoteHits(null, c, s, held, 2.95))).toEqual([3]);
    held.get(0)!.until = 3.5;
    expect(at(remoteHits(null, c, s, held, 3.45))).toEqual([]);
    expect(held.size).toBe(0);
  });

  test('a clock moved a little later by a new offset does not play the same beat again', () => {
    const s = hitStage();
    const held = new Map<number, Remote>([[0, { from: 2.5, until: null }]]);
    expect(at(remoteHits(null, c, s, held, 2.4))).toEqual([2.5]);
    const moved = { ...c, start: c.start + 0.001 }; // a pong moved the clock offset by 1 ms
    expect(at(remoteHits(null, moved, s, held, 2.42))).toEqual([]);
    held.get(0)!.until = 3.001; // released, stamped on the next beat
    expect(at(remoteHits(null, moved, s, held, 2.95))).toEqual([]);
    expect(held.size).toBe(0);
  });

  test('a press that arrives late never plays in the past', () => {
    const s = hitStage();
    const held = new Map<number, Remote>([[0, { from: 1.0, until: null }]]);
    expect(at(remoteHits(null, c, s, held, 1.3))).toEqual([]);
    expect(at(remoteHits(null, c, s, held, 1.45))).toEqual([1.5]);
  });

  test('across a tempo handover the beats follow the tempo that is playing', () => {
    const s = hitStage();
    const held = new Map<number, Remote>([[0, { from: 3.5, until: null }]]);
    const old = { start: 0, bpm: 120 };
    const cur = { start: 4, bpm: 60 };
    const got = [3.45, 3.95, 4.5, 4.95].flatMap((now) => at(remoteHits(old, cur, s, held, now)));
    expect(got).toEqual([3.5, 4, 5]);
  });

  test('a character that is not a Hit any more is let go', () => {
    const held = new Map<number, Remote>([[0, { from: 2.5, until: null }]]);
    expect(remoteHits(null, c, one(), held, 2.4)).toEqual([]);
    expect(held.size).toBe(0);
  });
});

describe('online timing', () => {
  test('a stop booked ahead: bars before playFrom still play, none from it', () => {
    const s = one();
    s.playing = false;
    expect(plan(c, s, 1, 3.95, new Set(), 6).segments.map((x) => x.bar)).toEqual([2]);
    expect(plan(c, s, 2, 5.95, new Set(), 6).segments).toEqual([]);
    s.playing = true; // a start booked ahead: silent until playFrom
    expect(plan(c, s, 1, 3.95, new Set(), 6).segments).toEqual([]);
    expect(plan(c, s, 2, 5.95, new Set(), 6).segments.map((x) => x.bar)).toEqual([3]);
  });

  test('a remote Gate plays the bars from the time the room gave, whenever its message came', () => {
    const s = newStage();
    apply(s, { t: 'put', slot: 2, sound: 'b1' });
    apply(s, { t: 'mode', slot: 2, mode: 'gate' });
    const remote = { from: 2.5, until: null as number | null }; // a beat inside bar 1
    const held = (slot: number, at: number) => slot === 2 && gateHeld(remote, at);
    for (const now of [1.95, 2.3]) expect(plan(c, s, 0, now, held).segments).toEqual([]); // bar 1 starts before from
    expect(plan(c, s, 1, 3.95, held).segments.map((x) => x.bar)).toEqual([2]);
    remote.until = 5.5; // released inside bar 2: bar 3 is not played
    expect(plan(c, s, 2, 5.95, held).segments).toEqual([]);
  });

  test('a clock moved by a few ms is the same clock; another tempo or bar is not', () => {
    expect(sameClock({ start: 10, bpm: 100 }, { start: 10.004, bpm: 100 })).toBe(true);
    expect(sameClock({ start: 10, bpm: 100 }, { start: 10, bpm: 101 })).toBe(false);
    expect(sameClock({ start: 10, bpm: 100 }, { start: 12.4, bpm: 100 })).toBe(false);
    expect(sameClock({ start: 10, bpm: 100 }, { start: 10, bpm: 100, style: 'lofi' })).toBe(false);
    expect(sameClock({ start: 10, bpm: 100 }, { start: 10, bpm: 100, style: 'dusk' })).toBe(true);
    expect(sameClock(null, { start: 10, bpm: 100 })).toBe(false);
  });

  test('planOn passes playFrom on', () => {
    const s = one();
    s.playing = false;
    const r = planOn(null, c, s, 1.9, 3.95, new Set(), () => true, 6); // stops at 6: bar 2 still plays
    expect(r.segments.map((x) => x.bar)).toEqual([2]);
  });
});

describe('the stage of each bar', () => {
  const two = () => {
    const a = newStage();
    apply(a, { t: 'put', slot: 0, sound: 'b1' });
    const b = newStage();
    apply(b, { t: 'put', slot: 1, sound: 'v1' });
    return [a, b];
  };

  test('a bar is booked from the stage at its start, so a switch lands exactly on a bar line', () => {
    const [a, b] = two();
    const at = (t: number) => (t < 4 - 1e-6 ? a : b); // b from bar 2 (bars of 2 s)
    const early = plan(c, at, 0, 1.95, new Set()).segments;
    expect(early.map((x) => [x.bar, x.slot])).toEqual([[1, 0]]);
    const late = plan(c, at, 1, 3.95, new Set()).segments;
    expect(late.map((x) => [x.bar, x.slot])).toEqual([[2, 1]]);
  });

  test('listenStage: each mix for MIX_BARS bars from the start of Listen, nothing before or after', () => {
    const [a, b] = two();
    expect(listenStage([a, b], 10, c, 8)).toBeNull();
    expect(listenStage([a, b], 10, c, 10)).toBe(a);
    expect(listenStage([a, b], 10, c, 16)).toBe(a); // 4 bars of 2 s
    expect(listenStage([a, b], 10, c, 18)).toBe(b);
    expect(listenStage([a, b], 10, c, 26)).toBeNull();
  });

  test('listenStage: a bar start a few ms off its line still gets its own mix (two clocks mapped at different moments)', () => {
    const [a, b] = two();
    expect(listenStage([a, b], 10, c, 9.997)).toBe(a);
    expect(listenStage([a, b], 10, c, 17.998)).toBe(b);
    expect(listenStage([a, b], 10, c, 18.003)).toBe(b);
    expect(listenStage([a, b], 10, c, 25.998)).toBeNull();
  });
});
