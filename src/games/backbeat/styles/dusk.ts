import { every, hiss, hz, kick, type Kit, lead, lowpass, sing, tone, chordAt } from "../kit.ts";
import type { Style } from "./index.ts";

/** Dusk: the first style. A minor over Am F C G, half a bar each. */

/** Each recipe books its notes for one 2-bar loop. */
/** The set tunes, as makers: the verse and the chorus each give their own notes. */
const oo =
  (notes: number[][]) =>
  (k: Kit): void =>
    notes.forEach(([s, n, l]) => sing(k, n, s * k.step, l * k.step, "oo", 1));
const hey =
  (notes: number[][]) =>
  (k: Kit): void =>
    notes.forEach(([s, n]) => {
      hiss(k, s * k.step, 0.15, 0.05, "bandpass", 2500, 1);
      sing(k, n, s * k.step + 0.02, 2 * k.step, "eh", 1.3);
    });
const hum =
  (notes: number[][]) =>
  (k: Kit): void =>
    notes.forEach(([s, n, l]) =>
      sing(k, n - 12, s * k.step, l * k.step, "mm", 0.55),
    );

const loops: Style["loops"] = {
  b1: (k) => [0, 8, 10, 16, 24, 27].forEach((s) => kick(k, s * k.step)),
  b2: (k) =>
    every(2).forEach((s) => {
      const swing = (s / 2) % 2 ? k.step * 0.33 : 0;
      hiss(
        k,
        s * k.step + swing,
        s % 8 === 6 ? 0.25 : 0.14,
        s % 8 === 6 ? 0.25 : 0.05,
        "highpass",
        7000,
      );
    }),
  b3: (k) =>
    every(1).forEach((s) =>
      tone(
        k,
        "square",
        s % 4 === 0 ? 1900 : 1500,
        s * k.step,
        s % 4 === 0 ? 0.2 : 0.1,
        0.001,
        0,
        0.03,
      ),
    ),
  b4: (k) =>
    every(8, 4).forEach((s) => {
      for (const d of [0, 0.012, 0.024])
        hiss(k, s * k.step + d, 0.45, 0.12, "bandpass", 1500, 0.8);
      tone(k, "triangle", 190, s * k.step, 0.3, 0.001, 0, 0.08);
    }),
  b5: (k) => {
    every(1).forEach((s) =>
      hiss(k, s * k.step, s % 4 === 2 ? 0.16 : 0.07, 0.04, "bandpass", 5000, 2),
    );
    [14, 15, 30, 31].forEach((s, i) =>
      tone(
        k,
        "sine",
        [200, 160, 180, 130][i],
        s * k.step,
        0.35,
        0.002,
        0,
        0.18,
      ),
    );
  },
  l1: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      tone(
        k,
        "triangle",
        hz(k.roots[chordAt(s)]),
        s * k.step,
        0.5,
        0.01,
        7 * k.step,
        0.1,
        lowpass(k, 400),
      ),
    ),
  l2: (k) =>
    every(2).forEach((s) =>
      tone(
        k,
        "square",
        hz(k.roots[chordAt(s)] + ((s / 2) % 2 ? 12 : 0)),
        s * k.step,
        0.22,
        0.005,
        k.step * 0.6,
        0.06,
        lowpass(k, 700, 4),
      ),
    ),
  l3: (k) =>
    every(4).forEach((s) =>
      tone(
        k,
        "triangle",
        hz(k.roots[chordAt(s)] + [0, 3, 5, 7][(s / 4) % 4]),
        s * k.step,
        0.45,
        0.01,
        2.5 * k.step,
        0.1,
        lowpass(k, 900),
      ),
    ),
  l4: (k) =>
    [0, 3, 6, 8, 11, 14, 16, 19, 22, 24, 27, 30].forEach((s) => {
      const f = lowpass(k, 300, 8);
      f.frequency.setValueAtTime(300, s * k.step);
      f.frequency.exponentialRampToValueAtTime(1800, s * k.step + 0.06);
      f.frequency.exponentialRampToValueAtTime(250, s * k.step + 0.25);
      tone(
        k,
        "sawtooth",
        hz(k.roots[chordAt(s)]),
        s * k.step,
        0.3,
        0.005,
        1.5 * k.step,
        0.08,
        f,
      );
    }),
  l5: (k) =>
    every(1).forEach((s) =>
      tone(
        k,
        "sawtooth",
        hz(k.roots[chordAt(s)]),
        s * k.step,
        s % 4 === 0 ? 0.25 : 0.12,
        0.003,
        k.step * 0.4,
        0.04,
        lowpass(k, 500, 2),
      ),
    ),
  c1: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      k.chords[chordAt(s)].forEach((n) =>
        [-8, 8].forEach((d) =>
          tone(
            k,
            "sawtooth",
            hz(n),
            s * k.step,
            0.05,
            0.15,
            7 * k.step - 0.2,
            0.3,
            lowpass(k, 1400),
            d,
          ),
        ),
      ),
    ),
  c2: (k) =>
    every(2).forEach((s) =>
      tone(
        k,
        "triangle",
        hz(k.chords[chordAt(s)][(s / 2) % 3] + 12),
        s * k.step,
        0.2,
        0.002,
        0,
        0.35,
      ),
    ),
  c3: (k) =>
    every(4, 2).forEach((s) =>
      k.chords[chordAt(s)].forEach((n) =>
        tone(
          k,
          "square",
          hz(n),
          s * k.step,
          0.05,
          0.005,
          k.step,
          0.08,
          lowpass(k, 2200),
        ),
      ),
    ),
  c4: (k) =>
    every(1).forEach((s) =>
      tone(
        k,
        "sine",
        hz(k.chords[chordAt(s)][s % 3] + 24),
        s * k.step,
        0.2,
        0.002,
        0,
        0.2,
      ),
    ),
  c5: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      k.chords[chordAt(s)].forEach((n) =>
        tone(
          k,
          "triangle",
          hz(n + 12),
          s * k.step,
          0.09,
          6 * k.step,
          0,
          2 * k.step,
        ),
      ),
    ),
  v1: oo([
    [0, 69, 6],
    [8, 69, 4],
    [12, 72, 4],
    [16, 67, 6],
    [24, 67, 8],
  ]),
  v2: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      sing(k, k.chords[chordAt(s)][2], s * k.step, 7 * k.step, "ah", 0.75),
    ),
  v3: hey([
    [12, 64],
    [28, 64],
  ]),
  v4: hum([
    [0, 76, 3],
    [3, 74, 3],
    [6, 72, 2],
    [8, 72, 8],
    [16, 71, 3],
    [19, 72, 3],
    [22, 74, 2],
    [24, 71, 8],
  ]),
  v5: (k) =>
    [0, 8, 16, 24].forEach((s) =>
      k.chords[chordAt(s)].forEach((n) =>
        sing(k, n, s * k.step, 7.5 * k.step, "ah", 0.3),
      ),
    ),
};

