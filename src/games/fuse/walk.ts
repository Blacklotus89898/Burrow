/** 0 = stand still, then up, right, down, left. */
export type Dir = 0 | 1 | 2 | 3 | 4;
export const DIRS = [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0]] as const;

export interface Walker {
  x: number;
  y: number;
  /** Cells per step. */
  speed: number;
}

const LEAN = 0.1;

/**
 * One step. Walkers stay on lanes: at most one of x and y is between two cells. Near a
 * corner they slide to the lane they lean to, so that turning does not need exact timing.
 * The server and the page both use this, so it must not depend on anything else.
 */
export function walk(w: Walker, dir: Dir, blocked: (x: number, y: number) => boolean): void {
  if (!dir) return;
  const [dx, dy] = DIRS[dir];
  const along = dx ? 'x' : 'y';
  const across = dx ? 'y' : 'x';
  const sign = dx + dy;
  const cx = Math.round(w.x);
  const cy = Math.round(w.y);
  const off = w[across] - Math.round(w[across]);

  if (!blocked(cx + dx, cy + dy)) {
    const turn = Math.min(Math.abs(off), w.speed);
    w[across] = turn === Math.abs(off) ? Math.round(w[across]) : w[across] - Math.sign(off) * turn;
    w[along] += sign * (w.speed - turn);
    return;
  }
  const middle = Math.round(w[along]);
  const room = (middle - w[along]) * sign;
  if (room > 0) {
    w[along] = room <= w.speed ? middle : w[along] + sign * w.speed;
    return;
  }
  if (Math.abs(off) <= LEAN) return;
  const side = Math.sign(off);
  const [sx, sy] = dx ? [0, side] : [side, 0];
  if (!blocked(cx + sx, cy + sy) && !blocked(cx + dx + sx, cy + dy + sy)) {
    w[across] += side * Math.min(w.speed, 1 - Math.abs(off));
  }
}
