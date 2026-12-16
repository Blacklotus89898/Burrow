import { B } from '../shared/blocks.ts';

/** All pictures are drawn here by code: original 16x16 pixel art. */
export const T = 16;
export const VARIANTS = 4;

type Paint = (x: number, y: number, w: number, h: number, color: string) => void;

function random(seed: number): () => number {
  let s = seed * 7919 + 17;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

function speckle(p: Paint, r: () => number, base: string, colors: string[], n: number): void {
  p(0, 0, T, T, base);
  for (let i = 0; i < n; i++) p(Math.floor(r() * 15), Math.floor(r() * 16), r() < 0.5 ? 2 : 1, 1, colors[i % colors.length]);
}

function dirt(p: Paint, r: () => number): void {
  speckle(p, r, '#8a5a3a', ['#75492d', '#9c6b47', '#6a4128'], 26);
  p(Math.floor(r() * 12), 3 + Math.floor(r() * 10), 2, 2, '#a98260');
}

function stone(p: Paint, r: () => number): void {
  speckle(p, r, '#757a88', ['#686d7b', '#828896'], 18);
  for (let i = 0; i < 3; i++) {
    const x = Math.floor(r() * 10);
    const y = 2 + i * 5 + Math.floor(r() * 3);
    p(x, y, 4 + Math.floor(r() * 3), 1, '#585d6b');
    p(x + 1, y - 1, 3, 1, '#8f95a3');
  }
}

function ore(p: Paint, r: () => number, dark: string, mid: string, shine: string): void {
  stone(p, r);
  for (let i = 0; i < 4; i++) {
    const x = 1 + (i % 2) * 7 + Math.floor(r() * 4);
    const y = 1 + (i >> 1) * 7 + Math.floor(r() * 4);
    p(x, y, 3, 3, dark);
    p(x, y, 2, 2, mid);
    p(x, y, 1, 1, shine);
  }
}

const PICTURES: Partial<Record<B, (p: Paint, r: () => number) => void>> = {
  [B.Grass](p, r) {
    dirt(p, r);
    p(0, 0, T, 4, '#58a843');
    p(0, 0, T, 1, '#83cf5c');
    for (let x = 0; x < T; x++) if (r() < 0.6) p(x, 4, 1, 1 + Math.floor(r() * 2), '#478c37');
    for (let i = 0; i < 5; i++) p(Math.floor(r() * 16), 1 + Math.floor(r() * 2), 1, 1, '#6dbb4e');
  },
  [B.Dirt]: dirt,
  [B.Stone]: stone,
  [B.Sand](p, r) {
    speckle(p, r, '#e3cd8e', ['#d4bb78', '#f0deab', '#c9ad69'], 22);
  },
  [B.Wood](p, r) {
    p(3, 0, 10, T, '#6f4a2c');
    p(3, 0, 2, T, '#54361f');
    p(11, 0, 2, T, '#5f3e25');
    for (let i = 0; i < 5; i++) p(6 + Math.floor(r() * 4), Math.floor(r() * 13), 1, 3, '#8a613c');
  },
  [B.Leaves](p, r) {
    p(0, 0, T, T, '#3c8a3e');
    for (let i = 0; i < 26; i++) {
      p(Math.floor(r() * 15), Math.floor(r() * 15), 2, 2, ['#2f7236', '#4da148', '#63b555', '#2a6531'][i % 4]);
    }
  },
  [B.Plank](p, r) {
    p(0, 0, T, T, '#b98650');
    for (let y = 0; y < T; y += 8) {
      p(0, y, T, 1, '#d0a06a');
      p(0, y + 7, T, 1, '#80562f');
      p(y ? 11 : 4, y, 1, 8, '#80562f');
      for (let i = 0; i < 3; i++) p(Math.floor(r() * 12), y + 2 + Math.floor(r() * 4), 3, 1, '#a57441');
    }
  },
  [B.Torch](p) {
    p(7, 7, 2, 9, '#80562f');
    p(7, 7, 1, 9, '#a57441');
    p(6, 3, 4, 4, '#ff9a2e');
    p(7, 1, 2, 5, '#ffd257');
    p(7, 4, 2, 2, '#fff3c4');
  },
  [B.Coal](p, r) {
    ore(p, r, '#1d2029', '#2f3440', '#545b6b');
  },
  [B.Iron](p, r) {
    ore(p, r, '#a0603f', '#d18a5f', '#f3c5a2');
  },
  [B.Gold](p, r) {
    ore(p, r, '#b8861b', '#f2c230', '#fff2a3');
  },
  [B.Bedrock](p, r) {
    speckle(p, r, '#2b2838', ['#1d1b28', '#3c384d', '#141320'], 40);
  },
};

export type Atlas = HTMLCanvasElement;

/** One row per block, VARIANTS pictures wide. */
export function makeAtlas(): Atlas {
  const c = document.createElement('canvas');
  c.width = T * VARIANTS;
  c.height = T * (B.Bedrock + 1);
  const g = c.getContext('2d')!;
  for (let b = B.Grass; b <= B.Bedrock; b++) {
    for (let v = 0; v < VARIANTS; v++) {
      PICTURES[b]!((x, y, w, h, color) => {
        const x1 = Math.min(x + w, T);
        g.fillStyle = color;
        g.fillRect(v * T + x, b * T + y, x1 - x, Math.min(y + h, T) - y);
      }, random(b * 31 + v + 1));
    }
  }
  return c;
}

const SHIRTS = ['#d9534a', '#4a90d9', '#57a85a', '#b565c9', '#e0913a', '#3fb3ad', '#d66a9a', '#8d8fe0'];

export function shirt(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SHIRTS[h % SHIRTS.length];
}

/** A small miner, 12 wide and 29 high. (x, y) = middle of the feet. */
export function drawPlayer(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  o: { name: string; flip: boolean; walk: number; air: boolean; swing: number },
): void {
  g.save();
  g.translate(x, y);
  if (o.flip) g.scale(-1, 1);
  const p = (px: number, py: number, w: number, h: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(px, py, w, h);
  };
  const color = shirt(o.name);
  const leg = o.air ? 2 : Math.round(Math.sin(o.walk) * 3);
  p(-3 - leg, -9, 3, 8, '#2f3a5c');
  p(-3 - leg, -2, 4, 2, '#4a3323');
  p(0 + leg, -9, 3, 8, '#3d4a73');
  p(0 + leg, -2, 4, 2, '#5c412d');
  p(-4, -18, 8, 9, color);
  p(-4, -18, 2, 9, '#00000030');
  p(-4, -10, 8, 1, '#3a2a1c');
  p(-4, -25, 8, 7, '#f0c39a');
  p(-4, -25, 2, 7, '#8a5a35');
  p(2, -23, 1, 2, '#20222e');
  p(-5, -29, 9, 4, '#f2c230');
  p(-5, -26, 11, 1, '#c99a1c');
  p(3, -29, 3, 3, '#fff6cf');
  g.translate(0, -16);
  g.rotate(o.swing > 0 ? -1.9 + Math.sin(o.swing) * 0.8 : -leg * 0.12);
  p(-1, 0, 3, 8, color);
  p(-1, 6, 3, 3, '#f0c39a');
  if (o.swing > 0) {
    p(0, 8, 1, 7, '#80562f');
    p(-3, 13, 7, 2, '#b9c0cf');
  }
  g.restore();
}
