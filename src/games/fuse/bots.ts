import { random } from '../../shared/random.ts';
import { type Act, type Bomb, C, CLOSE_EVERY, CLOSE_FROM, closingOrder, type Dir, FLAME, FUSE, reach, type Round, W } from './rules.ts';
import { DIRS } from './walk.ts';

const NOTICE = 6; // steps before a bot sees the bomb of somebody else
const LOOK = 16; // cells a bot thinks ahead
const WALLS = 12; // closing cells that a bot sees coming
const TRIES = 5;
const SPARE = 8;
const REST = 3; // steps between two thoughts while it stands still

/** When a cell is deadly, in steps from now: [from, to). */
type Danger = Map<number, [number, number][]>;
interface Way {
  cell: number;
  moves: number;
  /** The first cell on the way; the own cell when the way starts with waiting. */
  first: number;
  safe: boolean;
}

/** Plays like a person: it only looks at the field, needs time to react, and is careless at times. */
export class Bot {
  private next: () => number;
  private target: number | null = null;
  private danger = false;
  private rest = 0;

  /** careless: how often it drops a bomb without a look for a way out. */
  constructor(seed: number, private careless = 0.005) {
    this.next = random(seed);
  }

  act(r: Round, n: number): Act {
    const f = r.fighters[n];
    const here = Math.round(f.y) * W + Math.round(f.x);
    const { danger, inDanger } = this.sees(r, n);
    const there = this.target;
    const arrived = there === here && Math.abs(f.x - (here % W)) + Math.abs(f.y - Math.floor(here / W)) < f.speed;
    const stuck = there !== null && there !== here && r.blocked(there % W, Math.floor(there / W));
    let bomb = false;
    const idle = there === null && (inDanger || this.rest-- <= 0);
    if (idle || arrived || stuck || (inDanger && !this.danger)) {
      this.rest = REST;
      bomb = this.plan(r, n, here, danger, inDanger);
    }
    this.danger = inDanger;
    return { seq: 0, dir: bomb ? 0 : this.toward(f, here), bomb };
  }

  /** The danger that this bot knows about now. */
  sees(r: Round, n: number): { danger: Danger; inDanger: boolean } {
    const f = r.fighters[n];
    const danger = dangers(r, r.bombs.filter((b) => b.owner === n || b.age >= NOTICE));
    return { danger, inDanger: danger.has(Math.round(f.y) * W + Math.round(f.x)) };
  }

  /** Chooses the next cell. Returns true to drop a bomb here. */
  private plan(r: Round, n: number, here: number, danger: Danger, inDanger: boolean): boolean {
    const f = r.fighters[n];
    const ways = search(r, here, f.speed, danger);
    this.target = null;
    if (inDanger) {
      const safe = ways.filter((w) => w.safe);
      const out = safe.length ? safe[0] : ways.at(-1); // the list starts with the nearest
      this.target = out && out.cell !== here ? out.first : null;
      return false;
    }

    const free = r.bombs.filter((b) => b.owner === n).length < f.bombs;
    const enemies = new Set(r.fighters.filter((o) => o !== f && !o.out).map((o) => Math.round(o.y) * W + Math.round(o.x)));
    const late = r.tick > CLOSE_FROM - 300;
    const worth = (w: Way) => {
      const x = w.cell % W;
      const y = Math.floor(w.cell / W);
      let gain = this.next() * 3;
      if (r.gifts.some((g) => g.x === x && g.y === y)) gain += 30;
      if (late) gain += closingOrder.findIndex((c) => c[0] === x && c[1] === y) / 4;
      let hits = 0;
      if (free) {
        for (const c of reach(r.cells, { x, y, blast: f.blast })) {
          const i = c.y * W + c.x;
          if (r.cells[i] === C.Block) hits += late ? 0 : 5;
          else if (enemies.has(i)) hits += 9;
        }
      }
      return { w, hits, worth: gain + hits - w.moves * 1.5 };
    };
    const best = ways.filter((w) => w.safe).map(worth).sort((a, b) => b.worth - a.worth);
    let tries = 0;
    for (const { w, hits } of best) {
      if (hits > 0) {
        const fine = this.next() < this.careless || this.canLeave(r, n, w.cell);
        if (!fine) {
          if (++tries >= TRIES) break;
          continue;
        }
        if (w.cell === here) return true;
      }
      this.target = w.cell === here ? null : w.first;
      return false;
    }
    return false;
  }

