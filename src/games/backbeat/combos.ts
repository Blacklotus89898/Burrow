import { audible, type Stage } from './stage.ts';
import { type ComboDef, STYLE_IDS, styleOf, type StyleId } from './styles/index.ts';

export type ComboId = string;
export type Combo = ComboDef & { style: StyleId };

/** All 12 combos, in style order and then each style's own order. */
export const COMBOS: Combo[] = STYLE_IDS.flatMap((style) => styleOf(style).combos.map((c) => ({ ...c, style })));

export const comboById = (id: string): Combo | undefined => COMBOS.find((c) => c.id === id);

/** The sounds a stage plays now. band: the shared band online, where Solo is each page's own. */
function sounding(s: Stage, band: boolean): Set<string> {
  if (!s.playing) return new Set();
  return new Set(
    s.slots.flatMap((x, i) => {
      const plays = band ? x.on && !x.mute && x.mode === 'loop' : audible(s, i);
      return plays && x.sound ? [x.sound] : [];
    }),
  );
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
