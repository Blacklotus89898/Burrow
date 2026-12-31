import { describe, expect, test } from 'vitest';
import { comboById, COMBOS, near, playing, rings, warmth } from '../src/games/backbeat/combos.ts';
import { soundById } from '../src/games/backbeat/sounds.ts';
import { apply, newStage, type Stage } from '../src/games/backbeat/stage.ts';
import { STYLE_IDS } from '../src/games/backbeat/styles/index.ts';

/** A playing stage in a style with these sounds on characters 0, 1, 2… */
function band(style: string, sounds: string[]): Stage {
  const s = newStage();
  apply(s, { t: 'style', style });
  sounds.forEach((sound, slot) => apply(s, { t: 'put', slot, sound }));
  s.playing = true;
  return s;
}

describe('the combos', () => {
  test('there are 12 combos, 3 per style, ids dusk-1..chip-3', () => {
    expect(COMBOS.map((c) => c.id)).toEqual(STYLE_IDS.flatMap((s) => [1, 2, 3].map((n) => `${s}-${n}`)));
    for (const c of COMBOS) expect(c.id.startsWith(c.style + '-')).toBe(true);
    expect(comboById('funk-2')?.style).toBe('funk');
    expect(comboById('nope')).toBeUndefined();
  });

  test('every combo has 3 or 4 sounds of at least 2 roles, an original name and a hint', () => {
    for (const c of COMBOS) {
      expect(c.sounds.length, c.id).toBeGreaterThanOrEqual(3);
      expect(c.sounds.length, c.id).toBeLessThanOrEqual(4);
      expect(new Set(c.sounds).size, c.id).toBe(c.sounds.length);
      expect(new Set(c.sounds.map((s) => soundById(s)!.role)).size, c.id).toBeGreaterThanOrEqual(2);
      expect(c.name.length, c.id).toBeGreaterThan(2);
      expect(c.hint.length, c.id).toBeGreaterThan(10);
    }
    expect(new Set(COMBOS.map((c) => c.name)).size).toBe(12);
  });

  test('no two combos in a style share the same set', () => {
    for (const style of STYLE_IDS) {
      const sets = COMBOS.filter((c) => c.style === style).map((c) => [...c.sounds].sort().join(','));
      expect(new Set(sets).size).toBe(3);
    }
  });
});

describe('playing', () => {
  const c = () => comboById('dusk-1')!;

  test('a combo plays when all its sounds are on, unmuted Loop characters while the band plays', () => {
    expect(playing(band('dusk', c().sounds), true)).toContain('dusk-1');
    const muted = band('dusk', c().sounds);
    apply(muted, { t: 'mute', slot: 0 });
    expect(playing(muted, true)).not.toContain('dusk-1');
    const off = band('dusk', c().sounds);
    apply(off, { t: 'toggle', slot: 1 });
    expect(playing(off, true)).not.toContain('dusk-1');
    const hit = band('dusk', c().sounds);
    apply(hit, { t: 'mode', slot: 2, mode: 'hit' });
    expect(playing(hit, true)).not.toContain('dusk-1');
    const stopped = band('dusk', c().sounds);
    stopped.playing = false;
    expect(playing(stopped, true)).toEqual([]);
    expect(playing(band('lofi', c().sounds), true)).not.toContain('dusk-1');
    const extra = band('dusk', ['c5', ...c().sounds.filter((x) => x !== 'c5')]);
    apply(extra, { t: 'move', slot: 1, x: 90, y: 90 });
    expect(playing(extra, true)).toContain('dusk-1');
  });

  test('Solo counts in a private stage but not in the shared band', () => {
    const s = band('dusk', [...c().sounds, 'c5']);
    apply(s, { t: 'solo', slot: c().sounds.length });
    expect(playing(s, false)).not.toContain('dusk-1');
    expect(playing(s, true)).toContain('dusk-1');
  });

  test('moving a sound to another character keeps the combo playing', () => {
    const s = band('dusk', c().sounds);
    apply(s, { t: 'put', slot: 7, sound: c().sounds[0] });
    expect(s.slots[0].sound).toBeNull();
    expect(playing(s, true)).toContain('dusk-1');
  });
});

