/** Building blocks for sounds made in code. A style's recipes use these. */

export const STEPS = 16; // per bar
export const VOWELS: Record<string, [number, number]> = { oo: [300, 870], ah: [730, 1090], eh: [530, 1840], mm: [250, 600] };

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export interface Kit {
  ctx: OfflineAudioContext;
  out: AudioNode;
  /** Seconds of a sixteenth step. */
  step: number;
  noise: AudioBuffer;
  /** The style's 4 chords (MIDI notes), one per half bar, and their bass roots. */
  chords: number[][];
  roots: number[];
}

/** Index 0..3 of the chord playing at a step (0..31). */
export const chordAt = (s: number) => Math.floor(s / 8) % 4;

export function env(k: Kit, at: number, peak: number, attack: number, hold: number, release: number): GainNode {
  const g = k.ctx.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(peak, at + attack);
  g.gain.setValueAtTime(peak, at + attack + hold);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
  return g;
}

export function tone(k: Kit, type: OscillatorType, f: number, at: number, peak: number, a: number, h: number, r: number, to: AudioNode = k.out, detune = 0): void {
  const o = k.ctx.createOscillator();
  o.type = type;
  o.frequency.value = f;
  o.detune.value = detune;
  const g = env(k, at, peak, a, h, r);
  o.connect(g).connect(to);
  o.start(at);
  o.stop(at + a + h + r + 0.01);
}

export function hiss(k: Kit, at: number, peak: number, r: number, filter: BiquadFilterType, f: number, q = 1): void {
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

export function kick(k: Kit, at: number, peak = 0.7): void {
  const o = k.ctx.createOscillator();
  o.frequency.setValueAtTime(150, at);
  o.frequency.exponentialRampToValueAtTime(45, at + 0.12);
  const g = env(k, at, peak, 0.002, 0.02, 0.3);
  o.connect(g).connect(k.out);
  o.start(at);
  o.stop(at + 0.4);
}

export function lowpass(k: Kit, f: number, q = 1, to: AudioNode = k.out): BiquadFilterNode {
  const bq = k.ctx.createBiquadFilter();
  bq.type = 'lowpass';
  bq.frequency.value = f;
  bq.Q.value = q;
  bq.connect(to);
  return bq;
}

/** A sung note: a buzzing source through two vowel filters, with a little vibrato. */
export function sing(k: Kit, midi: number, at: number, len: number, vowel: string, peak: number): void {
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

export const every = (n: number, from = 0) => Array.from({ length: 2 * STEPS }, (_, i) => i).filter((i) => i % n === from % n);

