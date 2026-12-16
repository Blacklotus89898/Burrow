import { random } from '../../shared/random.ts';
import { type Dir, DIRS, walk } from './walk.ts';

export type { Dir } from './walk.ts';

export const W = 15;
export const H = 13;
/** All times are in steps; there are 20 per second. */
export const FUSE = 50;
export const FLAME = 10;
/** A flame starts to hurt 150 ms late, so that everybody has seen it. */
export const HURT_FROM = 3;
export const ROUND = 2400;
export const CLOSE_FROM = 1800;
export const CLOSE_EVERY = 4;

export enum C { Floor, Pillar, Block, Wall }
export enum P { Bomb, Blast, Speed }

const MAX_BOMBS = 6;
const MAX_BLAST = 7;
const SPEED = 0.17;
const FASTER = 0.025;
const MAX_SPEED = SPEED + 3 * FASTER;
const BLOCKS = 0.75;
const GIFTS = 0.35;

export interface Act {
  seq: number;
  dir: Dir;
  bomb: boolean;
}
export interface Fighter {
  name: string;
  x: number;
  y: number;
  dir: Dir;
  bombs: number;
  blast: number;
  speed: number;
  out: boolean;
}
export interface Bomb {
  x: number;
  y: number;
  owner: number;
  age: number;
  blast: number;
}
export interface Flame {
  x: number;
  y: number;
  age: number;
}
export interface Gift {
  x: number;
  y: number;
  p: P;
}

const STARTS = [[1, 1], [W - 2, H - 2], [W - 2, 1], [1, H - 2]];

/** The inner cells from the corner clockwise to the middle: the order in which they close. */
export const closingOrder: [number, number][] = (() => {
  const out: [number, number][] = [];
  for (let l = 1, r = W - 2, t = 1, b = H - 2; l <= r && t <= b; l++, r--, t++, b--) {
    for (let x = l; x <= r; x++) out.push([x, t]);
    for (let y = t + 1; y <= b; y++) out.push([r, y]);
    if (b > t) for (let x = r - 1; x >= l; x--) out.push([x, b]);
    if (r > l) for (let y = b - 1; y > t; y--) out.push([l, y]);
  }
  return out;
})();

/** The cells that a bomb burns, and the blocks among them, which stop the blast. */
export function reach(cells: ArrayLike<number>, b: { x: number; y: number; blast: number }): { x: number; y: number }[] {
  const out = [{ x: b.x, y: b.y }];
  for (const [dx, dy] of DIRS.slice(1)) {
    for (let n = 1; n <= b.blast; n++) {
      const x = b.x + dx * n;
      const y = b.y + dy * n;
      const c = cells[y * W + x];
      if (c === C.Pillar || c === C.Wall) break;
      out.push({ x, y });
      if (c === C.Block) break;
    }
  }
  return out;
}

const near = (f: { x: number; y: number }, c: { x: number; y: number }) => Math.round(f.x) === c.x && Math.round(f.y) === c.y;

/** One round: the field, the fighters and all rules. Knows nothing about people, bots or pages. */
export class Round {
  cells = new Uint8Array(W * H);
  fighters: Fighter[];
  bombs: Bomb[] = [];
  flames: Flame[] = [];
  gifts: Gift[] = [];
  tick = 0;
  private next: () => number;

