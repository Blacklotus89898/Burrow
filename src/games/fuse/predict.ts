import type { FuseMsg } from './messages.ts';
import { type Act, type Bomb, type Fighter, FUSE, Round } from './rules.ts';

/**
 * Shows the own walking and the own bomb at once. Every answer of the server sets the round
 * back to the server's state, and the acts that the server has not used yet are repeated.
 */
export class Guess {
  private round: Round | null = null;
  private you = -1;
  private waiting: Act[] = [];
  private sure: Bomb[] = [];

  get me(): Fighter | null {
    return this.round?.fighters[this.you] ?? null;
  }

  /** What to draw: the server's bombs, and own ones that the server does not know yet. */
  bombs(): Bomb[] {
    const own = this.round?.bombs.filter((b) => b.owner === this.you && !this.sure.some((s) => s.x === b.x && s.y === b.y));
    return [...this.sure, ...(own ?? [])];
  }

  forget(): void {
    this.waiting = [];
  }

  local(a: Act): void {
    if (!this.me) return;
    this.waiting.push(a);
    this.apply(a);
  }

  server(m: FuseMsg): void {
    this.you = m.you;
    this.sure = m.round?.bombs ?? [];
    if (m.phase !== 'round' || !m.round) {
      this.round = null;
      this.waiting = [];
      return;
    }
    this.waiting = this.waiting.filter((a) => a.seq > m.ack);
    this.round ??= new Round(0, []);
    this.round.cells = Uint8Array.from(m.round.cells, Number);
    this.round.fighters = structuredClone(m.round.fighters);
    this.round.bombs = structuredClone(m.round.bombs);
    if (!this.me) this.waiting = []; // now a watcher
    for (const a of this.waiting) this.apply(a);
  }

  private apply(a: Act): void {
    const r = this.round!;
    r.act(this.you, a);
    // A bomb that has exploded on the server by then does not stop anybody.
    for (const b of r.bombs) b.age++;
    r.bombs = r.bombs.filter((b) => b.age < FUSE);
  }
}
