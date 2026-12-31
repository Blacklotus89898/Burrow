import { type ComboId, comboById } from './combos.ts';

/** A combo's first find in this arcade: who, and when (epoch ms). */
export type Found = { id: ComboId; by: string; at: number };

/** Where finds are kept. add() keeps the find at once and saves it in the background. */
export interface AlbumStore {
  found(): Found[];
  add(f: Found): void;
}

/** An album kept only in memory: solo play and tests. */
export function memoryAlbum(found: Found[] = []): AlbumStore {
  const list = [...found];
  return { found: () => list, add: (f) => void list.push(f) };
}

/** The finds of combos this game knows; an old file's unknown ids are kept but not shown. */
export const known = (found: Found[]): Found[] => found.filter((f) => comboById(f.id) !== undefined);
