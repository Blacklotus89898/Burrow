import { barLength, LOOP_BARS } from './beat.ts';
import { SOUNDS } from './sounds.ts';

/** Our own sounds, made in code. Everything is in A minor over Am F C G, half a bar each. */

const STEPS = 16; // per bar
const CHORDS = [
  [57, 60, 64], // Am
  [53, 57, 60], // F
  [60, 64, 67], // C
  [55, 59, 62], // G
];
const ROOTS = [45, 41, 48, 43];
const VOWELS: Record<string, [number, number]> = { oo: [300, 870], ah: [730, 1090], eh: [530, 1840], mm: [250, 600] };

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

interface Kit {
  ctx: OfflineAudioContext;
  out: AudioNode;
  /** Seconds of a sixteenth step. */
  step: number;
  noise: AudioBuffer;
}

/** Index 0..3 of the chord playing at a step (0..31). */
const chordAt = (s: number) => Math.floor(s / 8) % 4;

function env(k: Kit, at: number, peak: number, attack: number, hold: number, release: number): GainNode {
  const g = k.ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.setValueAtTime(peak, at + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
  return g;
}

function tone(k: Kit, type: OscillatorType, f: number, at: number, peak: number, a: number, h: number, r: number, to: AudioNode = k.out, detune = 0): void {
  const o = k.ctx.createOscillator();
  o.type = type;
  o.frequency.value = f;
  o.detune.value = detune;
  const g = env(k, at, peak, a, h, r);
  o.connect(g).connect(to);
  o.start(at);
  o.stop(at + a + h + r + 0.01);
}

function hiss(k: Kit, at: number, peak: number, r: number, filter: BiquadFilterType, f: number, q = 1): void {
  const n = k.ctx.createBufferSource();
  n.buffer = k.noise;
  const bq = k.ctx.createBiquadFilter();
  bq.type = filter;
  bq.frequency.value = f;
  bq.Q.value = q;
  const g = env(k, at, peak, 0.002, 0, r);
  n.connect(bq).connect(g).connect(k.out);
  n.start(at, Math.random() * 0.5);
  n.stop(at + r + 0.02);
}

function kick(k: Kit, at: number, peak = 0.7): void {
  const o = k.ctx.createOscillator();
  o.frequency.setValueAtTime(150, at);
  o.frequency.exponentialRampToValueAtTime(45, at + 0.12);
  const g = env(k, at, peak, 0.002, 0.02, 0.3);
  o.connect(g).connect(k.out);
  o.start(at);
  o.stop(at + 0.4);
}

function lowpass(k: Kit, f: number, q = 1, to: AudioNode = k.out): BiquadFilterNode {
  const bq = k.ctx.createBiquadFilter();
  bq.type = 'lowpass';
  bq.frequency.value = f;
  bq.Q.value = q;
  bq.connect(to);
  return bq;
}

/** A sung note: a buzzing source through two vowel filters, with a little vibrato. */
function sing(k: Kit, midi: number, at: number, len: number, vowel: string, peak: number): void {
  const o = k.ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = hz(midi);
  const lfo = k.ctx.createOscillator();
  lfo.frequency.value = 5.2;
  const depth = k.ctx.createGain();
  depth.gain.value = hz(midi) * 0.012;
  lfo.connect(depth).connect(o.frequency);
  const g = env(k, at, peak, 0.06, Math.max(0, len - 0.16), 0.12);
  for (const f of VOWELS[vowel]) {
    const bq = k.ctx.createBiquadFilter();
    bq.type = 'bandpass';
    bq.frequency.value = f;
    bq.Q.value = 7;
    o.connect(bq).connect(g);
  }
  g.connect(k.out);
  for (const x of [o, lfo]) {
    x.start(at);
    x.stop(at + len + 0.05);
  }
}

const every = (n: number, from = 0) => Array.from({ length: 2 * STEPS }, (_, i) => i).filter((i) => i % n === from % n);

/** Each recipe books its notes for one 2-bar loop. */
const RECIPES: Record<string, (k: Kit) => void> = {
  b1: (k) => [0, 8, 10, 16, 24, 27].forEach((s) => kick(k, s * k.step)),
  b2: (k) =>
    every(2).forEach((s) => {
      const swing = (s / 2) % 2 ? k.step * 0.33 : 0;
      hiss(k, s * k.step + swing, s % 8 === 6 ? 0.25 : 0.14, s % 8 === 6 ? 0.25 : 0.05, 'highpass', 7000);
    }),
  b3: (k) => every(1).forEach((s) => tone(k, 'square', s % 4 === 0 ? 1900 : 1500, s * k.step, s % 4 === 0 ? 0.2 : 0.1, 0.001, 0, 0.03)),
  b4: (k) =>
    every(8, 4).forEach((s) => {
      for (const d of [0, 0.012, 0.024]) hiss(k, s * k.step + d, 0.45, 0.12, 'bandpass', 1500, 0.8);
      tone(k, 'triangle', 190, s * k.step, 0.3, 0.001, 0, 0.08);
    }),
  b5: (k) => {
    every(1).forEach((s) => hiss(k, s * k.step, s % 4 === 2 ? 0.16 : 0.07, 0.04, 'bandpass', 5000, 2));
    [14, 15, 30, 31].forEach((s, i) => tone(k, 'sine', [200, 160, 180, 130][i], s * k.step, 0.35, 0.002, 0, 0.18));
  },
  l1: (k) => [0, 8, 16, 24].forEach((s) => tone(k, 'triangle', hz(ROOTS[chordAt(s)]), s * k.step, 0.5, 0.01, 7 * k.step, 0.1, lowpass(k, 400))),
  l2: (k) => every(2).forEach((s) => tone(k, 'square', hz(ROOTS[chordAt(s)] + ((s / 2) % 2 ? 12 : 0)), s * k.step, 0.22, 0.005, k.step * 0.6, 0.06, lowpass(k, 700, 4))),
  l3: (k) =>
    every(4).forEach((s) => tone(k, 'triangle', hz(ROOTS[chordAt(s)] + [0, 3, 5, 7][(s / 4) % 4]), s * k.step, 0.45, 0.01, 2.5 * k.step, 0.1, lowpass(k, 900))),
  l4: (k) =>
    [0, 3, 6, 8, 11, 14, 16, 19, 22, 24, 27, 30].forEach((s) => {
      const f = lowpass(k, 300, 8);
      f.frequency.setValueAtTime(300, s * k.step);
      f.frequency.exponentialRampToValueAtTime(1800, s * k.step + 0.06);
      f.frequency.exponentialRampToValueAtTime(250, s * k.step + 0.25);
      tone(k, 'sawtooth', hz(ROOTS[chordAt(s)]), s * k.step, 0.3, 0.005, 1.5 * k.step, 0.08, f);
    }),
  l5: (k) => every(1).forEach((s) => tone(k, 'sawtooth', hz(ROOTS[chordAt(s)]), s * k.step, s % 4 === 0 ? 0.25 : 0.12, 0.003, k.step * 0.4, 0.04, lowpass(k, 500, 2))),
  c1: (k) => [0, 8, 16, 24].forEach((s) => CHORDS[chordAt(s)].forEach((n) => [-8, 8].forEach((d) => tone(k, 'sawtooth', hz(n), s * k.step, 0.05, 0.15, 7 * k.step - 0.2, 0.3, lowpass(k, 1400), d)))),
  c2: (k) => every(2).forEach((s) => tone(k, 'triangle', hz(CHORDS[chordAt(s)][(s / 2) % 3] + 12), s * k.step, 0.2, 0.002, 0, 0.35)),
  c3: (k) => every(4, 2).forEach((s) => CHORDS[chordAt(s)].forEach((n) => tone(k, 'square', hz(n), s * k.step, 0.05, 0.005, k.step, 0.08, lowpass(k, 2200)))),
  c4: (k) => every(1).forEach((s) => tone(k, 'sine', hz(CHORDS[chordAt(s)][s % 3] + 24), s * k.step, 0.2, 0.002, 0, 0.2)),
  c5: (k) => [0, 8, 16, 24].forEach((s) => CHORDS[chordAt(s)].forEach((n) => tone(k, 'triangle', hz(n + 12), s * k.step, 0.09, 6 * k.step, 0, 2 * k.step))),
  v1: (k) => [[0, 69, 6], [8, 69, 4], [12, 72, 4], [16, 67, 6], [24, 67, 8]].forEach(([s, n, l]) => sing(k, n, s * k.step, l * k.step, 'oo', 1)),
  v2: (k) => [0, 8, 16, 24].forEach((s) => sing(k, CHORDS[chordAt(s)][2], s * k.step, 7 * k.step, 'ah', 0.75)),
  v3: (k) =>
    [12, 28].forEach((s) => {
      hiss(k, s * k.step, 0.15, 0.05, 'bandpass', 2500, 1);
      sing(k, 64, s * k.step + 0.02, 2 * k.step, 'eh', 1.3);
    }),
  v4: (k) => [[0, 76, 3], [3, 74, 3], [6, 72, 2], [8, 72, 8], [16, 71, 3], [19, 72, 3], [22, 74, 2], [24, 71, 8]].forEach(([s, n, l]) => sing(k, n - 12, s * k.step, l * k.step, 'mm', 0.55)),
  v5: (k) => [0, 8, 16, 24].forEach((s) => CHORDS[chordAt(s)].forEach((n) => sing(k, n, s * k.step, 7.5 * k.step, 'ah', 0.3))),
};

/** Renders every loop for this tempo. */
export async function renderAll(bpm: number, sampleRate = 44100): Promise<Map<string, AudioBuffer>> {
  const length = Math.ceil(LOOP_BARS * barLength(bpm) * sampleRate);
  const step = barLength(bpm) / STEPS;
  const out = new Map<string, AudioBuffer>();
  await Promise.all(
    SOUNDS.map(async (s) => {
      const ctx = new OfflineAudioContext(2, length, sampleRate);
      const noise = ctx.createBuffer(1, sampleRate, sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      RECIPES[s.id]({ ctx, out: ctx.destination, step, noise });
      out.set(s.id, await ctx.startRendering());
    }),
  );
  return out;
}

const HIT_LENGTH = 0.8; // s

/** One note of each sound's character, for Hit mode. chord: 0..3 (Am F C G). */
const HITS: Record<string, (k: Kit, chord: number) => void> = {
  b1: (k) => kick(k, 0, 0.75),
  b2: (k) => hiss(k, 0, 0.3, 0.3, 'highpass', 7000),
  b3: (k) => tone(k, 'square', 1900, 0, 0.25, 0.001, 0, 0.05),
  b4: (k) => {
    for (const d of [0, 0.012, 0.024]) hiss(k, d, 0.45, 0.14, 'bandpass', 1500, 0.8);
    tone(k, 'triangle', 190, 0, 0.3, 0.001, 0, 0.08);
  },
  b5: (k) => tone(k, 'sine', 170, 0, 0.45, 0.002, 0, 0.3),
  l1: (k, c) => tone(k, 'triangle', hz(ROOTS[c]), 0, 0.5, 0.01, 0.3, 0.2, lowpass(k, 400)),
  l2: (k, c) => tone(k, 'square', hz(ROOTS[c] + 12), 0, 0.25, 0.005, 0.12, 0.08, lowpass(k, 700, 4)),
  l3: (k, c) => tone(k, 'triangle', hz(ROOTS[c]), 0, 0.45, 0.01, 0.25, 0.15, lowpass(k, 900)),
  l4: (k, c) => {
    const f = lowpass(k, 300, 8);
    f.frequency.setValueAtTime(300, 0);
    f.frequency.exponentialRampToValueAtTime(1800, 0.06);
    f.frequency.exponentialRampToValueAtTime(250, 0.35);
    tone(k, 'sawtooth', hz(ROOTS[c]), 0, 0.3, 0.005, 0.2, 0.1, f);
  },
  l5: (k, c) => tone(k, 'sawtooth', hz(ROOTS[c]), 0, 0.3, 0.003, 0.08, 0.05, lowpass(k, 500, 2)),
  c1: (k, c) => CHORDS[c].forEach((n) => [-8, 8].forEach((d) => tone(k, 'sawtooth', hz(n), 0, 0.06, 0.03, 0.3, 0.35, lowpass(k, 1400), d))),
  c2: (k, c) => tone(k, 'triangle', hz(CHORDS[c][0] + 12), 0, 0.3, 0.002, 0, 0.5),
  c3: (k, c) => CHORDS[c].forEach((n) => tone(k, 'square', hz(n), 0, 0.06, 0.005, 0.15, 0.1, lowpass(k, 2200))),
  c4: (k, c) => CHORDS[c].forEach((n, i) => tone(k, 'sine', hz(n + 24), i * 0.04, 0.15, 0.002, 0, 0.3)),
  c5: (k, c) => CHORDS[c].forEach((n) => tone(k, 'triangle', hz(n + 12), 0, 0.12, 0.08, 0.2, 0.4)),
  v1: (k, c) => sing(k, CHORDS[c][1] + 12, 0, 0.5, 'oo', 1),
  v2: (k, c) => sing(k, CHORDS[c][2], 0, 0.5, 'ah', 0.8),
  v3: (k, c) => {
    hiss(k, 0, 0.15, 0.05, 'bandpass', 2500, 1);
    sing(k, CHORDS[c][1], 0.02, 0.3, 'eh', 1.3);
  },
  v4: (k, c) => sing(k, CHORDS[c][0], 0, 0.5, 'mm', 0.6),
  v5: (k, c) => CHORDS[c].forEach((n) => sing(k, n, 0, 0.6, 'ah', 0.3)),
};

/** Renders each sound's hit on each of the 4 chords. Key: `${soundId}:${chord}`. */
export async function renderHits(sampleRate = 44100): Promise<Map<string, AudioBuffer>> {
  const out = new Map<string, AudioBuffer>();
  const jobs: Promise<void>[] = [];
  for (const s of SOUNDS)
    for (let chord = 0; chord < CHORDS.length; chord++) {
      // Drums sound the same on every chord: render once, store under all 4 keys.
      if (s.role === 'beats' && chord > 0) continue;
      jobs.push(
        (async () => {
          const ctx = new OfflineAudioContext(2, Math.ceil(HIT_LENGTH * sampleRate), sampleRate);
          const noise = ctx.createBuffer(1, sampleRate, sampleRate);
          const d = noise.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
          HITS[s.id]({ ctx, out: ctx.destination, step: 0, noise }, chord);
          const buffer = await ctx.startRendering();
          for (let c = chord; c < (s.role === 'beats' ? CHORDS.length : chord + 1); c++) out.set(`${s.id}:${c}`, buffer);
        })(),
      );
    }
  await Promise.all(jobs);
  return out;
}
