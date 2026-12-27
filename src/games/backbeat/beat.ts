/** Beats in a bar (4/4). */
export const BEATS = 4;
/** Every loop is this many bars long. */
export const LOOP_BARS = 2;
export const TEMPO = { min: 70, max: 140, start: 100 } as const;

/** When bar 0 starts and how fast it goes. Seconds on whatever clock the caller uses. */
export type Clock = { start: number; bpm: number };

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
