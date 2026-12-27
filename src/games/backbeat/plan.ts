import { barLength, barStart, type Clock, LOOP_BARS, nextBar } from './beat.ts';
import { audible, type Stage } from './stage.ts';

/** Play sound's buffer from offset for length seconds, starting at at. */
export type Segment = { slot: number; sound: string; at: number; offset: number; length: number; bar: number };

/** Seconds booked ahead of now. */
export const AHEAD = 0.12;

/**
 * What to book now: one bar-long piece of each audible loop for every bar that starts in
 * [now, now + AHEAD) and is after `booked`. A bar that already started is skipped, never
 * booked late, so a sleeping tab does not play a burst when it wakes.
 */
export function plan(c: Clock, s: Stage, booked: number, now: number): { segments: Segment[]; booked: number } {
  const segments: Segment[] = [];
  const length = barLength(c.bpm);
  let bar = Math.max(booked + 1, nextBar(c, now));
  let last = Math.max(booked, bar - 1);
  for (; barStart(c, bar) < now + AHEAD; bar++) {
    last = bar;
    if (!s.playing) continue;
    const offset = (((bar % LOOP_BARS) + LOOP_BARS) % LOOP_BARS) * length;
    s.slots.forEach((x, slot) => {
      if (audible(s, slot)) segments.push({ slot, sound: x.sound!, at: barStart(c, bar), offset, length, bar });
    });
  }
  return { segments, booked: last };
}
