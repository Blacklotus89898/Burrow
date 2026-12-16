import { B, BLOCKS } from './blocks.ts';
import { type Body, overlaps, PLAYER_H, stepBody } from './physics.ts';
import type { World } from './world.ts';

export const REACH = 5;
export const SLOTS = 8;
export const STACK = 999;

export type Slot = { b: B; n: number } | null;
export type Change = { x: number; y: number; b: B };

export interface Player {
  name: string;
  body: Body;
  slots: Slot[];
  dig: { x: number; y: number; ticks: number } | null;
}

export interface Input {
  seq: number;
  left: boolean;
  right: boolean;
  jump: boolean;
  slot: number;
  dig: [number, number] | null;
  place: [number, number] | null;
}

export const NEUTRAL: Omit<Input, 'seq'> = {
  left: false,
  right: false,
  jump: false,
  slot: 0,
  dig: null,
  place: null,
};

export function startingSlots(): Slot[] {
  const slots: Slot[] = Array(SLOTS).fill(null);
  slots[0] = { b: B.Plank, n: 50 };
  slots[1] = { b: B.Torch, n: 20 };
  return slots;
}

export function addItem(slots: Slot[], b: B): boolean {
  const same = slots.find((s) => s && s.b === b && s.n < STACK);
  if (same) {
    same.n++;
    return true;
  }
  const empty = slots.indexOf(null);
  if (empty < 0) return false;
  slots[empty] = { b, n: 1 };
  return true;
}

export function inReach(body: Body, x: number, y: number): boolean {
  return Math.hypot(x + 0.5 - body.x, y + 0.5 - (body.y - PLAYER_H / 2)) <= REACH;
}

/**
 * Everything one player does in one step. The browser runs this to predict and the
 * server runs it to decide, so it must be the only code that changes a player or the world.
 */
export function applyInput(w: World, p: Player, i: Input, others: Body[]): Change[] {
  stepBody(w, p.body, i);
  const changes: Change[] = [];
  dig(w, p, i, changes);
  place(w, p, i, others, changes);
  return changes;
}

function dig(w: World, p: Player, i: Input, changes: Change[]): void {
  if (!i.dig) {
    p.dig = null;
    return;
  }
  const [x, y] = i.dig;
  const def = BLOCKS[w.get(x, y)];
  if (def.digTicks === Infinity || !inReach(p.body, x, y)) {
    p.dig = null;
    return;
  }
  if (!p.dig || p.dig.x !== x || p.dig.y !== y) p.dig = { x, y, ticks: 0 };
  if (++p.dig.ticks < def.digTicks) return;
  p.dig = null;
  addItem(p.slots, def.drop);
  w.set(x, y, B.Air);
  changes.push({ x, y, b: B.Air });
}

export function canPlace(w: World, x: number, y: number, b: B, bodies: Body[]): boolean {
  if (!w.inside(x, y) || w.get(x, y) !== B.Air) return false;
  const held =
    w.wall(x, y) !== B.Air ||
    w.get(x - 1, y) !== B.Air ||
    w.get(x + 1, y) !== B.Air ||
    w.get(x, y - 1) !== B.Air ||
    w.get(x, y + 1) !== B.Air;
  return held && !(BLOCKS[b].solid && bodies.some((o) => overlaps(o, x, y)));
}

function place(w: World, p: Player, i: Input, others: Body[], changes: Change[]): void {
  const slot = p.slots[i.slot];
  if (!i.place || !slot) return;
  const [x, y] = i.place;
  if (!inReach(p.body, x, y) || !canPlace(w, x, y, slot.b, [p.body, ...others])) return;
  w.set(x, y, slot.b);
  changes.push({ x, y, b: slot.b });
  if (--slot.n === 0) p.slots[i.slot] = null;
}
