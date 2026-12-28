import { describe, expect, test } from 'vitest';
import { barLength, barStart, beatStart, nextBar } from '../src/games/backbeat/beat.ts';
import { claimOnTouch, letGo, loadShared, MARGIN, mayChange, newOnline, pressAt, retime, STYLE_MARGIN, TEMPO_MARGIN } from '../src/games/backbeat/online.ts';
import { encode, newStage } from '../src/games/backbeat/stage.ts';

describe('claims', () => {
  test('the first touch claims a free character; others are refused', () => {
    const o = newOnline(10);
    expect(mayChange(o, 'ana', { t: 'put', slot: 2, sound: 'b1' })).toBe(true);
    claimOnTouch(o, 'ana', 2);
    expect(o.claims[2]).toBe('ana');
    expect(mayChange(o, 'ana', { t: 'mode', slot: 2, mode: 'hit' })).toBe(true);
    expect(mayChange(o, 'bo', { t: 'move', slot: 2, x: 5, y: 5 })).toBe(false);
    expect(mayChange(o, 'bo', { t: 'put', slot: 3, sound: 'b2' })).toBe(true);
  });

  test('two touches of one free character at once: the second is refused', () => {
    const o = newOnline(0);
    for (const name of ['ana', 'bo']) if (mayChange(o, name, { t: 'toggle', slot: 0 })) claimOnTouch(o, name, 0);
    expect(o.claims[0]).toBe('ana');
  });

  test("a sound on another player's character cannot be taken from it", () => {
    const o = newOnline(0);
    o.stage.slots[5].sound = 'b1';
    claimOnTouch(o, 'bo', 5);
    expect(mayChange(o, 'ana', { t: 'put', slot: 0, sound: 'b1' })).toBe(false);
    o.stage.slots[6].sound = 'b2'; // on a free character: fine, it moves
    expect(mayChange(o, 'ana', { t: 'put', slot: 0, sound: 'b2' })).toBe(true);
  });

  test('tempo, play and load are open to anyone', () => {
    const o = newOnline(0);
    o.claims = o.claims.map(() => 'ana');
    expect(mayChange(o, 'bo', { t: 'tempo', bpm: 110 })).toBe(true);
    expect(mayChange(o, 'bo', { t: 'playing', on: false })).toBe(true);
    expect(mayChange(o, 'bo', { t: 'load', code: 'x' })).toBe(true);
    expect(mayChange(o, 'bo', { t: 'nonsense' })).toBe(false);
    expect(mayChange(o, 'bo', null)).toBe(false);
  });

  test('let go frees one character, or all of them', () => {
    const o = newOnline(0);
    for (const s of [1, 4, 6]) claimOnTouch(o, 'ana', s);
    claimOnTouch(o, 'bo', 7);
    letGo(o, 'ana', 4);
    expect(o.claims[4]).toBeNull();
    letGo(o, 'bo', 1); // not his
    expect(o.claims[1]).toBe('ana');
    letGo(o, 'ana');
    expect(o.claims.filter(Boolean)).toEqual(['bo']);
  });

  test("a loaded code keeps other players' characters", () => {
    const o = newOnline(0);
    o.stage.slots[0].sound = 'b1';
    claimOnTouch(o, 'bo', 0);
    claimOnTouch(o, 'ana', 1);
    const s = newStage();
    s.bpm = 120;
    s.slots[0].sound = 'v1';
    s.slots[1].sound = 'v2';
    s.slots[2].sound = 'b1'; // bo's sound: his character keeps it, so it is not loaded twice
    expect(loadShared(o, 'ana', encode(s))).toBe(true);
    expect(o.stage.slots.map((x) => x.sound).slice(0, 3)).toEqual(['b1', 'v2', null]);
    expect(o.stage.bpm).toBe(100); // the tempo goes through retime, not load
    expect(loadShared(o, 'ana', 'not a code')).toBe(false);
  });
});

describe('server time', () => {
  test('a press lands on a beat at least MARGIN ahead, never in the past', () => {
    const c = { start: 3, bpm: 100 };
    for (let now = 0; now < 3 + 3 * barLength(100); now += 0.013) {
      const at = pressAt(null, c, now);
      expect(at).toBeCloseTo(beatStart(c, Math.round((at - 3) / 0.6)), 9); // on a beat
      expect(at).toBeGreaterThanOrEqual(now + MARGIN - 1e-9);
      expect(at).toBeLessThan(now + MARGIN + 60 / 100 + 1e-9);
    }
  });

  test('a new tempo starts on a bar line of the old one, far enough ahead to re-render', () => {
    const old = { start: 2, bpm: 100 };
    for (let now = 2; now < 2 + 2 * barLength(100); now += 0.05) {
      const c = retime(old, 137, now);
      expect(c.bpm).toBe(137);
      expect(c.start).toBeGreaterThanOrEqual(now + TEMPO_MARGIN - 1e-9);
      expect(c.start).toBeCloseTo(barStart(old, nextBar(old, now + TEMPO_MARGIN)), 9); // old bars end exactly there: none doubled or cut
    }
  });

  test('a press while a new tempo waits to start lands on a beat of the tempo still playing', () => {
    const old = { start: 0, bpm: 100 };
    const cur = retime(old, 140, 0.1); // starts at 2.4 s, the first bar line after 1.1 s
    expect(cur.start).toBeCloseTo(2.4, 9);
    expect(pressAt(old, cur, 1)).toBeCloseTo(1.2, 9); // old beats are 0.6 s apart
    expect(pressAt(old, cur, 2.3)).toBeCloseTo(2.4 + 60 / 140, 9); // past the switch: new beats
  });
});

test('retime keeps the playing style unless told another, and takes a margin', () => {
  const old = { start: 0, bpm: 100, style: 'lofi' as const };
  expect(retime(old, 90, 0.1)).toMatchObject({ bpm: 90, style: 'lofi', start: 2.4 });
  const c = retime(old, 100, 0.1, STYLE_MARGIN, 'dusk');
  expect(c).toMatchObject({ style: 'dusk', start: 2.4 }); // first bar line after 2.1 s
  expect(retime({ start: 0, bpm: 100 }, 90, 0.1)).not.toHaveProperty('style');
  expect(retime(old, 100, 0.5, STYLE_MARGIN).start).toBeCloseTo(4.8, 9); // after 2.5 s
});

test('retime keeps the part, and a verse clock has no part', () => {
  expect(retime({ start: 100, bpm: 100, part: 'chorus' }, 120, 101)).toMatchObject({ bpm: 120, part: 'chorus' });
  expect(retime({ start: 100, bpm: 100, part: 'chorus' }, 100, 101, 1, undefined, 'verse')).not.toHaveProperty('part');
  expect(retime({ start: 100, bpm: 100 }, 100, 101, 1, undefined, 'chorus')).toMatchObject({ part: 'chorus' });
});
