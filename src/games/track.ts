/** ms: others are drawn slightly in the past, so that they move smoothly. */
export const SHOW_LATE = 100;

/** Where somebody was, and when that was heard. */
export type Track = { at: number; x: number; y: number }[];

/** The place at a moment, between the two nearest known ones. */
export function between(t: Track, at: number): { x: number; y: number } {
  const i = t.findIndex((p) => p.at >= at);
  if (i <= 0) return i === 0 ? t[0] : t[t.length - 1];
  const a = t[i - 1];
  const b = t[i];
  const k = (at - a.at) / (b.at - a.at || 1);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}
