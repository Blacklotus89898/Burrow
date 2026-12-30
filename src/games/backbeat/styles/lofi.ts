import {
  chordAt,
  every,
  hiss,
  hz,
  kick,
  type Kit,
  lowpass,
  sing,
  tone,
  lead,
} from "../kit.ts";
import type { Style } from "./index.ts";

/** Lo-fi: slow and warm, over Dm7 G7 Cmaj7 Am7 (3 notes each, no 5th), with a lazy swing. */

/** Every second 16th comes late by a third of a step. */
const swing = (k: Kit, s: number) => s * k.step + (s % 2 ? k.step / 3 : 0);
/** Crackle: a few tiny clicks per bar, in new places on every render. */
const crackle = (k: Kit, from: number, to: number, n: number) => {
  for (let i = 0; i < n; i++)
    hiss(
      k,
      from + Math.random() * (to - from),
      0.1 + Math.random() * 0.3,
      0.004,
      "highpass",
      3000,
    );
};
/** A soft electric-piano note: a sine body with a faint bell an octave up. */
const keys = (k: Kit, n: number, at: number, peak: number, hold: number) => {
  tone(k, "sine", hz(n), at, peak, 0.005, hold, 0.5);
  tone(k, "sine", hz(n + 12), at, peak * 0.25, 0.002, 0, 0.35);
};

/** The set tunes, as makers: the verse and the chorus each give their own notes. */
const doo =
  (notes: number[][]) =>
  (k: Kit): void =>
    notes.forEach(([s, n, l]) => {
      hiss(k, swing(k, s), 0.08, 0.02, "bandpass", 3000, 2); // the d of "doo"
      sing(k, n, swing(k, s) + 0.015, l * k.step, "oo", 0.9);
    });
const lull =
  (notes: number[][]) =>
  (k: Kit): void =>
    notes.forEach(([s, n, l]) => sing(k, n, s * k.step, l * k.step, "oo", 0.55));

const loops: Style["loops"] = {
  b1: (k) => [0, 10, 16, 26].forEach((s) => kick(k, swing(k, s), 0.55)),
  b2: (k) =>
    [4, 12, 20, 28].forEach((s) => {
      hiss(k, s * k.step, 0.45, 0.2, "bandpass", 1100, 0.7);
      hiss(k, s * k.step, 0.2, 0.12, "lowpass", 2500);
    }),
  b3: (k) =>
    every(1).forEach((s) =>
      hiss(k, swing(k, s), s % 2 ? 0.07 : 0.12, 0.07, "highpass", 4500),
    ),
  b4: (k) =>
    [4, 12, 20, 28].forEach((s) => {
      hiss(k, s * k.step, 0.5, 0.06, "bandpass", 2600, 3);
      tone(k, "sine", 1700, s * k.step, 0.12, 0.001, 0, 0.03);
    }),
  b5: (k) => {
    crackle(k, 0, 32 * k.step, 40);
    [6, 22].forEach((s) =>
      tone(k, "triangle", 820, swing(k, s), 0.22, 0.001, 0, 0.06),
    );
  },
  l1: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      tone(
        k,
        "triangle",
        hz(k.roots[chordAt(s)]),
        s * k.step,
        0.55,
        0.02,
        6 * k.step,
        0.2,
        lowpass(k, 300),
      ),
    ),
  l2: (k) =>
    [0, 5, 8, 13, 16, 21, 24, 29].forEach((s, i) =>
      tone(
        k,
        "triangle",
        hz(k.roots[chordAt(s)] + (i % 2 ? 12 : 0)),
        swing(k, s),
        0.4,
        0.01,
        1.5 * k.step,
        0.1,
        lowpass(k, 500),
      ),
    ),
  l3: (k) =>
    every(2).forEach((s) =>
      tone(
        k,
        "triangle",
        hz(k.roots[chordAt(s)] + [0, 7, 12, 7][(s / 2) % 4]),
        swing(k, s),
        0.42,
        0.01,
        1.4 * k.step,
        0.1,
        lowpass(k, 700),
      ),
    ),
  l4: (k) =>
    [0, 3, 8, 11, 16, 19, 24, 27].forEach((s) =>
      tone(
        k,
        "sawtooth",
        hz(k.roots[chordAt(s)]),
        swing(k, s),
        0.3,
        0.01,
        2 * k.step,
        0.12,
        lowpass(k, 350, 3),
      ),
    ),
  l5: (k) =>
    every(2).forEach((s) =>
      tone(
        k,
        "sine",
        hz(k.roots[chordAt(s)]),
        s * k.step,
        s % 4 === 0 ? 0.5 : 0.3,
        0.03,
        k.step,
        0.08,
      ),
    ),
  c1: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      k.chords[chordAt(s)].forEach((n) => {
        keys(k, n, s * k.step, 0.09, 4 * k.step);
        keys(k, n, swing(k, s + 5), 0.05, k.step);
      }),
    ),
  c2: (k) =>
    every(2).forEach((s) =>
      tone(
        k,
        "triangle",
        hz(k.chords[chordAt(s)][(s / 2) % 3] + 12),
        swing(k, s),
        0.17,
        0.003,
        0,
        0.4,
        lowpass(k, 1800),
      ),
    ),
  c3: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      k.chords[chordAt(s)].forEach((n) =>
        [-6, 6].forEach((d) =>
          tone(
            k,
            "sawtooth",
            hz(n),
            s * k.step,
            0.035,
            0.3,
            7 * k.step - 0.35,
            0.3,
            lowpass(k, 900),
            d,
          ),
        ),
      ),
    ),
  c4: (k) =>
    [0, 3, 6]
      .flatMap((d) => [0, 8, 16, 24].map((s) => s + d))
      .forEach((s, i) =>
        tone(
          k,
          "sine",
          hz(k.chords[chordAt(s)][i % 3] + 24),
          swing(k, s),
          0.12,
          0.002,
          0,
          0.5,
        ),
      ),
  c5: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      k.chords[chordAt(s)].forEach((n) =>
        [-15, 15].forEach((d) =>
          tone(
            k,
            "triangle",
            hz(n + 12),
            s * k.step,
            0.05,
            0.1,
            5 * k.step,
            0.3,
            k.out,
            d,
          ),
        ),
      ),
    ),
  v1: doo([
    [0, 69, 3],
    [3, 72, 3],
    [8, 71, 4],
    [12, 67, 3],
    [16, 67, 3],
    [19, 64, 4],
    [24, 64, 3],
    [27, 60, 4],
  ]),
  v2: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      sing(k, k.chords[chordAt(s)][1], s * k.step, 7 * k.step, "mm", 0.75),
    ),
  v3: (k) =>
    [14, 30].forEach((s) => {
      hiss(k, swing(k, s), 0.12, 0.05, "bandpass", 2500, 1);
      sing(
        k,
        k.chords[chordAt(s)][0],
        swing(k, s) + 0.02,
        2 * k.step,
        "eh",
        1.2,
      );
    }),
  v4: lull([
    [0, 62, 8],
    [8, 59, 8],
    [16, 60, 8],
    [24, 57, 8],
  ]),
  v5: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      k.chords[chordAt(s)].forEach((n) =>
        sing(k, n, s * k.step, 7.5 * k.step, "ah", 0.28),
      ),
    ),
};

