import type { Body } from '../games/burrow/physics.ts';
import { type Change, type Input, type Player, type Slot, SLOTS } from '../games/burrow/rules.ts';

/** Raise this when messages or rules change, so old pages are asked to reload. */
export const PROTOCOL = 1;
const MAX_MESSAGE = 4096;

export type JoinMsg = { t: 'join'; v: number; name: string; password: string; key?: string };
export type ClientMsg = JoinMsg | { t: 'input'; i: Input };

export type Refusal = 'password' | 'name' | 'taken' | 'full' | 'version' | 'wait';

export type ServerMsg =
  | { t: 'welcome'; name: string; key: string; w: number; h: number }
  | { t: 'refused'; why: Refusal }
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

/** Checks a message from a browser. Returns null for anything that is not exactly right. */
export function parseClient(raw: string): ClientMsg | null {
  if (raw.length > MAX_MESSAGE) return null;
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;

  if (m.t === 'join') {
    if (typeof m.name !== 'string' || typeof m.password !== 'string' || typeof m.v !== 'number') return null;
    if (m.key !== undefined && typeof m.key !== 'string') return null;
    const { v, name, password, key } = m;
    return { t: 'join', v, name, password, ...(key === undefined ? {} : { key }) };
  }

  if (m.t === 'input') {
    const i = m.i;
    if (typeof i !== 'object' || i === null) return null;
    const { seq, left, right, jump, slot } = i;
    if (typeof left !== 'boolean' || typeof right !== 'boolean' || typeof jump !== 'boolean') return null;
    if (!whole(seq, Number.MAX_SAFE_INTEGER) || !whole(slot, SLOTS - 1)) return null;
    const dig = cell(i.dig);
    const place = cell(i.place);
    if (dig === undefined || place === undefined) return null;
    return { t: 'input', i: { seq, left, right, jump, slot, dig, place } };
  }
  return null;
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
