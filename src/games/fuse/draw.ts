import { type Bomb, C, type Dir, FLAME, type Flame, FUSE, type Gift, H, P, W } from './rules.ts';

/** All pictures are drawn here by code: original pixel art, 16 pixels per cell. */
const T = 16;
/** Colours of the 4 seats. Each seat also has its own hat, so colour is never the only sign. */
export const COLORS = ['#ff6b5e', '#4fb8ff', '#ffd257', '#7be07b'];
const DARK = ['#b93a36', '#2a78b8', '#bf8f22', '#3f9a48'];
const FALL = 700; // ms

export interface Figure {
  seat: number;
  name: string;
  x: number;
  y: number;
  dir: Dir;
  /** Cells walked, for the feet. */
  walk: number;
  /** ms since the fighter was knocked out; null = still in. */
  out: number | null;
}
export interface Scene {
  cells: string;
  /** Cells that close soon. */
  closing: Set<number>;
  bombs: Bomb[];
  flames: Flame[];
  gifts: Gift[];
  figures: Figure[];
}

type Paint = (x: number, y: number, w: number, h: number, color: string) => void;
function picture(w: number, h: number, draw: (p: Paint) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw((x, y, pw, ph, color) => {
    g.fillStyle = color;
    g.fillRect(x, y, pw, ph);
  });
  return c;
}
/** A round shape, row by row. */
function disc(p: Paint, cx: number, cy: number, r: number, color: string): void {
  for (let y = -r; y < r; y++) {
    const half = Math.round(Math.sqrt(r * r - (y + 0.5) ** 2));
    p(cx - half, cy + y, half * 2, 1, color);
  }
}

function tile(c: number, odd: boolean): HTMLCanvasElement {
  return picture(T, T, (p) => {
    if (c === C.Floor) {
      p(0, 0, T, T, odd ? '#3b4463' : '#40496b');
      p(3, 4, 2, 1, '#4b5580');
      p(10, 11, 3, 1, '#343c58');
    } else if (c === C.Block) {
      p(0, 0, T, T, '#8f5a35');
      p(1, 1, 14, 13, '#c98850');
      p(1, 1, 14, 2, '#e2a86c');
      p(1, 7, 14, 1, '#8f5a35');
      p(5, 3, 1, 4, '#a86c3f');
      p(10, 8, 1, 6, '#a86c3f');
      p(2, 4, 1, 1, '#5f3a20');
      p(13, 11, 1, 1, '#5f3a20');
    } else {
      const [base, light, dark] = c === C.Pillar ? ['#8089a8', '#a4adca', '#59617e'] : ['#5b6384', '#757ea3', '#3c435f'];
      p(0, 0, T, T, dark);
      p(0, 0, T, 13, base);
      p(0, 0, T, 2, light);
      p(0, 0, 1, 13, light);
      if (c === C.Pillar) p(4, 5, 8, 4, dark);
      else p(7, 2, 1, 11, dark);
    }
  });
}

const GIFT = (kind: P) =>
  picture(T, T, (p) => {
    p(1, 2, 14, 13, '#1d2236');
    p(2, 2, 12, 11, '#f4efe1');
    if (kind === P.Bomb) {
      disc(p, 8, 8, 3, '#2c3350');
      p(9, 3, 2, 2, '#ff6b5e');
    } else if (kind === P.Blast) {
      p(7, 3, 2, 9, '#ff7a3d');
      p(4, 6, 8, 3, '#ff7a3d');
      p(7, 7, 2, 1, '#ffe08a');
    } else {
      p(4, 4, 2, 2, '#2f9e6b');
      p(6, 6, 2, 2, '#2f9e6b');
      p(4, 8, 2, 2, '#2f9e6b');
      p(8, 4, 2, 2, '#2f9e6b');
      p(10, 6, 2, 2, '#2f9e6b');
      p(8, 8, 2, 2, '#2f9e6b');
    }
  });

const BOMB = [0, 1].map((big) =>
  picture(T, T, (p) => {
    disc(p, 8, 9, 5 + big, '#171a29');
    p(5, 6 - big, 2, 2, '#59617e');
    p(9, 2 - big, 1, 3, '#c98850');
    p(10, 1 - big, 2, 2, big ? '#fff3b0' : '#ff7a3d');
  }),
);

const TALL = 22;
/** Looks to the front, the side or the back; step 0 stands, 1 and 2 walk. */
function fighter(seat: number, dir: Dir, step: number): HTMLCanvasElement {
  const main = COLORS[seat];
  const dark = DARK[seat];
  return picture(T, TALL, (p) => {
    const y = TALL - T;
    p(3, y + 14, 10, 1, '#00000040');
    p(4, y + 12 - (step === 1 ? 1 : 0), 3, 3, '#2c3350');
    p(9, y + 12 - (step === 2 ? 1 : 0), 3, 3, '#2c3350');
    p(3, y + 7, 10, 6, main);
    p(3, y + 11, 10, 2, dark);
    p(2, y + 8, 1, 3, main);
    p(13, y + 8, 1, 3, main);
    p(3, y, 10, 7, dir === 1 ? dark : '#ffd9b0');
    if (dir === 0 || dir === 3) {
      p(5, y + 3, 2, 2, '#171a29');
      p(9, y + 3, 2, 2, '#171a29');
    }
    if (dir === 2) p(10, y + 3, 2, 2, '#171a29');
    if (dir === 4) p(4, y + 3, 2, 2, '#171a29');
    if (seat === 0) {
      // cap
      p(3, y - 2, 10, 3, main);
      p(dir === 4 ? 0 : 8, y, 8, 1, dark);
    } else if (seat === 1) {
      // pointed hat
      p(2, y - 1, 12, 2, dark);
      p(4, y - 3, 8, 2, main);
      p(6, y - 5, 4, 2, main);
      p(7, y - 6, 2, 1, '#f4efe1');
    } else if (seat === 2) {
      // crown
      p(3, y - 1, 10, 2, main);
      for (const x of [3, 7, 11]) p(x, y - 4, 2, 3, main);
      p(7, y - 1, 2, 1, '#ff6b5e');
    } else {
      // leaves
      p(3, y - 1, 10, 2, main);
      p(8, y - 4, 1, 3, dark);
      p(4, y - 5, 4, 2, main);
      p(9, y - 5, 4, 2, main);
    }
  });
}

