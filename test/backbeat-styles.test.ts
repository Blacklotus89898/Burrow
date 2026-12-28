import { expect, test } from 'vitest';
import { TEMPO } from '../src/games/backbeat/beat.ts';
import { SOUNDS } from '../src/games/backbeat/sounds.ts';
import { soundName, STYLE_IDS, styleOf } from '../src/games/backbeat/styles/index.ts';

test('every style has a loop, a hit and a name for all 20 sound ids', () => {
  expect(STYLE_IDS).toContain('dusk');
  for (const id of STYLE_IDS) {
    const s = styleOf(id);
    expect(s.id).toBe(id);
    for (const x of SOUNDS) {
      expect(typeof s.loops[x.id]).toBe('function');
      expect(typeof s.hits[x.id]).toBe('function');
      expect(s.names[x.id].length).toBeGreaterThan(1);
    }
    expect(new Set(SOUNDS.map((x) => s.names[x.id])).size).toBe(20); // names differ within a style
  }
});

test('every style has 4 chords of 3 notes and 4 roots, and a tempo within TEMPO', () => {
  for (const id of STYLE_IDS) {
    const s = styleOf(id);
    expect(s.chords).toHaveLength(4);
    for (const c of s.chords) expect(c).toHaveLength(3);
    expect(s.roots).toHaveLength(4);
    expect(s.tempo).toBeGreaterThanOrEqual(TEMPO.min);
    expect(s.tempo).toBeLessThanOrEqual(TEMPO.max);
    expect(s.tint).toMatch(/^#[0-9a-f]{6}$/);
  }
});

test("soundName gives the style's names: Dusk keeps today's", () => {
  expect(soundName('dusk', 'b1')).toBe('Thump');
  expect(soundName('dusk', 'v5')).toBe('Choir');
  expect(styleOf('dusk').tempo).toBe(100);
});

test('each style makes its own sounds: no loop or hit is borrowed from another style', () => {
  for (const a of STYLE_IDS)
    for (const b of STYLE_IDS)
      if (a !== b)
        for (const x of SOUNDS) {
          expect(styleOf(a).loops[x.id], `${a} ${b} ${x.id}`).not.toBe(styleOf(b).loops[x.id]);
          expect(styleOf(a).hits[x.id], `${a} ${b} ${x.id} hit`).not.toBe(styleOf(b).hits[x.id]);
        }
});

test('every style has a chorus of 4 chords of 3 notes and 4 roots, different from its verse', () => {
  for (const id of STYLE_IDS) {
    const s = styleOf(id);
    expect(s.chorus.chords, id).toHaveLength(4);
    for (const c of s.chorus.chords) expect(c).toHaveLength(3);
    expect(s.chorus.roots, id).toHaveLength(4);
    expect(s.chorus.chords, id).not.toEqual(s.chords);
  }
});

test('chorus tunes are Voices only, and the fixed melodies have one', () => {
  const need = { dusk: ['v1', 'v3', 'v4'], lofi: ['v1', 'v4'], funk: ['v4'], chip: ['v1', 'v4', 'v5'] };
  for (const id of STYLE_IDS) {
    const tunes = Object.keys(styleOf(id).chorus.loops);
    for (const k of tunes) expect(k[0], `${id} ${k}`).toBe('v');
    expect(tunes, id).toEqual(expect.arrayContaining(need[id]));
  }
});
