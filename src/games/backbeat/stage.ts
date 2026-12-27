import { TEMPO } from './beat.ts';
import { soundById } from './sounds.ts';

export const SLOTS = 8;
const MAX_CODE = 200;
const CODE_TAG = 'bb1';

export type Slot = { sound: string | null; on: boolean; mute: boolean; solo: boolean };
export type Stage = { bpm: number; playing: boolean; slots: Slot[] };

export type StageMsg =
  | { t: 'put'; slot: number; sound: string | null }
  | { t: 'toggle'; slot: number }
  | { t: 'mute'; slot: number }
  | { t: 'solo'; slot: number }
  | { t: 'playing'; on: boolean }
  | { t: 'tempo'; bpm: number }
  | { t: 'load'; code: string };

const emptySlot = (): Slot => ({ sound: null, on: true, mute: false, solo: false });

export function newStage(): Stage {
  return { bpm: TEMPO.start, playing: true, slots: Array.from({ length: SLOTS }, emptySlot) };
}

const isSlot = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < SLOTS;
const isTempo = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= TEMPO.min && (n as number) <= TEMPO.max;
const isSound = (id: unknown): id is string => typeof id === 'string' && soundById(id) !== undefined;

/** Changes the stage by one message from a page. false = not a valid message; nothing changed. */
export function apply(s: Stage, m: unknown): boolean {
  if (typeof m !== 'object' || m === null) return false;
  const msg = m as Record<string, unknown>;
  switch (msg.t) {
    case 'put': {
      if (!isSlot(msg.slot) || (msg.sound !== null && !isSound(msg.sound))) return false;
      if (msg.sound !== null) for (const other of s.slots) if (other.sound === msg.sound) other.sound = null;
      s.slots[msg.slot].sound = msg.sound as string | null;
      return true;
    }
    case 'toggle':
    case 'mute':
    case 'solo': {
      if (!isSlot(msg.slot)) return false;
      const slot = s.slots[msg.slot];
      if (msg.t === 'toggle') slot.on = !slot.on;
      if (msg.t === 'mute') slot.mute = !slot.mute;
      if (msg.t === 'solo') slot.solo = !slot.solo;
      return true;
    }
    case 'playing':
      if (typeof msg.on !== 'boolean') return false;
      s.playing = msg.on;
      return true;
    case 'tempo':
      if (!isTempo(msg.bpm)) return false;
      s.bpm = msg.bpm;
      return true;
    case 'load': {
      const loaded = typeof msg.code === 'string' ? decode(msg.code) : null;
      if (!loaded) return false;
      Object.assign(s, loaded);
      return true;
    }
    default:
      return false;
  }
}

/** Plays at the next bar: has a sound, is on, not muted, and soloed if anything is. */
export function audible(s: Stage, slot: number): boolean {
  const x = s.slots[slot];
  if (!x?.sound || !x.on || x.mute) return false;
  return !s.slots.some((o) => o.solo) || x.solo;
}

/** A short text for the whole stage, e.g. `bb1-100-p-b1-_-v4m-...`. */
export function encode(s: Stage): string {
  const slots = s.slots.map((x) => (x.sound ?? '_') + (x.on ? '' : 'o') + (x.mute ? 'm' : '') + (x.solo ? 's' : ''));
  return [CODE_TAG, s.bpm, s.playing ? 'p' : 'x', ...slots].join('-');
}

const SLOT_CODE = /^(_|[a-z][0-9])(o?)(m?)(s?)$/;

/** null for anything that is not a code made by encode. */
export function decode(code: string): Stage | null {
  if (code.length > MAX_CODE) return null;
  const parts = code.trim().split('-');
  if (parts.length !== 3 + SLOTS || parts[0] !== CODE_TAG) return null;
  const bpm = Number(parts[1]);
  if (!/^[0-9]+$/.test(parts[1]) || !isTempo(bpm) || (parts[2] !== 'p' && parts[2] !== 'x')) return null;
  const slots: Slot[] = [];
  const seen = new Set<string>();
  for (const p of parts.slice(3)) {
    const m = SLOT_CODE.exec(p);
    if (!m) return null;
    const sound = m[1] === '_' ? null : m[1];
    if (sound !== null && (!isSound(sound) || seen.has(sound))) return null;
    if (sound) seen.add(sound);
    slots.push({ sound, on: !m[2], mute: !!m[3], solo: !!m[4] });
  }
  return { bpm, playing: parts[2] === 'p', slots };
}
