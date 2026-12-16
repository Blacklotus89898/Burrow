import type { Act, Bomb, Dir, Fighter, Flame, Gift } from './rules.ts';

/** What the page sends. */
export type FuseInput = { t: 'act'; a: Act } | { t: 'ready'; on: boolean } | { t: 'bots'; on: boolean };

export type Phase = 'wait' | 'round' | 'end';
export interface Seat {
  name: string;
  bot: boolean;
  wins: number;
}

/** What the page gets in every step. */
export interface FuseMsg {
  t: 'state';
  phase: Phase;
  people: { name: string; ready: boolean; away: boolean }[];
  seats: Seat[];
  bots: boolean;
  /** Number of the last act that the server used. */
  ack: number;
  /** The own seat, or -1 while watching. Fighters have the numbers of their seats. */
  you: number;
  /** In the phase "end": who won the round (null = a draw), and the match if it is over. */
  winner?: string | null;
  match?: string;
  round?: { tick: number; cells: string; fighters: Fighter[]; bombs: Bomb[]; flames: Flame[]; gifts: Gift[] };
}

/** Checks a message from a browser. Returns null for anything that is not exactly right. */
export function parseFuse(m: any): FuseInput | null {
  if (typeof m !== 'object' || m === null) return null;
  if (m.t === 'ready' || m.t === 'bots') return typeof m.on === 'boolean' ? { t: m.t, on: m.on } : null;
  if (m.t !== 'act' || typeof m.a !== 'object' || m.a === null) return null;
  const { seq, dir, bomb } = m.a;
  if (!Number.isSafeInteger(seq) || seq < 0 || ![0, 1, 2, 3, 4].includes(dir) || typeof bomb !== 'boolean') return null;
  return { t: 'act', a: { seq, dir: dir as Dir, bomb } };
}
