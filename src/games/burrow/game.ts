import { isFree } from './physics.ts';
import { InputQueue } from '../../shared/queue.ts';
import { type BurrowMsg, toB64 } from './messages.ts';
import { applyInput, type Change, type Input, NEUTRAL, type Player, type Slot, startingSlots } from './rules.ts';
import { CHUNK, type World } from './world.ts';
import { spawnPoint } from './worldgen.ts';

const CHUNKS_AROUND = 2;

export interface SavedPlayer {
  name: string;
  x: number;
  y: number;
  slots: Slot[];
}

type Send = (m: BurrowMsg) => void;

interface Online {
  player: Player;
  send: Send;
  inputs: InputQueue<Input>;
  chunks: Set<string>;
}

/** All game rules and state. Knows nothing about sockets, files or the screen. */
export class Game {
  /** True when something changed since the last save. The saver clears it. */
  dirty = false;
  private saved = new Map<string, SavedPlayer>();
  private active = new Map<string, Online>();

  constructor(
    readonly world: World,
    saved: SavedPlayer[] = [],
  ) {
    for (const s of saved) this.saved.set(s.name, s);
  }

  join(name: string, send: Send): void {
    this.leave(name);
    const old = this.saved.get(name);
    const at = old ?? spawnPoint(this.world);
    let y = at.y;
    while (y > 0 && !isFree(this.world, at.x, y)) y = Math.ceil(y) - 1;
    this.active.set(name, {
      player: {
        name,
        body: { x: at.x, y, vx: 0, vy: 0, grounded: false },
        slots: structuredClone(old?.slots ?? startingSlots()),
        dig: null,
      },
      send,
      inputs: new InputQueue(),
      chunks: new Set(),
    });
    this.dirty = true;
  }

  leave(name: string): void {
    const o = this.active.get(name);
    if (!o) return;
    this.saved.set(name, toSaved(o));
    this.active.delete(name);
    this.dirty = true;
  }

  input(name: string, i: Input): void {
    this.active.get(name)?.inputs.push(i);
  }

  step(): void {
    const changes: Change[] = [];
    for (const o of this.active.values()) {
      for (const i of o.inputs.next(NEUTRAL)) this.apply(o, i, changes);
    }
    if (this.active.size > 0) this.dirty = true;

    const places = [...this.active.values()].map((o) => ({ name: o.player.name, x: o.player.body.x, y: o.player.body.y }));
    for (const o of this.active.values()) {
      // Changes go to chunks the player already had; a chunk sent now contains them.
      const seen = changes.filter((c) => o.chunks.has(key(Math.floor(c.x / CHUNK), Math.floor(c.y / CHUNK))));
      this.sendChunks(o);
      const { body, slots, dig } = o.player;
      o.send({
        t: 'step',
        ack: o.inputs.ack,
        me: { body, slots, dig },
        others: places.filter((p) => p.name !== o.player.name),
        changes: seen,
      });
    }
  }

  online(): string[] {
    return [...this.active.keys()];
  }

  /** Everybody who ever joined, with the newest position and items. */
  players(): SavedPlayer[] {
    const all = new Map(this.saved);
    for (const [name, o] of this.active) all.set(name, toSaved(o));
    return [...all.values()];
  }

  private apply(o: Online, i: Input, changes: Change[]): void {
    const others = [...this.active.values()].filter((x) => x !== o).map((x) => x.player.body);
    changes.push(...applyInput(this.world, o.player, i, others));
  }

  private sendChunks(o: Online): void {
    const mx = Math.floor(o.player.body.x / CHUNK);
    const my = Math.floor(o.player.body.y / CHUNK);
    for (let cy = my - CHUNKS_AROUND; cy <= my + CHUNKS_AROUND; cy++) {
      for (let cx = mx - CHUNKS_AROUND; cx <= mx + CHUNKS_AROUND; cx++) {
        if (!this.world.inside(cx * CHUNK, cy * CHUNK) || o.chunks.has(key(cx, cy))) continue;
        o.chunks.add(key(cx, cy));
        o.send({ t: 'chunk', cx, cy, data: toB64(this.world.chunk(cx, cy)) });
      }
    }
  }
}

const key = (cx: number, cy: number) => `${cx},${cy}`;

function toSaved(o: Online): SavedPlayer {
  const { name, body, slots } = o.player;
  return { name, x: body.x, y: body.y, slots: structuredClone(slots) };
}
