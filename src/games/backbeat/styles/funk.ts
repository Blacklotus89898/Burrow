import { chordAt, every, hiss, hz, kick, type Kit, lead, lowpass, sing, tone } from '../kit.ts';
import type { Style } from './index.ts';

/** Funk: tight and busy, E9 E9 A9 E9 (3rd, 7th and 9th of each), syncopated 16ths. */

const at = (k: Kit, s: number) => s * k.step;

/** A snappy kick: shorter than Dusk's. */
const punch = (k: Kit, t: number, peak: number) => {
  kick(k, t, peak);
  hiss(k, t, peak * 0.3, 0.01, 'highpass', 2500);
};
/** A tight snare: a noise crack and a short body. */
const crack = (k: Kit, t: number, peak: number) => {
  hiss(k, t, peak, 0.11, 'bandpass', 1800, 0.9);
  tone(k, 'triangle', 190, t, peak * 0.5, 0.001, 0, 0.06);
};
/** A slap bass note: a bright, fast attack that closes quickly. */
const slap = (k: Kit, n: number, t: number, peak: number, len: number) => {
  const f = k.ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 4;
  f.frequency.setValueAtTime(2400, t);
  f.frequency.exponentialRampToValueAtTime(350, t + 0.08);
  f.connect(k.out);
  tone(k, 'sawtooth', hz(n), t, peak, 0.002, len, 0.06, f);
  hiss(k, t, peak * 0.25, 0.015, 'highpass', 3000); // the thumb
};
/** A brass-like note: two detuned saws through a filter that opens, then settles. */
const brass = (k: Kit, n: number, t: number, peak: number, len: number) => {
  const f = k.ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.Q.value = 2;
  f.frequency.setValueAtTime(500, t);
  f.frequency.linearRampToValueAtTime(3200, t + 0.04);
  f.frequency.exponentialRampToValueAtTime(1200, t + 0.04 + len);
  f.connect(k.out);
  for (const d of [-8, 8]) tone(k, 'sawtooth', hz(n), t, peak, 0.02, len, 0.08, f, d);
};
/** A clavinet-like pluck: a thin square, short and bright. */
const clav = (k: Kit, n: number, t: number, peak: number) => tone(k, 'square', hz(n), t, peak, 0.001, 0.02, 0.08, lowpass(k, 2600, 3));
/** A shout: a breath, then a short sung vowel that falls a little. */
const shout = (k: Kit, n: number, t: number, vowel: string, peak: number, len = 0.16) => {
  hiss(k, t, peak * 0.15, 0.05, 'bandpass', 1800, 1);
  sing(k, n, t + 0.02, len, vowel, peak);
};

/** The soul line, as a maker: the verse and the chorus each give their own notes. */
const soul = (notes: number[][]) => (k: Kit) => notes.forEach(([s, n, l]) => sing(k, n, at(k, s), l * k.step, 'eh', 0.85));