  constructor(seed: number, names: string[]) {
    this.next = random(seed);
    this.fighters = names.map((name, i) => ({
      name, x: STARTS[i][0], y: STARTS[i][1], dir: 0, bombs: 1, blast: 2, speed: SPEED, out: false,
    }));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const edge = x === 0 || y === 0 || x === W - 1 || y === H - 1;
        const free = STARTS.some(([sx, sy]) => Math.abs(sx - x) + Math.abs(sy - y) <= 1);
        const c = edge ? C.Wall : x % 2 === 0 && y % 2 === 0 ? C.Pillar : !free && this.next() < BLOCKS ? C.Block : C.Floor;
        this.cells[y * W + x] = c;
      }
    }
  }

  /** What a broken block leaves behind. Decided only when it breaks, so nobody can know it before. */
  drop(): P | null {
    const n = this.next();
    return n < GIFTS ? Math.floor((n / GIFTS) * 3) : null;
  }

  blocked = (x: number, y: number): boolean =>
    this.cells[y * W + x] !== C.Floor || this.bombs.some((b) => b.x === x && b.y === y);

  act(n: number, a: Act): void {
    const f = this.fighters[n];
    if (f.out) return;
    if (a.bomb) this.place(n);
    f.dir = a.dir;
    walk(f, a.dir, this.blocked);
  }

  step(): void {
    this.tick++;
    this.close();
    for (const f of this.flames) f.age++;
    this.flames = this.flames.filter((f) => f.age < FLAME);
    for (const b of this.bombs) b.age++;
    this.explode();
    for (const f of this.fighters) {
      if (f.out) continue;
      if (this.flames.some((fl) => fl.age >= HURT_FROM && near(f, fl))) f.out = true;
      else this.take(f);
    }
  }

  knockOut(n: number): void {
    this.fighters[n].out = true;
  }

  /** undefined = the round goes on, null = a draw, otherwise the number of the winner. */
  result(): number | null | undefined {
    const left = this.fighters.flatMap((f, i) => (f.out ? [] : [i]));
    return left.length > 1 ? undefined : (left[0] ?? null);
  }

  private place(n: number): void {
    const f = this.fighters[n];
    const x = Math.round(f.x);
    const y = Math.round(f.y);
    if (this.bombs.filter((b) => b.owner === n).length >= f.bombs) return;
    if (this.bombs.some((b) => b.x === x && b.y === y)) return;
    this.bombs.push({ x, y, owner: n, age: 0, blast: f.blast });
  }

  private take(f: Fighter): void {
    for (const g of this.gifts.filter((g) => near(f, g))) {
      if (g.p === P.Bomb) f.bombs = Math.min(MAX_BOMBS, f.bombs + 1);
      if (g.p === P.Blast) f.blast = Math.min(MAX_BLAST, f.blast + 1);
      if (g.p === P.Speed) f.speed = Math.min(MAX_SPEED, f.speed + FASTER);
    }
    this.gifts = this.gifts.filter((g) => !near(f, g));
  }

  private explode(): void {
    const now = this.bombs.filter((b) => b.age >= FUSE);
    if (!now.length) return;
    const burnt = new Map<number, { x: number; y: number }>();
    for (const b of now) {
      // now grows while we go: a bomb in the blast explodes in the same step.
      for (const c of reach(this.cells, b)) {
        burnt.set(c.y * W + c.x, c);
        for (const o of this.bombs) if (o.x === c.x && o.y === c.y && !now.includes(o)) now.push(o);
      }
    }
    this.bombs = this.bombs.filter((b) => !now.includes(b));
    this.gifts = this.gifts.filter((g) => !burnt.has(g.y * W + g.x));
    // Blocks go last: all bombs of one chain see the field as it was.
    for (const [i, c] of burnt) {
      this.flames.push({ ...c, age: 0 });
      if (this.cells[i] !== C.Block) continue;
      this.cells[i] = C.Floor;
      const p = this.drop();
      if (p !== null) this.gifts.push({ ...c, p });
    }
  }

  private close(): void {
    const n = this.tick - CLOSE_FROM;
    const at = n >= 0 && n % CLOSE_EVERY === 0 ? closingOrder[n / CLOSE_EVERY] : undefined;
    if (!at) return;
    const c = { x: at[0], y: at[1] };
    const not = (o: { x: number; y: number }) => !near(o, c);
    this.cells[c.y * W + c.x] = C.Wall;
    this.bombs = this.bombs.filter(not);
    this.gifts = this.gifts.filter(not);
    this.flames = this.flames.filter(not);
    for (const f of this.fighters) if (!not(f)) f.out = true;
  }
}