/** One note of each sound's character, for Hit mode. chord: 0..3 (Am F C G). */
const hits: Style["hits"] = {
  b1: (k) => kick(k, 0, 0.75),
  b2: (k) => hiss(k, 0, 0.3, 0.3, "highpass", 7000),
  b3: (k) => tone(k, "square", 1900, 0, 0.25, 0.001, 0, 0.05),
  b4: (k) => {
    for (const d of [0, 0.012, 0.024])
      hiss(k, d, 0.45, 0.14, "bandpass", 1500, 0.8);
    tone(k, "triangle", 190, 0, 0.3, 0.001, 0, 0.08);
  },
  b5: (k) => tone(k, "sine", 170, 0, 0.45, 0.002, 0, 0.3),
  l1: (k, c) =>
    tone(
      k,
      "triangle",
      hz(k.roots[c]),
      0,
      0.5,
      0.01,
      0.3,
      0.2,
      lowpass(k, 400),
    ),
  l2: (k, c) =>
    tone(
      k,
      "square",
      hz(k.roots[c] + 12),
      0,
      0.25,
      0.005,
      0.12,
      0.08,
      lowpass(k, 700, 4),
    ),
  l3: (k, c) =>
    tone(
      k,
      "triangle",
      hz(k.roots[c]),
      0,
      0.45,
      0.01,
      0.25,
      0.15,
      lowpass(k, 900),
    ),
  l4: (k, c) => {
    const f = lowpass(k, 300, 8);
    f.frequency.setValueAtTime(300, 0);
    f.frequency.exponentialRampToValueAtTime(1800, 0.06);
    f.frequency.exponentialRampToValueAtTime(250, 0.35);
    tone(k, "sawtooth", hz(k.roots[c]), 0, 0.3, 0.005, 0.2, 0.1, f);
  },
  l5: (k, c) =>
    tone(
      k,
      "sawtooth",
      hz(k.roots[c]),
      0,
      0.3,
      0.003,
      0.08,
      0.05,
      lowpass(k, 500, 2),
    ),
  c1: (k, c) =>
    k.chords[c].forEach((n) =>
      [-8, 8].forEach((d) =>
        tone(
          k,
          "sawtooth",
          hz(n),
          0,
          0.06,
          0.03,
          0.3,
          0.35,
          lowpass(k, 1400),
          d,
        ),
      ),
    ),
  c2: (k, c) =>
    tone(k, "triangle", hz(k.chords[c][0] + 12), 0, 0.3, 0.002, 0, 0.5),
  c3: (k, c) =>
    k.chords[c].forEach((n) =>
      tone(k, "square", hz(n), 0, 0.06, 0.005, 0.15, 0.1, lowpass(k, 2200)),
    ),
  c4: (k, c) =>
    k.chords[c].forEach((n, i) =>
      tone(k, "sine", hz(n + 24), i * 0.04, 0.15, 0.002, 0, 0.3),
    ),
  c5: (k, c) =>
    k.chords[c].forEach((n) =>
      tone(k, "triangle", hz(n + 12), 0, 0.12, 0.08, 0.2, 0.4),
    ),
  v1: (k, c) => sing(k, k.chords[c][1] + 12, 0, 0.5, "oo", 1),
  v2: (k, c) => sing(k, k.chords[c][2], 0, 0.5, "ah", 0.8),
  v3: (k, c) => {
    hiss(k, 0, 0.15, 0.05, "bandpass", 2500, 1);
    sing(k, k.chords[c][1], 0.02, 0.3, "eh", 1.3);
  },
  v4: (k, c) => sing(k, k.chords[c][0], 0, 0.5, "mm", 0.6),
  v5: (k, c) => k.chords[c].forEach((n) => sing(k, n, 0, 0.6, "ah", 0.3)),
};