const loops: Style['loops'] = {
  b1: (k) => [0, 3, 10, 16, 19, 22, 26].forEach((s) => punch(k, at(k, s), s % 16 === 0 ? 0.62 : 0.48)),
  b2: (k) => [4, 12, 20, 28].forEach((s) => crack(k, at(k, s), 0.5)),
  b3: (k) => every(1).forEach((s) => hiss(k, at(k, s), s % 4 === 2 ? 0.16 : s % 2 ? 0.06 : 0.1, s % 8 === 6 ? 0.12 : 0.03, 'highpass', 7000)),
  b4: (k) => [7, 9, 15, 23, 25, 30].forEach((s) => crack(k, at(k, s), 0.24)),
  b5: (k) => [0, 3, 6, 10, 16, 19, 22, 26].forEach((s) => [560, 845].forEach((f) => tone(k, 'square', f, at(k, s), 0.11, 0.001, 0, 0.12, lowpass(k, 3000)))),
  l1: (k) => [0, 3, 6, 10, 16, 19, 22, 26].forEach((s) => slap(k, k.roots[chordAt(s)], at(k, s), 0.36, 0.06)),
  l2: (k) =>
    [0, 2, 4, 7, 8, 11, 14, 16, 18, 20, 23, 24, 27, 30].forEach((s, i) => slap(k, k.roots[chordAt(s)] + (i % 2 ? 12 : 0), at(k, s), i % 2 ? 0.3 : 0.36, 0.03)),
  l3: (k) =>
    [0, 3, 5, 6, 8, 11, 13, 14, 16, 19, 21, 22, 24, 27, 29, 30].forEach((s, i) => slap(k, k.roots[chordAt(s)] + [0, 7, 10, 12][i % 4], at(k, s), 0.33, 0.04)),
  l4: (k) =>
    [0, 6, 10, 16, 22, 26].forEach((s) => {
      const t = at(k, s);
      const f = k.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 8;
      f.frequency.setValueAtTime(250, t);
      f.frequency.exponentialRampToValueAtTime(1600, t + 0.1);
      f.frequency.exponentialRampToValueAtTime(300, t + 0.3);
      f.connect(k.out);
      tone(k, 'sawtooth', hz(k.roots[chordAt(s)]), t, 0.32, 0.005, 0.18, 0.1, f);
    }),
  l5: (k) => [0, 10, 16, 26].forEach((s) => tone(k, 'sine', hz(k.roots[chordAt(s)]), at(k, s), 0.55, 0.005, 3 * k.step, 0.08)),
  c1: (k) => [2, 7, 18, 23, 26].forEach((s) => k.chords[chordAt(s)].forEach((n) => brass(k, n, at(k, s), 0.05, 0.05))),
  c2: (k) =>
    every(1).forEach((s) => {
      if (s % 4 === 2) k.chords[chordAt(s)].forEach((n) => clav(k, n + 12, at(k, s), 0.06));
      else hiss(k, at(k, s), 0.12, 0.02, 'bandpass', 2200, 4); // muted scratch
    }),
  c3: (k) =>
    [0, 16].forEach((s) =>
      k.chords[chordAt(s)].forEach((n) => {
        brass(k, n, at(k, s), 0.04, 5 * k.step);
        brass(k, n, at(k, s + 10), 0.05, 0.06);
      }),
    ),
  c4: (k) => [0, 3, 6, 8, 11, 14, 16, 19, 22, 24, 27, 30].forEach((s, i) => clav(k, k.chords[chordAt(s)][i % 3], at(k, s), 0.14)),
  c5: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      k.chords[chordAt(s)].forEach((n) => {
        const t = at(k, s);
        const f = k.ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(300, t);
        f.frequency.exponentialRampToValueAtTime(2500, t + 7 * k.step);
        f.connect(k.out);
        tone(k, 'sawtooth', hz(n), t, 0.08, 6 * k.step, k.step, 0.05, f);
      }),
    ),
  v1: (k) => [6, 22].forEach((s) => shout(k, k.chords[chordAt(s)][0] + 12, at(k, s), 'ah', 1.1)),
  v2: (k) => [3, 11, 19, 27].forEach((s) => shout(k, k.roots[chordAt(s)] + 24, at(k, s), 'oo', 1.1, 0.12)),
  v3: (k) =>
    [14, 30].forEach((s) => {
      const t = at(k, s);
      shout(k, k.chords[chordAt(s)][2] + 12, t, 'oo', 1.0, 0.3);
    }),
  v4: soul([
    [0, 68, 3],
    [4, 71, 2],
    [7, 73, 5],
    [16, 73, 3],
    [20, 71, 2],
    [23, 68, 5],
  ]),
  v5: (k) => [0, 8, 16, 24].forEach((s) => k.chords[chordAt(s)].forEach((n) => sing(k, n + 12, at(k, s), 2 * k.step, 'ah', 0.3))),
};

