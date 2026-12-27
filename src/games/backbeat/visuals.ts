import { beatLength, type Clock, TEMPO } from './beat.ts';
import { ROLES, type Role } from './sounds.ts';

/** What Backbeat sends to Bashboard's window about 30 times a second (Bashboard ADR 0003). */
export interface VisualMsg {
  type: 'backbeat';
  v: 1;
  playing: boolean;
  bpm: number;
  beat: number;
  /** How far into the beat, 0-1. */
  at: number;
  level: Record<Role, number>;
}

const unit = (n: number) => (Number.isFinite(n) ? Math.round(Math.min(1, Math.max(0, n)) * 100) / 100 : 0);

export function visualMsg(c: Clock | null, playing: boolean, now: number, level: Record<Role, number>): VisualMsg {
  const lv = Object.fromEntries(ROLES.map((r) => [r, unit(level[r])])) as Record<Role, number>;
  if (!c || !playing) return { type: 'backbeat', v: 1, playing: false, bpm: c?.bpm ?? TEMPO.start, beat: 0, at: 0, level: lv };
  const beats = (now - c.start) / beatLength(c.bpm);
  const beat = Math.floor(beats);
  return { type: 'backbeat', v: 1, playing: true, bpm: c.bpm, beat, at: Math.min(1, Math.max(0, beats - beat)), level: lv };
}
