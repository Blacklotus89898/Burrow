import { chordAt, env, every, hiss, hz, type Kit, lead, tone } from '../kit.ts';
import type { Style } from './index.ts';

/** Chip: bright and quick, C G Am F, made of pulse waves and noise like an old game console. */

const at = (k: Kit, s: number) => s * k.step;

/** Pulse waves by duty (0.125, 0.25, 0.5), made once per render. */
const waves = new WeakMap<BaseAudioContext, Map<number, PeriodicWave>>();
function wave(k: Kit, duty: number): PeriodicWave {
  let m = waves.get(k.ctx);
  if (!m) waves.set(k.ctx, (m = new Map()));
  let w = m.get(duty);
  if (!w) {
    const n = 48;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let i = 1; i < n; i++) real[i] = (2 / (i * Math.PI)) * Math.sin(i * Math.PI * duty);
    w = k.ctx.createPeriodicWave(real, imag);
    m.set(duty, w);
  }
  return w;
}

type Pulse = { duty?: number; a?: number; h?: number; r?: number; slide?: number; vibrato?: number };
/** One pulse-wave note. slide: semitones it starts away from the note; vibrato: depth in cents. */
function pulse(k: Kit, n: number, t: number, peak: number, { duty = 0.5, a = 0.002, h = 0, r = 0.08, slide = 0, vibrato = 0 }: Pulse = {}): void {
  const o = k.ctx.createOscillator();
  o.setPeriodicWave(wave(k, duty));
  o.frequency.setValueAtTime(hz(n + slide), t);
  if (slide) o.frequency.exponentialRampToValueAtTime(hz(n), t + 0.05);
  const end = t + a + h + r + 0.01;
  if (vibrato) {
    const lfo = k.ctx.createOscillator();
    lfo.frequency.value = 6;
    const depth = k.ctx.createGain();
    depth.gain.value = vibrato;
    lfo.connect(depth).connect(o.detune);
    lfo.start(t + 0.08);
    lfo.stop(end);
  }
  o.connect(env(k, t, peak, a, h, r)).connect(k.out);
  o.start(t);
  o.stop(end);
}
/** A triangle-channel note: the console's bass, a stepped triangle. */
const tri = (k: Kit, n: number, t: number, peak: number, h: number) => tone(k, 'triangle', hz(n), t, peak * 1.3, 0.002, h, 0.03);
/** A drum on the noise channel, with a falling pitch blip for weight. */
function thud(k: Kit, t: number, peak: number): void {
  const o = k.ctx.createOscillator();
  o.setPeriodicWave(wave(k, 0.5));
  o.frequency.setValueAtTime(220, t);
  o.frequency.exponentialRampToValueAtTime(45, t + 0.08);
  o.connect(env(k, t, peak, 0.001, 0.01, 0.1)).connect(k.out);
  o.start(t);
  o.stop(t + 0.15);
  hiss(k, t, peak * 0.3, 0.03, 'lowpass', 1500);
}
const snare = (k: Kit, t: number, peak: number) => hiss(k, t, peak, 0.12, 'highpass', 1200);

/** The set tunes, as makers: the verse and the chorus each give their own notes. */
const bleep = (notes: number[][]) => (k: Kit) => notes.forEach(([s, n, l]) => pulse(k, n, at(k, s), 0.22, { duty: 0.5, h: (l - 0.5) * k.step, r: 0.04, vibrato: 12 }));
const hero = (notes: number[][]) => (k: Kit) => notes.forEach(([s, n, l]) => pulse(k, n, at(k, s), 0.22, { duty: 0.25, a: 0.01, h: (l - 1) * k.step, r: 0.1, slide: -1, vibrato: 20 }));
const echo = (notes: number[][]) => (k: Kit) => notes.forEach(([s, n]) => [0, 3, 6].forEach((e, i) => pulse(k, n, at(k, s + e), 0.2 * 0.5 ** i, { duty: 0.5, h: k.step, r: 0.03 })));

