import { barLength, barStart, beatStart, chordAtBeat, type Clock, LOOP_BARS, nextBar, nextBeat } from './beat.ts';
import { audible, playable, type Stage } from './stage.ts';

/** Play sound's buffer from offset for length seconds, starting at at. */
export type Segment = { slot: number; sound: string; at: number; offset: number; length: number; bar: number };

/** Seconds booked ahead of now. */
export const AHEAD = 0.12;

/**
 * What to book now: one bar-long piece of each audible loop for every bar that starts in
 * [now, now + AHEAD) and is after `booked`. A bar that already started is skipped, never
 * booked late, so a sleeping tab does not play a burst when it wakes.
 */
export function plan(c: Clock, s: Stage, booked: number, now: number, held: ReadonlySet<number> = new Set()): { segments: Segment[]; booked: number } {
  const segments: Segment[] = [];
  const length = barLength(c.bpm);
  let bar = Math.max(booked + 1, nextBar(c, now));
  let last = Math.max(booked, bar - 1);
  for (; barStart(c, bar) < now + AHEAD; bar++) {
    last = bar;
    if (!s.playing) continue;
    const offset = (((bar % LOOP_BARS) + LOOP_BARS) % LOOP_BARS) * length;
    s.slots.forEach((x, slot) => {
      const gate = x.mode === 'gate' && held.has(slot) && playable(s, slot);
      if (audible(s, slot) || gate) segments.push({ slot, sound: x.sound!, at: barStart(c, bar), offset, length, bar });
    });
  }
  return { segments, booked: last };
}

/** Presses of Hit characters. tapped: pressed since its last hit was booked. last: beat of that hit. */
export type Presses = { held: Set<number>; tapped: Set<number>; last: Map<number, number> };
export const newPresses = (): Presses => ({ held: new Set(), tapped: new Set(), last: new Map() });

export type Hit = { slot: number; sound: string; chord: number; at: number; beat: number };

/**
 * Hits to book now. A tap books the next beat at once, however far ahead it is, so a short
 * tap is never lost; holding books every beat as it comes into the look-ahead window.
 */
export function planHits(c: Clock, s: Stage, p: Presses, now: number): Hit[] {
  const hits: Hit[] = [];
  for (const slot of new Set([...p.held, ...p.tapped])) {
    if (s.slots[slot]?.mode !== 'hit' || !playable(s, slot)) {
      p.held.delete(slot);
      p.tapped.delete(slot);
      continue;
    }
    const sound = s.slots[slot].sound!;
    const book = (beat: number) => {
      hits.push({ slot, sound, chord: chordAtBeat(beat), at: beatStart(c, beat), beat });
      p.last.set(slot, beat);
    };
    const last = () => p.last.get(slot) ?? -Infinity;
    const next = nextBeat(c, now);
    if (p.tapped.has(slot)) {
      if (next > last()) book(next);
      p.tapped.delete(slot);
    }
    if (p.held.has(slot)) for (let b = Math.max(next, last() + 1); beatStart(c, b) < now + AHEAD; b++) book(b);
  }
  return hits;
}

/** A released Gate stops on the next beat. */
export function gateStop(c: Clock, t: number): number {
  return beatStart(c, nextBeat(c, t));
}

/**
 * A Gate pressed again just before a bar line, after that bar was already booked without it:
 * the piece to play now, so that bar is not silent. null when there is nothing to add.
 */
export function gateCatchUp(c: Clock, s: Stage, slot: number, booked: number, now: number): Segment | null {
  const x = s.slots[slot];
  const bar = nextBar(c, now);
  if (bar > booked || x?.mode !== 'gate' || !playable(s, slot) || !s.playing) return null;
  const length = barLength(c.bpm);
  const offset = (((bar % LOOP_BARS) + LOOP_BARS) % LOOP_BARS) * length;
  return { slot, sound: x.sound!, at: barStart(c, bar), offset, length, bar };
}
