import { barLength, barStart, beatLength, beatStart, chordAtBeat, type Clock, clockAt, clockKey, LOOP_BARS, nextBar, nextBeat } from './beat.ts';
import { MIX_BARS } from './round.ts';
import { audible, playable, type Stage } from './stage.ts';

/** A stage, or the stage that holds at each time (a bar plays the one at its start). */
export type StageAt = Stage | ((t: number) => Stage);
const stageAt = (s: StageAt, t: number): Stage => (typeof s === 'function' ? s(t) : s);

/**
 * During Listen, the mix whose MIX_BARS bars contain the bar starting at t; null before or after.
 * t is a bar start, but the page maps the two clocks at different moments, so it may be a few ms
 * off the line: it counts as the bar it is nearest to.
 */
export function listenStage(mixes: Stage[], from: number, c: Clock, t: number): Stage | null {
  const bar = barLength(c.bpm);
  const i = Math.floor((t - from + bar / 2) / (MIX_BARS * bar));
  return i >= 0 && i < mixes.length ? mixes[i] : null;
}

/** Play sound's buffer from offset for length seconds, starting at at. */
export type Segment = { slot: number; sound: string; at: number; offset: number; length: number; bar: number };

/** Seconds booked ahead of now. */
export const AHEAD = 0.12;

/** Gate characters held down: a set of slots, or whether a slot is held at a time (online). */
export type Held = ReadonlySet<number> | ((slot: number, at: number) => boolean);

/** Whether the band plays at time t: stage.playing from playFrom on, the opposite before it. */
const playingAt = (s: Stage, playFrom: number, t: number) => (t >= playFrom - 1e-6 ? s.playing : !s.playing);

/**
 * What to book now: one bar-long piece of each audible loop for every bar that starts in
 * [now, now + AHEAD) and is after `booked`. A bar that already started is skipped, never
 * booked late, so a sleeping tab does not play a burst when it wakes.
 */
export function plan(c: Clock, stages: StageAt, booked: number, now: number, held: Held = new Set(), playFrom = -Infinity): { segments: Segment[]; booked: number } {
  const segments: Segment[] = [];
  const isHeld = typeof held === 'function' ? held : (slot: number) => held.has(slot);
  const length = barLength(c.bpm);
  let bar = Math.max(booked + 1, nextBar(c, now));
  let last = Math.max(booked, bar - 1);
  for (; barStart(c, bar) < now + AHEAD; bar++) {
    last = bar;
    const s = stageAt(stages, barStart(c, bar));
    if (!playingAt(s, playFrom, barStart(c, bar))) continue;
    const offset = (((bar % LOOP_BARS) + LOOP_BARS) % LOOP_BARS) * length;
    s.slots.forEach((x, slot) => {
      const gate = x.mode === 'gate' && isHeld(slot, barStart(c, bar)) && playable(s, slot);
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
export function gateCatchUp(c: Clock, s: Stage, slot: number, booked: number, now: number, playFrom = -Infinity): Segment | null {
  const x = s.slots[slot];
  const bar = nextBar(c, now);
  if (bar > booked || x?.mode !== 'gate' || !playable(s, slot) || !playingAt(s, playFrom, barStart(c, bar))) return null;
  const length = barLength(c.bpm);
  const offset = (((bar % LOOP_BARS) + LOOP_BARS) % LOOP_BARS) * length;
  return { slot, sound: x.sound!, at: barStart(c, bar), offset, length, bar };
}

/** A clock moved by less than this (a new clock offset) is the same clock for what was booked. */
const SLACK = 0.05;

/** The same clock, perhaps moved a little by a new clock offset: beat numbers still count the same. */
export function sameClock(a: Clock | null, b: Clock): boolean {
  return !!a && clockKey(a) === clockKey(b) && Math.abs(a.start - b.start) < SLACK;
}

/**
 * plan() across a tempo handover, remembering what is booked by time rather than bar number:
 * the old clock's bars play until the new clock starts, then only the new clock's. A clock
 * whose sounds are not ready (its style at its tempo) is skipped; its bars are never played late.
 */
export function planOn(
  old: Clock | null,
  cur: Clock,
  s: StageAt,
  bookedUntil: number,
  now: number,
  held: Held,
  ready: (c: Clock) => boolean,
  playFrom = -Infinity,
): { segments: (Segment & { key: string })[]; bookedUntil: number } {
  const segments: (Segment & { key: string })[] = [];
  let until = bookedUntil;
  for (const c of old && now < cur.start ? [old, cur] : [cur]) {
    if (!ready(c)) continue;
    const booked = Number.isFinite(until) ? nextBar(c, until + SLACK) - 1 : -Infinity;
    const r = plan(c, s, booked, now, held, playFrom);
    let last = r.booked;
    let segs = r.segments;
    if (c === old) {
      const end = nextBar(old, cur.start - SLACK) - 1; // the old clock's last bar
      segs = segs.filter((x) => x.bar <= end);
      last = Math.min(last, end);
    } else if (c === cur && old && now < cur.start) {
      // Before its start the old clock plays: a slower new clock's bar -1 can fall between the old bars.
      segs = segs.filter((x) => x.bar >= 0);
      if (last < 0) last = -Infinity;
    }
    if (Number.isFinite(last)) until = Math.max(until, barStart(c, last));
    segments.push(...segs.map((x) => ({ ...x, key: clockKey(c) })));
  }
  return { segments, bookedUntil: until };
}

/** A Hit pressed by somebody online: from and until are times on the audio clock (until null = still held). */
export type Remote = { from: number; until: number | null; last?: number };

/** Whether an online Gate press holds at time t: from its start, until its release. */
export function gateHeld(r: Remote | undefined, t: number): boolean {
  return !!r && t >= r.from - 1e-6 && (r.until === null || t < r.until - 1e-6);
}

const EPS = 1e-6;
const beatAfter = (old: Clock | null, cur: Clock, t: number) => {
  const c = clockAt(old, cur, t + EPS);
  return beatStart(c, nextBeat(c, t + EPS));
};

/**
 * Hits of online presses: the first on its beat however far ahead (a tap is never lost), then
 * every beat in the look-ahead window until it is let go. Never in the past.
 */
export function remoteHits(old: Clock | null, cur: Clock, s: Stage, held: Map<number, Remote>, now: number): Hit[] {
  const hits: Hit[] = [];
  for (const [slot, r] of held) {
    if (s.slots[slot]?.mode !== 'hit' || !playable(s, slot)) {
      held.delete(slot);
      continue;
    }
    const sound = s.slots[slot].sound!;
    const end = r.until === null ? Infinity : Math.max(r.until, r.from + EPS);
    // SLACK, not EPS: a new clock offset moves the clock a little, and the beat just played is not a new one.
    let t = r.last === undefined ? r.from : beatAfter(old, cur, r.last + SLACK);
    while (t < end && (r.last === undefined || t < now + AHEAD)) {
      if (t >= now - EPS) {
        const c = clockAt(old, cur, t + EPS);
        const beat = Math.round((t - c.start) / beatLength(c.bpm));
        hits.push({ slot, sound, chord: chordAtBeat(beat), at: t, beat });
      }
      r.last = t;
      t = beatAfter(old, cur, t);
    }
    if (t >= end) held.delete(slot);
  }
  return hits;
}