/** One note of each sound's character, for Hit mode. chord: 0..3 (Dm7 G7 Cmaj7 Am7). */
const hits: Style["hits"] = {
  b1: (k) => kick(k, 0, 0.6),
  b2: (k) => {
    hiss(k, 0, 0.45, 0.22, "bandpass", 1100, 0.7);
    hiss(k, 0, 0.2, 0.12, "lowpass", 2500);
  },
  b3: (k) => hiss(k, 0, 0.16, 0.1, "highpass", 4500),
  b4: (k) => {
    hiss(k, 0, 0.5, 0.07, "bandpass", 2600, 3);
    tone(k, "sine", 1700, 0, 0.12, 0.001, 0, 0.03);
  },
  b5: (k) => {
    crackle(k, 0, 0.3, 6);
    tone(k, "triangle", 820, 0, 0.25, 0.001, 0, 0.06);
  },
  l1: (k, c) =>
    tone(
      k,
      "triangle",
      hz(k.roots[c]),
      0,
      0.55,
      0.02,
      0.3,
      0.2,
      lowpass(k, 300),
    ),
  l2: (k, c) =>
    tone(
      k,
      "triangle",
      hz(k.roots[c] + 12),
      0,
      0.4,
      0.01,
      0.12,
      0.1,
      lowpass(k, 500),
    ),
  l3: (k, c) =>
    tone(
      k,
      "triangle",
      hz(k.roots[c]),
      0,
      0.42,
      0.01,
      0.2,
      0.12,
      lowpass(k, 700),
    ),
  l4: (k, c) =>
    tone(
      k,
      "sawtooth",
      hz(k.roots[c]),
      0,
      0.3,
      0.01,
      0.2,
      0.12,
      lowpass(k, 350, 3),
    ),
  l5: (k, c) => tone(k, "sine", hz(k.roots[c]), 0, 0.5, 0.03, 0.12, 0.1),
  c1: (k, c) => k.chords[c].forEach((n) => keys(k, n, 0, 0.09, 0.2)),
  c2: (k, c) =>
    tone(
      k,
      "triangle",
      hz(k.chords[c][0] + 12),
      0,
      0.22,
      0.003,
      0,
      0.5,
      lowpass(k, 1800),
    ),
  c3: (k, c) =>
    k.chords[c].forEach((n) =>
      [-6, 6].forEach((d) =>
        tone(
          k,
          "sawtooth",
          hz(n),
          0,
          0.04,
          0.06,
          0.3,
          0.35,
          lowpass(k, 900),
          d,
        ),
      ),
    ),
  c4: (k, c) =>
    k.chords[c].forEach((n, i) =>
      tone(k, "sine", hz(n + 24), i * 0.05, 0.13, 0.002, 0, 0.4),
    ),
  c5: (k, c) =>
    k.chords[c].forEach((n) =>
      [-15, 15].forEach((d) =>
        tone(k, "triangle", hz(n + 12), 0, 0.06, 0.06, 0.25, 0.35, k.out, d),
      ),
    ),
  v1: (k, c) => {
    hiss(k, 0, 0.08, 0.02, "bandpass", 3000, 2);
    sing(k, k.chords[c][1] + 12, 0.015, 0.45, "oo", 0.9);
  },
  v2: (k, c) => sing(k, k.chords[c][1], 0, 0.5, "mm", 0.8),
  v3: (k, c) => {
    hiss(k, 0, 0.12, 0.05, "bandpass", 2500, 1);
    sing(k, k.chords[c][0], 0.02, 0.3, "eh", 1.2);
  },
  v4: (k, c) => sing(k, k.chords[c][0], 0, 0.5, "oo", 0.6),
  v5: (k, c) => k.chords[c].forEach((n) => sing(k, n, 0, 0.6, "ah", 0.3)),
};