/** One note of each sound's character, for Hit mode. chord: 0..3 (E9 E9 A9 E9). */
const hits: Style['hits'] = {
  b1: (k) => punch(k, 0, 0.62),
  b2: (k) => crack(k, 0, 0.5),
  b3: (k) => hiss(k, 0, 0.16, 0.12, 'highpass', 7000),
  b4: (k) => crack(k, 0, 0.26),
  b5: (k) => [560, 845].forEach((f) => tone(k, 'square', f, 0, 0.11, 0.001, 0, 0.14, lowpass(k, 3000))),
  l1: (k, c) => slap(k, k.roots[c], 0, 0.36, 0.08),
  l2: (k, c) => slap(k, k.roots[c] + 12, 0, 0.36, 0.05),
  l3: (k, c) => slap(k, k.roots[c] + 7, 0, 0.33, 0.06),
  l4: (k, c) => {
    const f = k.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 8;
    f.frequency.setValueAtTime(250, 0);
    f.frequency.exponentialRampToValueAtTime(1600, 0.1);
    f.frequency.exponentialRampToValueAtTime(300, 0.3);
    f.connect(k.out);
    tone(k, 'sawtooth', hz(k.roots[c]), 0, 0.32, 0.005, 0.18, 0.1, f);
  },
  l5: (k, c) => tone(k, 'sine', hz(k.roots[c]), 0, 0.55, 0.005, 0.2, 0.1),
  c1: (k, c) => k.chords[c].forEach((n) => brass(k, n, 0, 0.05, 0.06)),
  c2: (k, c) => k.chords[c].forEach((n) => clav(k, n + 12, 0, 0.07)),
  c3: (k, c) => k.chords[c].forEach((n) => brass(k, n, 0, 0.04, 0.3)),
  c4: (k, c) => k.chords[c].forEach((n, i) => clav(k, n, i * 0.04, 0.14)),
  c5: (k, c) => k.chords[c].forEach((n) => brass(k, n + 12, 0, 0.03, 0.25)),
  v1: (k, c) => shout(k, k.chords[c][0] + 12, 0, 'ah', 1.1),
  v2: (k, c) => shout(k, k.roots[c] + 24, 0, 'oo', 1.1, 0.12),
  v3: (k, c) => shout(k, k.chords[c][2] + 12, 0, 'oo', 1.0, 0.3),
  v4: (k, c) => sing(k, k.chords[c][0] + 12, 0, 0.3, 'eh', 0.85),
  v5: (k, c) => k.chords[c].forEach((n) => sing(k, n + 12, 0, 0.3, 'ah', 0.3)),
};

const E9 = [56, 62, 66]; // G# D F#
const A9 = [61, 67, 71]; // C# G B
const B9 = [63, 69, 73]; // D# A C#

/** The combos' bonus voice: chord tones, so one tune fits the verse and the chorus. */
const blare = (notes: number[][]) => lead(notes, (k, n, at, len) => brass(k, n, at, 0.12, len));

export const funk: Style = {
  id: 'funk',
  name: 'Funk',
  tempo: 104,
  tint: '#40203a',
  chords: [E9, E9, A9, E9],
  roots: [40, 40, 45, 40],
  chorus: {
    chords: [A9, A9, B9, E9],
    roots: [45, 45, 47, 40],
    loops: {
      v4: soul([
        [0, 73, 3],
        [4, 76, 2],
        [7, 79, 5],
        [16, 75, 3],
        [20, 73, 2],
        [23, 71, 5],
      ]),
    },
  },
  names: {
    b1: 'Stomp',
    b2: 'Crack',
    b3: 'Sizzle',
    b4: 'Ghost',
    b5: 'Clank',
    l1: 'Slap',
    l2: 'Pop',
    l3: 'Strut',
    l4: 'Wah',
    l5: 'Deep',
    c1: 'Stab',
    c2: 'Scratch',
    c3: 'Horns',
    c4: 'Clav',
    c5: 'Rise',
    v1: 'Hah',
    v2: 'Uh',
    v3: 'Woo',
    v4: 'Soul',
    v5: 'Gospel',
  },
  loops,
  hits,
  combos: [
    { id: 'funk-1', name: 'Block Party', hint: 'A stomp, the slap bass, the horns and a woo', sounds: ['b1', 'l1', 'c3', 'v3'], bonus: blare([[0, 3, 1], [2, 3, 1], [3, 4, 2], [6, 3, 1], [10, 2, 2], [12, 3, 1], [16, 4, 1], [18, 4, 1], [19, 5, 2], [22, 4, 1], [26, 3, 4]]) },
    { id: 'funk-2', name: 'Heat Wave', hint: 'The wah bass, the clav and some soul', sounds: ['l4', 'c4', 'v4'], bonus: blare([[0, 2, 3], [4, 3, 2], [7, 4, 3], [12, 3, 2], [16, 2, 3], [20, 4, 2], [23, 5, 3], [28, 4, 2]]) },
    { id: 'funk-3', name: 'Sunday Best', hint: 'A crack on the snare, a rising chord and the gospel singers', sounds: ['b2', 'c5', 'v5'], bonus: blare([[0, 1, 4], [4, 2, 4], [8, 3, 4], [12, 4, 4], [16, 5, 8], [24, 4, 8]]) },
  ],
};