const loops: Style['loops'] = {
  b1: (k) => [0, 6, 8, 16, 22, 24, 28].forEach((s) => thud(k, at(k, s), 0.5)),
  b2: (k) => [4, 12, 20, 28].forEach((s) => snare(k, at(k, s), 0.3)),
  b3: (k) => every(2).forEach((s) => hiss(k, at(k, s), s % 4 ? 0.1 : 0.17, 0.025, 'highpass', 8000)),
  b4: (k) => [3, 11, 14, 19, 27, 30].forEach((s) => hiss(k, at(k, s), 0.45, 0.04, 'bandpass', 3500, 2.5)),
  b5: (k) =>
    [14, 30].forEach((s) => {
      pulse(k, 83, at(k, s), 0.2, { duty: 0.25, r: 0.04 });
      pulse(k, 88, at(k, s) + 0.06, 0.2, { duty: 0.25, r: 0.25 });
    }),
  l1: (k) => every(2).forEach((s) => tri(k, k.roots[chordAt(s)], at(k, s), 0.4, 1.2 * k.step)),
  l2: (k) => every(2).forEach((s, i) => tri(k, k.roots[chordAt(s)] + (i % 2 ? 12 : 0), at(k, s), 0.4, 0.8 * k.step)),
  l3: (k) => every(2).forEach((s, i) => tri(k, k.roots[chordAt(s)] + [0, 7, 12, 7][i % 4], at(k, s), 0.38, 0.9 * k.step)),
  l4: (k) => [0, 3, 6, 8, 11, 14, 16, 19, 22, 24, 27, 30].forEach((s) => pulse(k, k.roots[chordAt(s)], at(k, s), 0.3, { duty: 0.125, h: 1.5 * k.step, r: 0.04 })),
  l5: (k) => [0, 8, 16, 24].forEach((s) => pulse(k, k.roots[chordAt(s)] - 12, at(k, s), 0.4, { duty: 0.5, h: 6 * k.step, r: 0.1, vibrato: 15 })),
  c1: (k) => every(1).forEach((s) => pulse(k, k.chords[chordAt(s)][s % 3] + 12, at(k, s), 0.14, { duty: 0.25, h: 0.6 * k.step, r: 0.02 })),
  c2: (k) => every(4, 2).forEach((s, i) => pulse(k, k.chords[chordAt(s)][i % 3] + 24, at(k, s), 0.14, { duty: 0.125, r: 0.3 })),
  c3: (k) => [0, 8, 16, 24].forEach((s) => k.chords[chordAt(s)].forEach((n) => pulse(k, n, at(k, s), 0.07, { duty: 0.5, a: 0.05, h: 6 * k.step, r: 0.15, vibrato: 8 }))),
  c4: (k) => every(1).forEach((s) => pulse(k, k.chords[chordAt(s)][[0, 1, 2, 1][s % 4]] + 12, at(k, s), 0.11, { duty: 0.125, h: 0.4 * k.step, r: 0.03 })),
  c5: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      k.chords[chordAt(s)].forEach((n, i) => pulse(k, n + 12, at(k, s) + i * 0.02, 0.07, { duty: 0.25, a: 0.01, h: 2 * k.step, r: 0.3, slide: -2 })),
    ),
  // The "voices": bleepy leads.
  v1: bleep([
    [0, 76, 2],
    [2, 79, 2],
    [4, 84, 4],
    [10, 83, 2],
    [12, 79, 4],
    [16, 81, 2],
    [18, 84, 2],
    [20, 81, 4],
    [24, 77, 2],
    [26, 79, 6],
  ]),
  v2: (k) => [6, 14, 22, 30].forEach((s) => pulse(k, k.chords[chordAt(s)][0] + 12, at(k, s), 0.24, { duty: 0.25, h: k.step, r: 0.05, slide: 5 })),
  v3: (k) => [2, 10, 18, 26].forEach((s) => [0, 0.04, 0.08].forEach((d, i) => pulse(k, k.chords[chordAt(s)][i] + 24, at(k, s) + d, 0.18, { duty: 0.125, r: 0.04 }))),
  v4: hero([
    [0, 72, 6],
    [6, 74, 2],
    [8, 71, 8],
    [16, 72, 4],
    [20, 76, 4],
    [24, 77, 8],
  ]),
  v5: echo([
    [0, 79],
    [4, 76],
    [8, 79],
    [12, 74],
    [16, 76],
    [20, 72],
    [24, 77],
    [28, 72],
  ]),
};

/** One note of each sound's character, for Hit mode. chord: 0..3 (C G Am F). */
const hits: Style['hits'] = {
  b1: (k) => thud(k, 0, 0.5),
  b2: (k) => snare(k, 0, 0.3),
  b3: (k) => hiss(k, 0, 0.17, 0.05, 'highpass', 8000),
  b4: (k) => hiss(k, 0, 0.45, 0.05, 'bandpass', 3500, 2.5),
  b5: (k) => {
    pulse(k, 83, 0, 0.2, { duty: 0.25, r: 0.04 });
    pulse(k, 88, 0.06, 0.2, { duty: 0.25, r: 0.25 });
  },
  l1: (k, c) => tri(k, k.roots[c], 0, 0.4, 0.15),
  l2: (k, c) => tri(k, k.roots[c] + 12, 0, 0.4, 0.1),
  l3: (k, c) => [0, 7, 12].forEach((d, i) => tri(k, k.roots[c] + d, i * 0.06, 0.38, 0.04)),
  l4: (k, c) => pulse(k, k.roots[c], 0, 0.3, { duty: 0.125, h: 0.15, r: 0.04 }),
  l5: (k, c) => pulse(k, k.roots[c] - 12, 0, 0.4, { duty: 0.5, h: 0.3, r: 0.1, vibrato: 15 }),
  c1: (k, c) => [0, 1, 2, 0, 1, 2].forEach((i, j) => pulse(k, k.chords[c][i] + 12, j * 0.05, 0.14, { duty: 0.25, h: 0.03, r: 0.02 })),
  c2: (k, c) => pulse(k, k.chords[c][2] + 24, 0, 0.14, { duty: 0.125, r: 0.35 }),
  c3: (k, c) => k.chords[c].forEach((n) => pulse(k, n, 0, 0.07, { duty: 0.5, a: 0.03, h: 0.3, r: 0.15, vibrato: 8 })),
  c4: (k, c) => [0, 1, 2, 1].forEach((i, j) => pulse(k, k.chords[c][i] + 12, j * 0.04, 0.11, { duty: 0.125, h: 0.02, r: 0.03 })),
  c5: (k, c) => k.chords[c].forEach((n, i) => pulse(k, n + 12, i * 0.02, 0.07, { duty: 0.25, a: 0.01, h: 0.15, r: 0.3, slide: -2 })),
  v1: (k, c) => pulse(k, k.chords[c][2] + 12, 0, 0.22, { duty: 0.5, h: 0.15, r: 0.04, vibrato: 12 }),
  v2: (k, c) => pulse(k, k.chords[c][0] + 12, 0, 0.24, { duty: 0.25, h: 0.1, r: 0.05, slide: 5 }),
  v3: (k, c) => [0, 0.04, 0.08].forEach((d, i) => pulse(k, k.chords[c][i] + 24, d, 0.18, { duty: 0.125, r: 0.04 })),
  v4: (k, c) => pulse(k, k.chords[c][0] + 12, 0, 0.22, { duty: 0.25, a: 0.01, h: 0.3, r: 0.1, slide: -1, vibrato: 20 }),
  v5: (k, c) => [0, 0.14, 0.28].forEach((t, i) => pulse(k, k.chords[c][1] + 12, t, 0.2 * 0.5 ** i, { duty: 0.5, h: 0.06, r: 0.03 })),
};

