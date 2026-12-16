import { random } from '../../shared/random.ts';
import type { Room, Send } from '../../shared/room.ts';
import { Match, SEATS } from './match.ts';
import { parseFuse } from './messages.ts';

const log = (e: unknown) => console.error(`a bomber room had a fault and is closed: ${(e as Error)?.stack ?? e}`);

/** All rooms of the bomber game. A fault closes only the room that has it. */
export class FuseRooms implements Room {
  rooms: Match[] = [];
  eject?: (names: string[]) => void;
  private next: () => number;

  constructor(seed: number, private onFault: (e: unknown) => void = log) {
    this.next = random(seed);
  }

  join(name: string, send: Send): void {
    let room = this.of(name) ?? this.rooms.find((r) => r.people.size < SEATS);
    if (!room) this.rooms.push((room = new Match(Math.floor(this.next() * 2 ** 32))));
    this.guard(room, (r) => r.join(name, send));
  }

  leave(name: string, lost: boolean): void {
    this.guard(this.of(name), (r) => r.leave(name, lost));
    this.closeEmpty();
  }

  input(name: string, m: unknown): boolean {
    const i = parseFuse(m);
    if (i) this.guard(this.of(name), (r) => r.input(name, i));
    return i !== null;
  }

  step(): void {
    for (const room of [...this.rooms]) this.guard(room, (r) => r.step());
    this.closeEmpty();
  }

  private of(name: string): Match | undefined {
    return this.rooms.find((r) => r.people.has(name));
  }

  private closeEmpty(): void {
    this.rooms = this.rooms.filter((r) => r.people.size > 0);
  }

  private guard(room: Match | undefined, run: (r: Match) => void): void {
    if (!room) return;
    try {
      run(room);
    } catch (e) {
      this.rooms = this.rooms.filter((r) => r !== room);
      this.onFault(e);
      // Who is away from this room may already be in another game.
      this.eject?.(room.present());
    }
  }
}
