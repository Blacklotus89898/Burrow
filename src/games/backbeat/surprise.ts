import { ROLES, SOUNDS } from './sounds.ts';
import type { Stage } from './stage.ts';

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A random mix that sounds like a band: 1 or 2 different looping sounds of every role, on random
 * characters, the rest empty. Tempo, play/stop and where the characters stand stay as they are.
 */
export function surprise(base: Stage, rand: () => number = Math.random): Stage {
  const picked = ROLES.flatMap((role) => shuffle(SOUNDS.filter((s) => s.role === role), rand).slice(0, rand() < 0.5 ? 1 : 2));
  const where = shuffle(base.slots.map((_, i) => i), rand);
  const slots = base.slots.map((x) => ({ ...x, sound: null as string | null, on: true, mute: false, solo: false, mode: 'loop' as const }));
  picked.forEach((s, k) => (slots[where[k]].sound = s.id));
  return { style: base.style, bpm: base.bpm, playing: base.playing, slots };
}
