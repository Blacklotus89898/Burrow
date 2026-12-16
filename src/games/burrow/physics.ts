import { STEP } from '../../shared/loop.ts';
import type { World } from './world.ts';

export const PLAYER_W = 0.75;
export const PLAYER_H = 1.8;

const RUN = 8;
const RUN_UP = 70; // speed gained per second
const GRAVITY = 50;
const JUMP = 18.5;
const FALL_LIMIT = 19;
const PARTS = 3; // each part moves less than one block, so nothing is passed through
const EDGE = 1e-6;

/** x = centre, y = feet, in blocks; y grows downwards. */
export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
}

export interface Move {
  left: boolean;
  right: boolean;
  jump: boolean;
}

/** One step of 50 ms. Browser and server must get exactly the same result. */
export function stepBody(w: World, b: Body, m: Move): void {
  const dt = STEP / PARTS;
  const want = ((m.right ? 1 : 0) - (m.left ? 1 : 0)) * RUN;
  for (let i = 0; i < PARTS; i++) {
    const gain = RUN_UP * dt;
    b.vx = want > b.vx ? Math.min(want, b.vx + gain) : Math.max(want, b.vx - gain);
    if (m.jump && b.grounded) b.vy = -JUMP;
    const walking = b.grounded && !m.jump;
    b.grounded = false;
    b.vy = Math.min(FALL_LIMIT, b.vy + GRAVITY * dt);
    moveX(w, b, b.vx * dt, walking);
    moveY(w, b, b.vy * dt);
  }
}

export function isFree(w: World, x: number, y: number): boolean {
  const half = PLAYER_W / 2 - EDGE;
  for (let by = Math.floor(y - PLAYER_H + EDGE); by <= Math.floor(y - EDGE); by++) {
    for (let bx = Math.floor(x - half); bx <= Math.floor(x + half); bx++) {
      if (w.isSolid(bx, by)) return false;
    }
  }
  return true;
}

function moveX(w: World, b: Body, dx: number, walking: boolean): void {
  if (isFree(w, b.x + dx, b.y)) {
    b.x += dx;
    return;
  }
  if (walking && isFree(w, b.x, b.y - 1) && isFree(w, b.x + dx, b.y - 1)) {
    b.x += dx; // step up one block
    b.y -= 1;
    return;
  }
  const half = PLAYER_W / 2;
  const to = dx > 0 ? Math.floor(b.x + dx + half) - half : Math.floor(b.x + dx - half) + 1 + half;
  if (isFree(w, to, b.y)) b.x = to;
  b.vx = 0;
}

function moveY(w: World, b: Body, dy: number): void {
  if (isFree(w, b.x, b.y + dy)) {
    b.y += dy;
    return;
  }
  const to = dy > 0 ? Math.floor(b.y + dy) : Math.floor(b.y + dy - PLAYER_H) + 1 + PLAYER_H;
  if (isFree(w, b.x, to)) b.y = to;
  if (dy > 0) b.grounded = true;
  b.vy = 0;
}

/** True when the body covers part of block (x, y). */
export function overlaps(b: Body, x: number, y: number): boolean {
  const half = PLAYER_W / 2 - EDGE;
  return b.x + half > x && b.x - half < x + 1 && b.y - EDGE > y && b.y - PLAYER_H + EDGE < y + 1;
}
