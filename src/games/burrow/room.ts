import type { Room, Send } from '../../shared/room.ts';
import type { Game } from './game.ts';
import { parseInput } from './messages.ts';

/** Connects the game to the arcade. A player who leaves keeps their place and items, however they left. */
export class BurrowRoom implements Room {
  constructor(private game: Game) {}

  join(name: string, send: Send): void {
    send({ t: 'world', w: this.game.world.w, h: this.game.world.h });
    this.game.join(name, send);
  }

  leave(name: string): void {
    this.game.leave(name);
  }

  input(name: string, m: unknown): boolean {
    const i = parseInput(m);
    if (i) this.game.input(name, i);
    return i !== null;
  }

  step(): void {
    this.game.step();
  }
}
