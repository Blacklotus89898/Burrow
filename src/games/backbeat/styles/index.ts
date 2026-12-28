import type { Kit } from '../kit.ts';
import type { SoundId } from '../sounds.ts';
import { dusk } from './dusk.ts';
import { chip } from './chip.ts';
import { funk } from './funk.ts';
import { lofi } from './lofi.ts';

export type StyleId = 'dusk' | 'lofi' | 'funk' | 'chip';

/** A style: its own song. Sound ids stay b1..v5 and mean "that slot of the style". */
export type Style = {
  id: StyleId;
  name: string;
  /** The tempo a switch to it sets. */
  tempo: number;
  /** The page's background colour. */
  tint: string;
  /** 4 chords (MIDI notes), one per half bar of the 2-bar loop, and their bass roots. */
  chords: number[][];
  roots: number[];
  names: Record<SoundId, string>;
  loops: Record<SoundId, (k: Kit) => void>;
  hits: Record<SoundId, (k: Kit, chord: number) => void>;
  /** The second set of chords Switch moves the band to; loops with a set melody have a chorus tune. */
  chorus: { chords: number[][]; roots: number[]; loops: Partial<Record<SoundId, (k: Kit) => void>> };
};

const STYLES: Partial<Record<StyleId, Style>> = { dusk, lofi, funk, chip };

/** The styles that exist, in menu order. */
export const STYLE_IDS = (['dusk', 'lofi', 'funk', 'chip'] as const).filter((id) => STYLES[id]);

export const isStyle = (id: unknown): id is StyleId => typeof id === 'string' && STYLE_IDS.includes(id as StyleId);

/** The style, or Dusk for one that does not exist. */
export const styleOf = (id: StyleId): Style => STYLES[id] ?? dusk;

export const soundName = (style: StyleId, id: string): string => styleOf(style).names[id as SoundId] ?? id;