  /** Is there a way out after a bomb in this cell? With time to spare: corners and others slow a bot down. */
  private canLeave(r: Round, n: number, cell: number): boolean {
    const f = r.fighters[n];
    const bomb: Bomb = { x: cell % W, y: Math.floor(cell / W), owner: n, age: SPARE, blast: f.blast };
    const danger = dangers(r, [...r.bombs, bomb]);
    return search(r, cell, f.speed * 0.85, danger).some((w) => w.safe);
  }

  private toward(f: { x: number; y: number; speed: number }, here: number): Dir {
    if (this.target === null) return 0;
    const dx = (this.target % W) - (here % W);
    const dy = Math.floor(this.target / W) - Math.floor(here / W);
    if (dx || dy) return DIRS.findIndex((d) => d[0] === Math.sign(dx) && d[1] === Math.sign(dy)) as Dir;
    // Already in the cell: go on to its middle.
    const ox = (this.target % W) - f.x;
    const oy = Math.floor(this.target / W) - f.y;
    if (Math.abs(ox) + Math.abs(oy) < f.speed) return 0;
    return Math.abs(ox) > Math.abs(oy) ? (ox > 0 ? 2 : 4) : oy > 0 ? 3 : 1;
  }
}

function dangers(r: Round, bombs: Bomb[]): Danger {
  const out: Danger = new Map();
  const add = (cell: number, from: number, to: number) => {
    const list = out.get(cell);
    if (list) list.push([from, to]);
    else out.set(cell, [[from, to]]);
  };
  for (const f of r.flames) add(f.y * W + f.x, 0, FLAME - f.age);

  const list = bombs.map((b) => ({ b, at: FUSE - b.age, cells: reach(r.cells, b) })).sort((a, b) => a.at - b.at);
  for (let changed = true; changed; ) {
    changed = false;
    for (const one of list) {
      for (const other of list) {
        if (other.at > one.at && one.cells.some((c) => c.x === other.b.x && c.y === other.b.y)) {
          other.at = one.at;
          changed = true;
        }
      }
    }
  }
  for (const { at, cells } of list) for (const c of cells) add(c.y * W + c.x, at, at + FLAME + 1);

  const next = Math.max(0, Math.ceil((r.tick + 1 - CLOSE_FROM) / CLOSE_EVERY));
  for (let i = next; i < Math.min(next + WALLS, closingOrder.length); i++) {
    const at = CLOSE_FROM + i * CLOSE_EVERY - r.tick;
    if (at < WALLS * CLOSE_EVERY) add(closingOrder[i][1] * W + closingOrder[i][0], at, Infinity);
  }
  return out;
}

/** All cells that can be reached alive, the nearest first. Waiting for a fire to end counts as a move. */
function search(r: Round, from: number, speed: number, danger: Danger): Way[] {
  const perMove = 1 / speed;
  const blocked = r.cells.map((c) => (c === C.Floor ? 0 : 1));
  for (const b of r.bombs) blocked[b.y * W + b.x] = 1;
  const burns: ([number, number][] | undefined)[] = new Array(r.cells.length);
  for (const [cell, list] of danger) burns[cell] = list;
  const deadly = (cell: number, a: number, b: number) => {
    const list = burns[cell];
    if (list) for (const span of list) if (a < span[1] && b > span[0]) return true;
    return false;
  };
  const safeFrom = (cell: number, t: number) => !deadly(cell, t, Infinity);
  const start = { cell: from, moves: 0, first: from, safe: safeFrom(from, 0) };
  const found = new Map<number, Way>([[from, start]]);
  const seen = new Int8Array(r.cells.length).fill(-1); // the last move that came here
  let edge: Way[] = [start];
  for (let k = 0; k < LOOK && edge.length; k++) {
    const t = k * perMove;
    const nextEdge: Way[] = [];
    for (const { cell, first } of edge) {
      for (const [dx, dy] of DIRS) {
        const to = cell + dx + dy * W;
        if (seen[to] === k) continue;
        const stay = to === cell;
        if (!stay && blocked[to]) continue;
        if (!danger.size && found.has(to)) continue; // nothing to wait for
        if (stay ? deadly(cell, t, t + perMove) : deadly(cell, t, t + perMove * 0.7) || deadly(to, t + perMove * 0.3, t + perMove)) continue;
        seen[to] = k;
        const way = { cell: to, moves: k + 1, first: k === 0 ? to : first, safe: safeFrom(to, t + perMove) };
        nextEdge.push(way);
        const old = found.get(to);
        if (!old || (way.safe && !old.safe)) {
          found.delete(to);
          found.set(to, way);
        }
      }
    }
    edge = nextEdge;
  }
  return [...found.values()];
}