/** The combos' bonus voice: chord tones, so one tune fits the verse and the chorus. */
const bell = (notes: number[][]) => lead(notes, (k, n, at, len) => keys(k, n, at, 0.25, len));

export const lofi: Style = {
  id: "lofi",
  name: "Lo-fi",
  tempo: 80,
  tint: "#3a2e2a",
  chords: [
    [62, 65, 72], // Dm7: D F C
    [55, 59, 65], // G7: G B F
    [60, 64, 71], // Cmaj7: C E B
    [57, 60, 67], // Am7: A C G
  ],
  roots: [38, 43, 36, 45],
  chorus: {
    chords: [
      [53, 57, 64], // Fmaj7: F A E
      [52, 55, 62], // Em7: E G D
      [62, 65, 72], // Dm7: D F C
      [55, 59, 65], // G7: G B F
    ],
    roots: [41, 40, 38, 43],
    loops: {
      v1: doo([
        [0, 69, 3],
        [3, 72, 3],
        [8, 71, 4],
        [12, 67, 3],
        [16, 69, 3],
        [19, 65, 4],
        [24, 67, 3],
        [27, 71, 4],
      ]),
      v4: lull([
        [0, 64, 8],
        [8, 62, 8],
        [16, 60, 8],
        [24, 59, 8],
      ]),
    },
  },
  names: {
    b1: "Pillow",
    b2: "Dust",
    b3: "Brush",
    b4: "Snap",
    b5: "Crackle",
    l1: "Round",
    l2: "Nod",
    l3: "Stroll",
    l4: "Murmur",
    l5: "Throb",
    c1: "Keys",
    c2: "Drip",
    c3: "Haze",
    c4: "Bell",
    c5: "Tape",
    v1: "Doo",
    v2: "Mmm",
    v3: "Yeah",
    v4: "Lull",
    v5: "Sigh",
  },
  loops,
  hits,
  combos: [
    { id: 'lofi-1', name: 'Rainy Window', hint: 'Dusty drums, hazy chords and a sigh', sounds: ['b2', 'c3', 'v5'], bonus: bell([[0, 3, 3], [3, 4, 3], [6, 5, 2], [8, 4, 6], [16, 2, 3], [19, 3, 3], [22, 4, 2], [24, 3, 6]]) },
    { id: 'lofi-2', name: 'Late Bus', hint: 'Brushed drums, the keys, a strolling bass and a doo', sounds: ['b3', 'c1', 'l3', 'v1'], bonus: bell([[0, 2, 2], [2, 3, 2], [4, 4, 4], [10, 3, 2], [12, 2, 4], [16, 1, 2], [18, 2, 2], [20, 3, 4], [26, 2, 6]]) },
    { id: 'lofi-3', name: 'Tape Dream', hint: 'The tape, a lullaby and the throbbing bass', sounds: ['c5', 'l5', 'v4'], bonus: bell([[0, 4, 8], [8, 3, 8], [16, 4, 4], [20, 5, 4], [24, 3, 8]]) },
  ],
};
