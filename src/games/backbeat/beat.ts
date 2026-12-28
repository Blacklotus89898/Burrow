import type { StyleId } from './styles/index.ts';

/** Beats in a bar (4/4). */
export const BEATS = 4;
/** Every loop is this many bars long. */
export const LOOP_BARS = 2;
/** After a tempo change, bars booked at the old tempo still play until the new clock starts. */
export function clockAt(prev: Clock | null, cur: Clock, now: number): Clock {
  return prev && now < cur.start ? prev : cur;
}

export const TEMPO = { min: 70, max: 140, start: 100 } as const;

/** When bar 0 starts, how fast it goes and which style plays (absent: Dusk). Seconds on whatever clock the caller uses. */
/** Which chords the band plays: the style's verse or its chorus. */
export type Part = 'verse' | 'chorus';
export type Clock = { start: number; bpm: number; style?: StyleId; part?: Part };

/** What a clock needs rendered: its style at its tempo, in its part. */
export const clockKey = (c: Clock): string => `${c.style ?? 'dusk'}@${c.bpm}${c.part === 'chorus' ? '#chorus' : ''}`;

const EPSILON = 1e-9; // float error at a bar boundary must not round down

export function barLength(bpm: number): number {
  return (60 / bpm) * BEATS;
}

/** The bar that t falls in; negative before the start. */
export function barAt(c: Clock, t: number): number {
  return Math.floor((t - c.start) / barLength(c.bpm) + EPSILON);
}

export function barStart(c: Clock, bar: number): number {
  return c.start + bar * barLength(c.bpm);
}

/** The first bar that starts at t or later. */
export function nextBar(c: Clock, t: number): number {
  return Math.ceil((t - c.start) / barLength(c.bpm) - EPSILON) + 0; // + 0 turns -0 into 0
}

export function beatLength(bpm: number): number {
  return 60 / bpm;
}

export function beatStart(c: Clock, beat: number): number {
  return c.start + beat * beatLength(c.bpm);
}

/** The first beat that starts at t or later. */
export function nextBeat(c: Clock, t: number): number {
  return Math.ceil((t - c.start) / beatLength(c.bpm) - EPSILON) + 0; // + 0 turns -0 into 0
}

/** Which of the loop's 4 chords (Am F C G, 2 beats each) sounds on a beat. */
export function chordAtBeat(beat: number): number {
  const inLoop = ((beat % (BEATS * LOOP_BARS)) + BEATS * LOOP_BARS) % (BEATS * LOOP_BARS);
  return Math.floor(inLoop / 2);
}
