import { expect, test } from 'vitest';
import { visualMsg } from '../src/games/backbeat/visuals.ts';

const quiet = { beats: 0, bass: 0, chords: 0, voices: 0 };

test('beat and how far into it, from the clock', () => {
  const m = visualMsg({ start: 10, bpm: 120 }, true, 11.25, quiet);
  expect(m).toMatchObject({ type: 'backbeat', v: 1, playing: true, bpm: 120, beat: 2, at: 0.5 });
});

test('before the clock starts the beat is negative and at stays within 0-1', () => {
  const m = visualMsg({ start: 10, bpm: 120 }, true, 9.9, quiet);
  expect(m.beat).toBe(-1);
  expect(m.at).toBeGreaterThanOrEqual(0);
  expect(m.at).toBeLessThanOrEqual(1);
});

test('stopped or not started: no beat', () => {
  expect(visualMsg({ start: 10, bpm: 120 }, false, 20, quiet)).toMatchObject({ playing: false, beat: 0, at: 0, bpm: 120 });
  expect(visualMsg(null, true, 20, quiet)).toMatchObject({ playing: false, beat: 0, at: 0, bpm: 100 });
});

test('levels are clamped to 0-1 and rounded', () => {
  const m = visualMsg(null, false, 0, { beats: 7, bass: NaN, chords: 0.123456, voices: -2 });
  expect(m.level).toEqual({ beats: 1, bass: 0, chords: 0.12, voices: 0 });
});
