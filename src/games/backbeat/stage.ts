import { TEMPO } from './beat.ts';
import { soundById } from './sounds.ts';
import { isStyle, type StyleId, styleOf } from './styles/index.ts';

export const SLOTS = 8;
const MAX_CODE = 200;
const CODE_TAG = 'bb3';
const TAG_2 = 'bb2'; // before styles: Dusk
const OLD_TAG = 'bb1'; // before places and modes
/** A style is one letter in a code, to keep codes short. */
const STYLE_LETTER: Record<StyleId, string> = { dusk: 'd', lofi: 'l', funk: 'f', chip: 'c' };
const letterStyle = (l: string): StyleId | null => {
  const id = (Object.keys(STYLE_LETTER) as StyleId[]).find((k) => STYLE_LETTER[k] === l);
  return id && isStyle(id) ? id : null;
};

export type Mode = 'loop' | 'hit' | 'gate';
export const MODES: readonly Mode[] = ['loop', 'hit', 'gate'];
/** Where the 8 characters stand on a new stage: back row, then front row. */
const HOME = [[15, 30], [38, 30], [62, 30], [85, 30], [15, 80], [38, 80], [62, 80], [85, 80]];

export type Slot = { sound: string | null; on: boolean; mute: boolean; solo: boolean; mode: Mode; x: number; y: number };
export type Stage = { style: StyleId; bpm: number; playing: boolean; slots: Slot[] };

export type StageMsg =
  | { t: 'put'; slot: number; sound: string | null }
  | { t: 'toggle'; slot: number }
  | { t: 'mute'; slot: number }
  | { t: 'solo'; slot: number }
  | { t: 'playing'; on: boolean }
  | { t: 'tempo'; bpm: number }
  | { t: 'style'; style: StyleId }
  | { t: 'mode'; slot: number; mode: Mode }
  | { t: 'move'; slot: number; x: number; y: number }
  | { t: 'load'; code: string };

const emptySlot = (i: number): Slot => ({ sound: null, on: true, mute: false, solo: false, mode: 'loop', x: HOME[i][0], y: HOME[i][1] });

export function newStage(): Stage {
  return { style: 'dusk', bpm: TEMPO.start, playing: true, slots: Array.from({ length: SLOTS }, (_, i) => emptySlot(i)) };
}

const isSlot = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < SLOTS;
const isTempo = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= TEMPO.min && (n as number) <= TEMPO.max;
const isPlace = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 100;
const isMode = (m: unknown): m is Mode => MODES.includes(m as Mode);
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
    case 'mode':
      if (!isSlot(msg.slot) || !isMode(msg.mode)) return false;
      s.slots[msg.slot].mode = msg.mode;
      return true;
    case 'move':
      if (!isSlot(msg.slot) || !isPlace(msg.x) || !isPlace(msg.y)) return false;
      s.slots[msg.slot].x = msg.x;
      s.slots[msg.slot].y = msg.y;
      return true;
    case 'playing':
      if (typeof msg.on !== 'boolean') return false;
      s.playing = msg.on;
      return true;
    case 'tempo':
      if (!isTempo(msg.bpm)) return false;
      s.bpm = msg.bpm;
      return true;
    case 'style':
      if (!isStyle(msg.style)) return false;
      s.style = msg.style;
      s.bpm = styleOf(msg.style).tempo;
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

/** Can be heard: has a sound, is on, not muted, and soloed if anything is. */
export function playable(s: Stage, slot: number): boolean {
  const x = s.slots[slot];
  if (!x?.sound || !x.on || x.mute) return false;
  return !s.slots.some((o) => o.solo) || x.solo;
}

/** Loops by itself at the next bar. */
export function audible(s: Stage, slot: number): boolean {
  return playable(s, slot) && s.slots[slot].mode === 'loop';
}

const MODE_LETTER: Record<Mode, string> = { loop: '', hit: 'h', gate: 'g' };

/** A short text for the whole stage, e.g. `bb2-100-p-b1@15.30-_@38.30-v4mh@62.30-...`. */
export function encode(s: Stage): string {
  const slots = s.slots.map((x) => (x.sound ?? '_') + (x.on ? '' : 'o') + (x.mute ? 'm' : '') + (x.solo ? 's' : '') + MODE_LETTER[x.mode] + `@${x.x}.${x.y}`);
  return [CODE_TAG, STYLE_LETTER[s.style], s.bpm, s.playing ? 'p' : 'x', ...slots].join('-');
}

const SLOT_CODE = /^(_|[a-z][0-9])(o?)(m?)(s?)$/;
const SLOT_CODE_2 = /^(_|[a-z][0-9])(o?)(m?)(s?)([hg]?)@([0-9]{1,3})\.([0-9]{1,3})$/;

/** null for anything that is not a code made by encode. */
export function decode(code: string): Stage | null {
  if (code.length > MAX_CODE) return null;
  let parts = code.trim().split('-');
  let style: StyleId = 'dusk';
  if (parts[0] === CODE_TAG) {
    const st = letterStyle(parts[1]);
    if (!st) return null;
    style = st;
    parts = [parts[0], ...parts.slice(2)];
  } else if (parts[0] !== TAG_2 && parts[0] !== OLD_TAG) return null;
  const old = parts[0] === OLD_TAG;
  if (parts.length !== 3 + SLOTS) return null;
  const bpm = Number(parts[1]);
  if (!/^[0-9]+$/.test(parts[1]) || !isTempo(bpm) || (parts[2] !== 'p' && parts[2] !== 'x')) return null;
  const slots: Slot[] = [];
  const seen = new Set<string>();
  for (const [i, p] of parts.slice(3).entries()) {
    const m = (old ? SLOT_CODE : SLOT_CODE_2).exec(p);
    if (!m) return null;
    const mode: Mode = m[5] === 'h' ? 'hit' : m[5] === 'g' ? 'gate' : 'loop';
    const x = old ? HOME[i][0] : Number(m[6]);
    const y = old ? HOME[i][1] : Number(m[7]);
    if (!isPlace(x) || !isPlace(y)) return null;
    const sound = m[1] === '_' ? null : m[1];
    if (sound !== null && (!isSound(sound) || seen.has(sound))) return null;
    if (sound) seen.add(sound);
    slots.push({ sound, on: !m[2], mute: !!m[3], solo: !!m[4], mode, x, y });
  }
  return { style, bpm, playing: parts[2] === 'p', slots };
}
