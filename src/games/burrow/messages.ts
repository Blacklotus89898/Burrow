import type { Body } from './physics.ts';
import { type Change, type Input, type Player, type Slot, SLOTS } from './rules.ts';

/** What the server tells the page while Burrow is open. The page sends { i: Input }. */
export type BurrowMsg =
  | { t: 'world'; w: number; h: number }
  | { t: 'chunk'; cx: number; cy: number; data: string }
  | {
      t: 'step';
      ack: number;
      me: { body: Body; slots: Slot[]; dig: Player['dig'] };
      others: { name: string; x: number; y: number }[];
      changes: Change[];
    };

const whole = (v: unknown, max: number): v is number => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) <= max;

function cell(v: unknown): [number, number] | null | undefined {
  if (v === null) return null;
  if (!Array.isArray(v) || v.length !== 2 || !whole(v[0], 65535) || !whole(v[1], 65535)) return undefined;
  return [v[0], v[1]];
}

/** Checks an input from a browser. Returns null for anything that is not exactly right. */
export function parseInput(m: any): Input | null {
  const i = m?.i;
  if (typeof i !== 'object' || i === null) return null;
  const { seq, left, right, jump, slot } = i;
  if (typeof left !== 'boolean' || typeof right !== 'boolean' || typeof jump !== 'boolean') return null;
  if (!whole(seq, Number.MAX_SAFE_INTEGER) || !whole(slot, SLOTS - 1)) return null;
  const dig = cell(i.dig);
  const place = cell(i.place);
  if (dig === undefined || place === undefined) return null;
  return { seq, left, right, jump, slot, dig, place };
}

export function toB64(data: Uint8Array): string {
  let s = '';
  for (const byte of data) s += String.fromCharCode(byte);
  return btoa(s);
}

export function fromB64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