/** The combos' bonus voice: chord tones, so one tune fits the verse and the chorus. */
const quest = (notes: number[][]) => lead(notes, (k, n, at, len) => pulse(k, n, at, 0.28, { duty: 0.25, h: len * 0.8, r: 0.05, vibrato: len > 0.3 ? 0.2 : 0 }), 0);

export const chip: Style = {
  id: 'chip',
  name: 'Chip',
  tempo: 128,
  tint: '#1f2a4a',
  chords: [
    [60, 64, 67], // C: C E G
    [59, 62, 67], // G: B D G
    [57, 60, 64], // Am: A C E
    [57, 60, 65], // F: A C F
  ],
  roots: [36, 43, 45, 41],
  chorus: {
    chords: [
      [57, 60, 65], // F: A C F
      [59, 62, 67], // G: B D G
      [56, 59, 64], // E: G# B E
      [57, 60, 64], // Am: A C E
    ],
    roots: [41, 43, 40, 45],
    loops: {
      v1: bleep([
        [0, 77, 2],
        [2, 81, 2],
        [4, 84, 4],
        [10, 83, 2],
        [12, 79, 4],
        [16, 80, 2],
        [18, 83, 2],
        [20, 88, 4],
        [24, 84, 2],
        [26, 81, 6],
      ]),
      v4: hero([
        [0, 72, 6],
        [6, 74, 2],
        [8, 74, 8],
        [16, 71, 4],
        [20, 76, 4],
        [24, 72, 8],
      ]),
      v5: echo([
        [0, 77],
        [4, 72],
        [8, 79],
        [12, 74],
        [16, 76],
        [20, 80],
        [24, 81],
        [28, 76],
      ]),
    },
  },
  names: {
    b1: 'Bonk',
    b2: 'Zap',
    b3: 'Fizz',
    b4: 'Snip',
    b5: 'Coin',
    l1: 'Byte',
    l2: 'Hop',
    l3: 'Climb',
    l4: 'Buzz',
    l5: 'Rumble',
    c1: 'Arp',
    c2: 'Twinkle',
    c3: 'Hover',
    c4: 'Ripple',
    c5: 'Glide',
    v1: 'Bleep',
    v2: 'Bloop',
    v3: 'Chirp',
    v4: 'Hero',
    v5: 'Echo',
  },
  loops,
  hits,
  combos: [
    { id: 'chip-1', name: 'Boss Room', hint: "The hero's tune over the rumbling bass and a bonk", sounds: ['b1', 'l5', 'v4'], bonus: quest([[0, 3, 2], [2, 3, 2], [4, 4, 2], [6, 5, 2], [8, 6, 4], [12, 5, 4], [16, 4, 2], [18, 4, 2], [20, 5, 2], [22, 4, 2], [24, 3, 8]]) },
    { id: 'chip-2', name: 'Coin Rush', hint: 'Coins, the arpeggio and a hopping bass', sounds: ['b5', 'c1', 'l2'], bonus: quest([[0, 3, 1], [1, 4, 1], [2, 5, 1], [3, 6, 3], [8, 5, 1], [9, 6, 1], [10, 7, 1], [11, 8, 3], [16, 3, 1], [17, 4, 1], [18, 5, 1], [19, 6, 3], [24, 6, 8]]) },
    { id: 'chip-3', name: 'Star Field', hint: 'Two twinkly chords and an echo', sounds: ['c2', 'c3', 'v5'], bonus: quest([[0, 5, 4], [4, 4, 4], [8, 3, 8], [16, 4, 4], [20, 5, 4], [24, 6, 8]]) },
  ],
};