/** The combos' bonus voice: chord tones, so one tune fits the verse and the chorus. */
const ah = (notes: number[][]) => lead(notes, (k, n, at, len) => sing(k, n, at, len, "ah", 0.9));

export const dusk: Style = {
  id: "dusk",
  name: "Dusk",
  tempo: 100,
  tint: "#2a2547",
  chords: [
    [57, 60, 64], // Am
    [53, 57, 60], // F
    [60, 64, 67], // C
    [55, 59, 62], // G
  ],
  roots: [45, 41, 48, 43],
  chorus: {
    chords: [
      [53, 57, 60], // F
      [55, 59, 62], // G
      [52, 55, 59], // Em
      [57, 60, 64], // Am
    ],
    roots: [41, 43, 40, 45],
    loops: {
      v1: oo([
        [0, 72, 6],
        [8, 74, 4],
        [12, 71, 4],
        [16, 71, 6],
        [24, 72, 8],
      ]),
      v3: hey([
        [12, 67],
        [28, 64],
      ]),
      v4: hum([
        [0, 77, 3],
        [3, 76, 3],
        [6, 74, 2],
        [8, 74, 8],
        [16, 71, 3],
        [19, 74, 3],
        [22, 76, 2],
        [24, 76, 8],
      ]),
    },
  },
  names: {
    b1: "Thump",
    b2: "Shuffle",
    b3: "Tick",
    b4: "Clap",
    b5: "Rattle",
    l1: "Low",
    l2: "Bounce",
    l3: "Walk",
    l4: "Growl",
    l5: "Pulse",
    c1: "Glow",
    c2: "Pluck",
    c3: "Organ",
    c4: "Sparkle",
    c5: "Swell",
    v1: "Oo",
    v2: "Ah",
    v3: "Hey",
    v4: "Hum",
    v5: "Choir",
  },
  loops,
  hits,
  combos: [
    { id: "dusk-1", name: "Night Shift", hint: "A walking bass under a hum, on the plainest beat", sounds: ["b1", "l3", "v4"], bonus: ah([[0, 2, 6], [6, 3, 2], [8, 4, 8], [16, 3, 4], [20, 2, 4], [24, 1, 8]]) },
    { id: "dusk-2", name: "Campfire", hint: "Plucked chords, the lowest bass and two kinds of singing", sounds: ["c2", "l1", "v1", "v5"], bonus: ah([[0, 3, 4], [4, 2, 4], [8, 1, 4], [12, 2, 4], [16, 3, 8], [24, 5, 8]]) },
    { id: "dusk-3", name: "Porch Light", hint: "Claps, the organ and a shout", sounds: ["b4", "c3", "v3"], bonus: ah([[2, 1, 2], [4, 2, 2], [6, 3, 4], [12, 2, 2], [14, 3, 2], [18, 4, 6], [26, 3, 6]]) },
  ],
};