const EMPTY = [...Array(W * H).keys()]
  .map((i) => {
    const [x, y] = [i % W, Math.floor(i / W)];
    return x === 0 || y === 0 || x === W - 1 || y === H - 1 ? C.Wall : x % 2 === 0 && y % 2 === 0 ? C.Pillar : C.Floor;
  })
  .join('');
export const NOTHING: Scene = { cells: EMPTY, closing: new Set(), bombs: [], flames: [], gifts: [], figures: [] };

export class Painter {
  private g: CanvasRenderingContext2D;
  private tiles = [C.Floor, C.Pillar, C.Block, C.Wall].map((c) => [tile(c, false), tile(c, true)]);
  private gifts = [P.Bomb, P.Blast, P.Speed].map(GIFT);
  private fighters = COLORS.map((_, s) => ([0, 1, 2, 3, 4] as Dir[]).map((d) => [0, 1, 2].map((n) => fighter(s, d, n))));

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
  }

  /** The field as large as fits into this many CSS pixels; every art pixel is the same whole number of screen pixels. */
  private fit(): number {
    const ratio = devicePixelRatio || 1;
    const box = this.canvas.parentElement!;
    const s = Math.max(1, Math.floor(Math.min((box.clientWidth * ratio) / (W * T), (box.clientHeight * ratio) / (H * T))));
    if (this.canvas.width !== W * T * s) {
      this.canvas.width = W * T * s;
      this.canvas.height = H * T * s;
    }
    const css = `${(W * T * s) / ratio}px`;
    if (this.canvas.style.width !== css) this.canvas.style.width = css;
    return s;
  }

  draw(scene: Scene, now: number): void {
    const { g } = this;
    const s = this.fit();
    g.imageSmoothingEnabled = false;
    const put = (img: HTMLCanvasElement, x: number, y: number) =>
      g.drawImage(img, Math.round(x * T * s), Math.round(y * T * s), img.width * s, img.height * s);
    const blink = now % 400 < 200;

    for (let i = 0; i < W * H; i++) {
      const x = i % W;
      const y = Math.floor(i / W);
      put(this.tiles[Number(scene.cells[i])][(x + y) % 2], x, y);
      if (blink && scene.closing.has(i)) {
        g.fillStyle = '#ff5a4a90';
        g.fillRect(x * T * s, y * T * s, T * s, T * s);
      }
    }
    for (const f of scene.gifts) put(this.gifts[f.p], f.x, f.y);
    for (const b of scene.bombs) {
      // Beats faster towards the end.
      const beat = b.age < FUSE - 15 ? 8 : 4;
      put(BOMB[Math.floor(b.age / beat) % 2], b.x, b.y);
    }
    this.flames(scene.flames, s);
    for (const f of [...scene.figures].sort((a, b) => a.y - b.y)) {
      if (f.out !== null && f.out > FALL) continue;
      const gone = (f.out ?? 0) / FALL;
      g.globalAlpha = 1 - gone;
      const step = f.walk === 0 ? 0 : 1 + (Math.floor(f.walk * 3) % 2);
      put(this.fighters[f.seat][f.out === null ? f.dir : 3][step], f.x, f.y - (TALL - T) / T - 0.1 - gone);
      g.globalAlpha = 1;
    }
    g.font = `700 ${Math.max(11, 5 * s)}px ui-monospace, Consolas, monospace`;
    g.textAlign = 'center';
    g.lineWidth = Math.max(2, s);
    g.strokeStyle = '#10131f';
    for (const f of scene.figures) {
      if (f.out !== null) continue;
      const x = (f.x + 0.5) * T * s;
      const y = (f.y - 0.55) * T * s;
      g.strokeText(f.name, x, y);
      g.fillStyle = COLORS[f.seat];
      g.fillText(f.name, x, y);
    }
  }

  private flames(list: Flame[], s: number): void {
    const at = new Set(list.map((f) => f.y * W + f.x));
    for (const f of list) {
      const i = f.y * W + f.x;
      const thin = Math.round((f.age / FLAME) * 4);
      for (const [color, inset] of [['#ff7a3d', 1], ['#ffd257', 3], ['#fff3b0', 5]] as const) {
        const a = Math.min(7, inset + thin);
        const size = T - 2 * a;
        const cell = (x: number, y: number, w: number, h: number) => {
          this.g.fillStyle = color;
          this.g.fillRect((f.x * T + x) * s, (f.y * T + y) * s, w * s, h * s);
        };
        cell(a, a, size, size);
        if (at.has(i - 1)) cell(0, a, a, size);
        if (at.has(i + 1)) cell(T - a, a, a, size);
        if (at.has(i - W)) cell(a, 0, size, a);
        if (at.has(i + W)) cell(a, T - a, size, a);
      }
    }
  }
}