describe('near: one sound short of an unfound combo', () => {
  const two = () => {
    const s = newStage();
    apply(s, { t: 'put', slot: 0, sound: 'b1' });
    apply(s, { t: 'put', slot: 1, sound: 'l3' }); // dusk-1 is b1 l3 v4
    return s;
  };
  test('all but one sound playing is near', () => {
    expect(near(two(), true, new Set())).toBe(true);
  });
  test('a muted one does not count', () => {
    const s = two();
    apply(s, { t: 'mute', slot: 1 });
    expect(near(s, true, new Set())).toBe(false);
  });
  test('a found combo is not near', () => {
    expect(near(two(), true, new Set(['dusk-1']))).toBe(false);
  });
  test('the whole combo playing is not near', () => {
    const s = two();
    apply(s, { t: 'put', slot: 2, sound: 'v4' });
    expect(near(s, true, new Set(['dusk-1']))).toBe(false);
    expect(near(s, true, new Set())).toBe(false);
  });
  test('two short of a 4-sound combo is not near', () => {
    const s = newStage();
    apply(s, { t: 'put', slot: 0, sound: 'c2' });
    apply(s, { t: 'put', slot: 1, sound: 'l1' }); // dusk-2 is c2 l1 v1 v5
    expect(near(s, true, new Set())).toBe(false);
  });
  test('only the stage style counts', () => {
    const s = two();
    s.style = 'lofi';
    expect(near(s, true, new Set())).toBe(false);
  });
});

describe('warmth: how close the stage is to an unfound combo', () => {
  const put = (sounds: string[]) => {
    const s = newStage();
    sounds.forEach((sound, slot) => apply(s, { t: 'put', slot, sound }));
    return s;
  };
  test('nothing playing is cold', () => {
    expect(warmth(newStage(), true, new Set())).toEqual({ have: 0, of: 0, combo: null, slots: [] });
  });
  test('two of Night Shift: 2 of 3, and the characters playing them', () => {
    expect(warmth(put(['b1', 'l3']), true, new Set())).toEqual({ have: 2, of: 3, combo: 'dusk-1', slots: [0, 1] });
  });
  test('the closest combo wins: fewest sounds missing', () => {
    const w = warmth(put(['c2', 'b1', 'l3']), true, new Set());
    expect(w.combo).toBe('dusk-1');
    expect(w.slots).toEqual([1, 2]);
  });
  test('a found combo does not warm', () => {
    expect(warmth(put(['b1', 'l3']), true, new Set(['dusk-1'])).combo).not.toBe('dusk-1');
  });
  test('a muted sound does not count', () => {
    const s = put(['b1', 'l3']);
    apply(s, { t: 'mute', slot: 1 });
    const w = warmth(s, true, new Set());
    expect(w.slots).not.toContain(1);
    expect(w.have).toBe(1);
  });
  test('the whole combo playing is full', () => {
    expect(warmth(put(['b1', 'l3', 'v4']), true, new Set())).toMatchObject({ have: 3, of: 3, combo: 'dusk-1' });
  });
  test('another style is cold', () => {
    const s = put(['b1', 'l3']);
    s.style = 'chip';
    expect(warmth(s, true, new Set()).combo?.startsWith('chip') ?? true).toBe(true);
  });
});

describe('rings: how much of an unfound combo each character helps play', () => {
  const put = (sounds: string[]) => {
    const s = newStage();
    sounds.forEach((sound, slot) => apply(s, { t: 'put', slot, sound }));
    return s;
  };
  test('an empty or silent character has no ring', () => {
    expect(rings(newStage(), true, new Set()).every((x) => x === null)).toBe(true);
  });
  test('two of Night Shift: both rings at 2 of 3', () => {
    const r = rings(put(['b1', 'l3']), true, new Set());
    expect(r[0]).toBeCloseTo(2 / 3);
    expect(r[1]).toBeCloseTo(2 / 3);
    expect(r[2]).toBeNull();
  });
  test('a sound in no unfound combo of the style rings empty', () => {
    const s = put(['b1', 'l3']);
    expect(rings(s, true, new Set(['dusk-1']))[1]).toBe(0); // l3 is only in Night Shift
  });
  test('a muted character has no ring', () => {
    const s = put(['b1', 'l3']);
    apply(s, { t: 'mute', slot: 1 });
    expect(rings(s, true, new Set())[1]).toBeNull();
  });
  test('the best combo a sound belongs to sets its ring', () => {
    const r = rings(put(['b1', 'l3', 'v4']), true, new Set());
    expect(r.slice(0, 3)).toEqual([1, 1, 1]);
  });
});
