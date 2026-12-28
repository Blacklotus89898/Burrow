import { barStart, beatStart, type Clock, clockAt, nextBar, nextBeat, type Part, TEMPO } from './beat.ts';
import { decode, type Stage, newStage, SLOTS } from './stage.ts';

/** Hits, Gates and play changes land at least this far ahead of server time (seconds). */
export const MARGIN = 0.2;
/** A tempo change waits longer: every page re-renders its sounds at the new tempo first. */
export const TEMPO_MARGIN = 1;
/** A style switch waits longer: every page renders the new style first. */
export const STYLE_MARGIN = 2;

/** Who holds each character; null = free. */
export type Claims = (string | null)[];
/** The shared stage: what everyone plays, on one clock in server seconds. */
/** playFrom: server time from which stage.playing holds (before it, the opposite).
 *  drop: server time of the start of a dropped bar (waiting or playing), or null. */
export type Online = { stage: Stage; clock: Clock; claims: Claims; oldClock: Clock | null; playFrom: number; drop: number | null };

export function newOnline(now: number): Online {
  return { stage: newStage(), clock: { start: now, bpm: TEMPO.start }, claims: Array(SLOTS).fill(null), oldClock: null, playFrom: now, drop: null };
}

const SLOT_MSGS = new Set(['put', 'toggle', 'mute', 'solo', 'mode', 'move']);
const OPEN_MSGS = new Set(['tempo', 'playing', 'load', 'style', 'switch', 'drop']);

/** The character a message is about, or null for one about the whole stage. */
export function slotOf(m: unknown): number | null {
  const msg = m as Record<string, unknown> | null;
  return msg && SLOT_MSGS.has(msg.t as string) && Number.isInteger(msg.slot) ? (msg.slot as number) : null;
}

const mine = (o: Online, name: string, slot: number) => o.claims[slot] === null || o.claims[slot] === name;

/** May this player send this? Characters need to be free or theirs; tempo, play and load are open. */
export function mayChange(o: Online, name: string, m: unknown): boolean {
  if (typeof m !== 'object' || m === null) return false;
  const msg = m as Record<string, unknown>;
  if (OPEN_MSGS.has(msg.t as string)) return true;
  const slot = slotOf(m);
  if (slot === null || slot < 0 || slot >= SLOTS || !mine(o, name, slot)) return false;
  if (msg.t === 'put' && msg.sound !== null) {
    const holder = o.stage.slots.findIndex((x) => x.sound === msg.sound);
    if (holder >= 0 && !mine(o, name, holder)) return false; // it would be taken from them
  }
  return true;
}

export function claimOnTouch(o: Online, name: string, slot: number): void {
  if (o.claims[slot] === null) o.claims[slot] = name;
}

/** Frees one of the player's characters, or all of them. */
export function letGo(o: Online, name: string, slot?: number): void {
  o.claims = o.claims.map((c, i) => (c === name && (slot === undefined || slot === i) ? null : c));
}

/** Loads a code into free characters and the player's own; others keep theirs. Not the tempo or style. */
export function loadShared(o: Online, name: string, code: string): boolean {
  const loaded = decode(code);
  if (!loaded) return false;
  const kept = new Set(o.stage.slots.filter((_, i) => !mine(o, name, i)).map((x) => x.sound));
  o.stage.slots = o.stage.slots.map((x, i) => {
    if (!mine(o, name, i)) return x;
    const y = loaded.slots[i];
    return { ...y, sound: y.sound && kept.has(y.sound) ? null : y.sound };
  });
  o.stage.playing = loaded.playing;
  return true;
}

/** When a press now plays, for everyone (server seconds): the next beat MARGIN ahead, on the
 *  tempo that is playing then (old until a new tempo starts). */
export function pressAt(old: Clock | null, cur: Clock, now: number): number {
  const c = clockAt(old, cur, now + MARGIN);
  return beatStart(c, nextBeat(c, now + MARGIN));
}

/** The clock for a new tempo, style or part: it starts on a bar line of the old one, margin ahead. */
export function retime(c: Clock, bpm: number, now: number, margin = TEMPO_MARGIN, style = c.style, part: Part | undefined = c.part): Clock {
  return { start: barStart(c, nextBar(c, now + margin)), bpm, ...(style && { style }), ...(part === 'chorus' && { part }) };
}

/** A drop lands on the first bar line at least TEMPO_MARGIN ahead, on the clock playing then. */
export function dropAt(old: Clock | null, cur: Clock, now: number): number {
  const c = clockAt(old, cur, now + TEMPO_MARGIN);
  return barStart(c, nextBar(c, now + TEMPO_MARGIN));
}

/** Start or stop lands on the first bar line at least MARGIN ahead, on the tempo playing then. */
export function playAt(old: Clock | null, cur: Clock, now: number): number {
  const c = clockAt(old, cur, now + MARGIN);
  return barStart(c, nextBar(c, now + MARGIN));
}
