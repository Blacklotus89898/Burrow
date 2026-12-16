import { B } from '../shared/blocks.ts';
import type { Body } from '../shared/physics.ts';
import { fromB64, type ServerMsg } from '../shared/protocol.ts';
import { applyInput, type Change, type Input, type Player } from '../shared/rules.ts';
import { World } from '../shared/world.ts';

/**
 * Shows the result of your own inputs at once. When the server answers, it goes back to
 * the server's state and repeats the inputs that the server has not used yet.
 */
export class Predictor {
  readonly world: World;
  me: Player | null = null;
  others: { name: string; x: number; y: number }[] = [];
  /** Goes up when a block changes, so that the light is computed again. */
  version = 0;
  private waiting: Input[] = [];
  private guessed: { x: number; y: number; was: B }[] = [];

  constructor(
    w: number,
    h: number,
    private name: string,
  ) {
    this.world = new World(w, h);
  }

  local(i: Input): void {
    if (!this.me) return;
    this.waiting.push(i);
    this.apply(i);
  }

  server(m: ServerMsg): void {
    if (m.t !== 'step' && m.t !== 'chunk') return;
    if (m.t === 'chunk' || m.changes.length || this.guessed.length) this.version++;

    while (this.guessed.length) {
      const g = this.guessed.pop()!;
      this.world.set(g.x, g.y, g.was);
    }
    if (m.t === 'chunk') {
      this.world.setChunk(m.cx, m.cy, fromB64(m.data));
      if (!this.before) return;
    } else {
      for (const c of m.changes) this.world.set(c.x, c.y, c.b);
      this.others = m.others;
      this.waiting = this.waiting.filter((i) => i.seq > m.ack);
      this.before = { name: this.name, ...m.me };
    }
    this.me = structuredClone(this.before);
    for (const i of this.waiting) this.apply(i);
  }

  /** Newest state confirmed by the server. */
  private before: Player | null = null;

  private apply(i: Input): void {
    const bodies: Body[] = this.others.map((o) => ({ x: o.x, y: o.y, vx: 0, vy: 0, grounded: true }));
    // Blocks an input can change are only the two it names, so remember those.
    const was = [i.dig, i.place].map((at) => at && { x: at[0], y: at[1], was: this.world.get(at[0], at[1]) });
    const changes: Change[] = applyInput(this.world, this.me!, i, bodies);
    if (!changes.length) return;
    this.version++;
    for (const c of changes) {
      const old = was.find((o) => o && o.x === c.x && o.y === c.y)!;
      if (!this.guessed.some((g) => g.x === c.x && g.y === c.y)) this.guessed.push(old);
    }
  }
}
