import { audible, type Stage } from './stage.ts';
import { type ComboDef, STYLE_IDS, styleOf, type StyleId } from './styles/index.ts';

export type ComboId = string;
export type Combo = ComboDef & { style: StyleId };

/** All 12 combos, in style order and then each style's own order. */
export const COMBOS: Combo[] = STYLE_IDS.flatMap((style) => styleOf(style).combos.map((c) => ({ ...c, style })));

export const comboById = (id: string): Combo | undefined => COMBOS.find((c) => c.id === id);

/** The sounds a stage plays now. band: the shared band online, where Solo is each page's own. */
function plays(s: Stage, band: boolean, i: number): boolean {
  const x = s.slots[i];
  return s.playing && !!x.sound && (band ? x.on && !x.mute && x.mode === 'loop' : audible(s, i));
}
function sounding(s: Stage, band: boolean): Set<string> {
  return new Set(s.slots.flatMap((x, i) => (plays(s, band, i) ? [x.sound!] : [])));
}

/** Ids of the combos the stage plays now, in list order. */
export function playing(s: Stage, band: boolean): ComboId[] {
  const on = sounding(s, band);
  return COMBOS.filter((c) => c.style === s.style && c.sounds.every((x) => on.has(x))).map((c) => c.id);
}

/** An unfound combo of the stage's style has all its sounds playing but exactly one: getting warmer. */
export function near(s: Stage, band: boolean, found: Set<ComboId>): boolean {
  const on = sounding(s, band);
  return COMBOS.some((c) => c.style === s.style && !found.has(c.id) && c.sounds.filter((x) => !on.has(x)).length === 1);
}

/** How close the stage is: have of the closest unfound combo's sounds play, on the characters in slots. */
export type Warmth = { have: number; of: number; combo: ComboId | null; slots: number[] };

/** The unfound combo of the stage's style with the fewest sounds missing (list order breaks ties); cold when none plays. */
export function warmth(s: Stage, band: boolean, found: Set<ComboId>): Warmth {
  const on = sounding(s, band);
  let best: Combo | null = null;
  let have = 0;
  for (const c of COMBOS) {
    if (c.style !== s.style || found.has(c.id)) continue;
    const n = c.sounds.filter((x) => on.has(x)).length;
    if (n > 0 && (!best || c.sounds.length - n < best.sounds.length - have)) [best, have] = [c, n];
  }
  if (!best) return { have: 0, of: 0, combo: null, slots: [] };
  const sounds = new Set<string>(best.sounds);
  const slots = s.slots.flatMap((x, i) => (plays(s, band, i) && sounds.has(x.sound!) ? [i] : []));
  return { have, of: best.sounds.length, combo: best.id, slots };
}

/** Per character: null when silent, else the share of the best unfound combo of the style its sound is in that plays now (0: in none). */
export function rings(s: Stage, band: boolean, found: Set<ComboId>): (number | null)[] {
  const on = sounding(s, band);
  const open = COMBOS.filter((c) => c.style === s.style && !found.has(c.id));
  return s.slots.map((x, i) => {
    if (!plays(s, band, i)) return null;
    const mine = open.filter((c) => (c.sounds as string[]).includes(x.sound!));
    return Math.max(0, ...mine.map((c) => c.sounds.filter((y) => on.has(y)).length / c.sounds.length));
  });
}
