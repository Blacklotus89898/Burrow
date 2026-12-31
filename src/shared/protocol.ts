import { type GameId, GAMES } from './room.ts';

/** Raise this when messages or rules change, so old pages are asked to reload. */
export const PROTOCOL = 10;
const MAX_MESSAGE = 4096;

export type JoinMsg = { t: 'join'; v: number; name: string; password: string; key?: string };
/** m belongs to the game; the game checks it. */
export type PlayerMsg = { t: 'open'; game: GameId } | { t: 'menu' } | { t: 'play'; game: GameId; m: unknown };
export type ClientMsg = JoinMsg | PlayerMsg;

export type Refusal = 'password' | 'name' | 'taken' | 'full' | 'version' | 'wait';

export type LobbyMsg = { t: 'lobby'; people: Record<GameId, string[]>; closed: GameId[]; why?: 'fault' };
export type ServerMsg =
  | { t: 'welcome'; name: string; key: string }
  | { t: 'refused'; why: Refusal }
  | LobbyMsg
  | { t: 'opened'; game: GameId }
  | { t: 'play'; game: GameId; m: any };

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
  if (m.t === 'menu') return { t: 'menu' };
  if ((m.t !== 'open' && m.t !== 'play') || !GAMES.includes(m.game)) return null;
  return m.t === 'open' ? { t: 'open', game: m.game } : { t: 'play', game: m.game, m: m.m };
}
