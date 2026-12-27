import type { LobbyMsg, PlayerMsg, ServerMsg } from './protocol.ts';
import { type GameId, GAMES, type Room } from './room.ts';

const NEWS = 20; // steps: the game page treats a long silence as a lost connection

interface Person {
  send: (m: ServerMsg) => void;
  /** null = on the game page. */
  at: GameId | null;
}

/** Knows who is where, and carries messages between people and games. */
export class Hub {
  /** Games that had a fault. They stay closed until the server starts again. */
  readonly broken = new Set<GameId>();
  private persons = new Map<string, Person>();
  private tick = 0;

  constructor(private games: Partial<Record<GameId, Room>>) {
    for (const g of GAMES) {
      const room = games[g];
      if (room) room.eject = (names) => this.eject(names);
    }
  }

  enter(name: string, send: (m: ServerMsg) => void): void {
    this.persons.set(name, { send, at: null });
    this.news();
  }

  exit(name: string, lost: boolean): void {
    const p = this.persons.get(name);
    if (!p) return;
    this.persons.delete(name);
    if (p.at) this.leaveGame(name, p.at, lost);
    this.news();
  }

  /** false = a bad message: the connection must be closed. */
  message(name: string, m: PlayerMsg): boolean {
    const p = this.persons.get(name);
    if (!p) return true;
    if (m.t === 'play') {
      // Messages for a game that the player just left can still arrive.
      if (p.at !== m.game) return true;
      return this.guard(m.game, (room) => room.input(name, m.m)) ?? true;
    }
    const to = m.t === 'open' ? m.game : null;
    if (to === p.at && to !== null) return true;
    const from = p.at;
    p.at = null;
    if (from) this.leaveGame(name, from, false);
    if (to && this.games[to] && !this.broken.has(to)) {
      p.at = to;
      p.send({ t: 'opened', game: to });
      const send = (inner: object) => {
        if (this.persons.get(name) === p && p.at === to) p.send({ t: 'play', game: to, m: inner });
      };
      this.guard(to, (room) => room.join(name, send));
    }
    this.news();
    return true;
  }

  step(): void {
    for (const g of GAMES) this.guard(g, (room) => room.step());
    if (++this.tick % NEWS === 0) this.news();
  }

  /** Everybody on the server, also on the game page. */
  online(): string[] {
    return [...this.persons.keys()];
  }

  people(): Record<GameId, string[]> {
    const in_ = (g: GameId) => [...this.persons].filter(([, p]) => p.at === g).map(([n]) => n);
    return Object.fromEntries(GAMES.map((g) => [g, in_(g)])) as Record<GameId, string[]>;
  }

  private leaveGame(name: string, g: GameId, lost: boolean): void {
    this.guard(g, (room) => room.leave(name, lost));
  }

  /** Runs a piece of a game. A fault closes that game and nothing else. */
  private guard<T>(g: GameId, run: (room: Room) => T): T | undefined {
    const room = this.games[g];
    if (!room || this.broken.has(g)) return undefined;
    try {
      return run(room);
    } catch (e) {
      console.error(`${g} had a fault and is closed: ${(e as Error)?.stack ?? e}`);
      this.broken.add(g);
      this.eject(this.people()[g]);
      return undefined;
    }
  }

  private eject(names: string[]): void {
    for (const n of names) {
      const p = this.persons.get(n);
      if (p) p.at = null;
    }
    const lobby = this.lobby();
    for (const n of names) this.persons.get(n)?.send({ ...lobby, why: 'fault' });
    this.news(names);
  }

  private news(not: string[] = []): void {
    const lobby = this.lobby();
    for (const [n, p] of this.persons) if (!p.at && !not.includes(n)) p.send(lobby);
  }

  private lobby(): LobbyMsg {
    return { t: 'lobby', people: this.people(), closed: GAMES.filter((g) => !this.games[g] || this.broken.has(g)) };
  }
}

/** A closed game comes back with a restart. That waits until nobody plays another game. */
export function shouldRestart(hub: Hub): boolean {
  return hub.broken.size > 0 && GAMES.every((g) => hub.people()[g].length === 0);
}
