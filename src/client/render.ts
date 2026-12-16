import { B, BLOCKS } from '../shared/blocks.ts';
import { inReach, type Player } from '../shared/rules.ts';
import { drawPlayer, makeAtlas, T, VARIANTS } from './art.ts';
import { computeLight, FULL } from './light.ts';
import type { Predictor } from './predict.ts';

export interface Figure {
  name: string;
  x: number;
  y: number;
  flip: boolean;
  walk: number;
  air: boolean;
  swing: number;
}

const MAX_WIDE = 100; // the server sends at least 64 blocks on each side

export class Renderer {
  private g: CanvasRenderingContext2D;
  readonly atlas = makeAtlas();
  private walls: HTMLCanvasElement;
  private shade = document.createElement('canvas');
  private shadeKey = '';
  private size = 32; // screen pixels per block
  private camX = 0;
  private camY = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d', { alpha: false })!;
    this.walls = document.createElement('canvas');
    this.walls.width = this.atlas.width;
    this.walls.height = this.atlas.height;
    const w = this.walls.getContext('2d')!;
    w.drawImage(this.atlas, 0, 0);
    w.globalCompositeOperation = 'source-atop';
    w.fillStyle = 'rgba(14, 14, 30, 0.62)';
    w.fillRect(0, 0, this.walls.width, this.walls.height);
  }

  /** Screen position (CSS pixels) to block position. */
  toWorld(px: number, py: number): { x: number; y: number } {
    const d = devicePixelRatio;
    return { x: (px * d) / this.size + this.camX, y: (py * d) / this.size + this.camY };
  }

  toScreen(x: number, y: number): { x: number; y: number } {
    const d = devicePixelRatio;
    return { x: ((x - this.camX) * this.size) / d, y: ((y - this.camY) * this.size) / d };
  }

  draw(p: Predictor, me: Figure, others: Figure[], aim: { x: number; y: number } | null): void {
    const { canvas, g } = this;
    const w = Math.round(innerWidth * devicePixelRatio);
    const h = Math.round(innerHeight * devicePixelRatio);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const zoom = Math.max(1, Math.round(h / (24 * T)), Math.ceil(w / (MAX_WIDE * T)));
    const size = (this.size = zoom * T);
    const across = w / size;
    const down = h / size;
    const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
    // Whole pixels, so that the picture does not shimmer while walking.
    this.camX = Math.round(clamp(me.x - across / 2, p.world.w - across) * size) / size;
    this.camY = Math.round(clamp(me.y - 1 - down / 2, p.world.h - down) * size) / size;
    g.imageSmoothingEnabled = false;

    this.sky(w, h);
    g.setTransform(zoom, 0, 0, zoom, -this.camX * size, -this.camY * size);
    const x0 = Math.floor(this.camX);
    const y0 = Math.floor(this.camY);
    const x1 = Math.ceil(this.camX + across);
    const y1 = Math.ceil(this.camY + down);
    this.blocks(p, x0, y0, x1, y1);
    for (const f of others) drawPlayer(g, f.x * T, f.y * T, f);
    drawPlayer(g, me.x * T, me.y * T, me);
    this.darkness(p, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    if (p.me) this.aim(p, p.me, aim);
    this.names([...others, me], size);
  }

  private sky(w: number, h: number): void {
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const top = g.createLinearGradient(0, 0, 0, h);
    top.addColorStop(0, '#4d9be0');
    top.addColorStop(1, '#bfe3f2');
    g.fillStyle = top;
    g.fillRect(0, 0, w, h);
    const u = this.size / 4;
    g.fillStyle = '#ffffffb0';
    for (let i = 0; i < 9; i++) {
      const span = w + 60 * u;
      const x = ((((i * 397 * u) / 3 - this.camX * u * 0.6 + performance.now() * 0.002 * u) % span) + span) % span - 30 * u;
      const y = (8 + ((i * 53) % 40)) * u - (this.camY - 130) * u * 0.25;
      g.fillRect(x, y, 22 * u, 3 * u);
      g.fillRect(x + 4 * u, y - 2 * u, 12 * u, 2 * u);
      g.fillRect(x + 3 * u, y + 3 * u, 15 * u, u);
    }
    for (const [speed, base, color] of [[0.25, 0.62, '#8fc4d8'], [0.45, 0.74, '#6fae9e']] as const) {
      g.fillStyle = color;
      for (let x = 0; x < w; x += u) {
        const at = (Math.round(x / u) + Math.floor(this.camX * 4 * speed)) * 0.03;
        const hill = Math.round((Math.sin(at) + Math.sin(at * 2.3 + 1) * 0.5) * 9) * u;
        const y = h * base - hill - (this.camY - 130) * u * speed;
        g.fillRect(x, y, u + 1, h - y);
      }
    }
  }

  private blocks(p: Predictor, x0: number, y0: number, x1: number, y1: number): void {
    const { g } = this;
    const w = p.world;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const b = w.get(x, y);
        const v = ((x * 73856093) ^ (y * 19349663)) & (VARIANTS - 1);
        if (!BLOCKS[b].solid) {
          const wall = w.wall(x, y);
          if (wall) g.drawImage(this.walls, v * T, wall * T, T, T, x * T, y * T, T, T);
        }
        if (b === B.Air) continue;
        if (b === B.Wood && (w.get(x - 1, y) === B.Leaves || w.get(x + 1, y) === B.Leaves)) {
          g.drawImage(this.atlas, v * T, B.Leaves * T, T, T, x * T, y * T, T, T);
        }
        g.drawImage(this.atlas, v * T, b * T, T, T, x * T, y * T, T, T);
        if (!BLOCKS[b].solid) continue;
        g.fillStyle = '#0a0c1470';
        if (!w.isSolid(x - 1, y)) g.fillRect(x * T, y * T, 1, T);
        if (!w.isSolid(x + 1, y)) g.fillRect(x * T + T - 1, y * T, 1, T);
        if (!w.isSolid(x, y + 1)) g.fillRect(x * T, y * T + T - 1, T, 1);
        if (b !== B.Grass && !w.isSolid(x, y - 1)) g.fillRect(x * T, y * T, T, 1);
      }
    }
  }

  private darkness(p: Predictor, x0: number, y0: number, w: number, h: number): void {
    const key = `${p.version},${x0},${y0},${w},${h}`;
    // One extra block on each side, so that the smooth edge is never visible.
    const W = w + 2;
    const H = h + 2;
    if (key !== this.shadeKey) {
      this.shadeKey = key;
      this.shade.width = W;
      this.shade.height = H;
      const s = this.shade.getContext('2d')!;
      const image = s.createImageData(W, H);
      const light = computeLight(p.world, x0 - 1, y0 - 1, W, H);
      for (let i = 0; i < light.length; i++) {
        image.data[i * 4 + 2] = 8;
        image.data[i * 4 + 3] = Math.round(250 * (1 - light[i] / FULL) ** 1.3);
      }
      s.putImageData(image, 0, 0);
    }
    this.g.imageSmoothingEnabled = true;
    this.g.drawImage(this.shade, (x0 - 1) * T, (y0 - 1) * T, W * T, H * T);
    this.g.imageSmoothingEnabled = false;
  }

  private aim(p: Predictor, me: Player, aim: { x: number; y: number } | null): void {
    const g = this.g;
    if (me.dig) {
      const { x, y, ticks } = me.dig;
      const share = ticks / BLOCKS[p.world.get(x, y)].digTicks;
      g.fillStyle = '#000000a0';
      const cracks = [[7, 6, 3, 1], [9, 7, 1, 4], [5, 7, 2, 1], [4, 8, 1, 3], [10, 10, 4, 1], [2, 11, 3, 1], [8, 2, 1, 4], [13, 11, 1, 3], [6, 12, 1, 3], [9, 1, 4, 1]];
      for (const [cx, cy, cw, ch] of cracks.slice(0, Math.ceil(share * cracks.length))) g.fillRect(x * T + cx, y * T + cy, cw, ch);
    }
    if (!aim || !p.world.inside(aim.x, aim.y)) return;
    g.strokeStyle = inReach(me.body, aim.x, aim.y) ? '#ffffffd0' : '#ffffff40';
    g.lineWidth = 0.75;
    g.strokeRect(aim.x * T + 0.4, aim.y * T + 0.4, T - 0.8, T - 0.8);
  }

  private names(all: Figure[], size: number): void {
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.font = `600 ${Math.round(size * 0.42)}px ui-monospace, Consolas, Menlo, monospace`;
    g.textAlign = 'center';
    for (const f of all) {
      const x = Math.round((f.x - this.camX) * size);
      const y = Math.round((f.y - this.camY - 2.1) * size);
      g.lineWidth = 3;
      g.strokeStyle = '#000000b0';
      g.strokeText(f.name, x, y);
      g.fillStyle = '#fff';
      g.fillText(f.name, x, y);
    }
  }
}
