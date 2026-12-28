export type Role = 'beats' | 'bass' | 'chords' | 'voices';
export const ROLES: readonly Role[] = ['beats', 'bass', 'chords', 'voices'];

/** The sound slots a character can hold; each style names and makes its own. Ids go into save codes: never rename one. */
export const SOUNDS = [
  { id: 'b1', role: 'beats' },
  { id: 'b2', role: 'beats' },
  { id: 'b3', role: 'beats' },
  { id: 'b4', role: 'beats' },
  { id: 'b5', role: 'beats' },
  { id: 'l1', role: 'bass' },
  { id: 'l2', role: 'bass' },
  { id: 'l3', role: 'bass' },
  { id: 'l4', role: 'bass' },
  { id: 'l5', role: 'bass' },
  { id: 'c1', role: 'chords' },
  { id: 'c2', role: 'chords' },
  { id: 'c3', role: 'chords' },
  { id: 'c4', role: 'chords' },
  { id: 'c5', role: 'chords' },
  { id: 'v1', role: 'voices' },
  { id: 'v2', role: 'voices' },
  { id: 'v3', role: 'voices' },
  { id: 'v4', role: 'voices' },
  { id: 'v5', role: 'voices' },
] as const satisfies readonly { id: string; role: Role }[];

export type Sound = (typeof SOUNDS)[number];
export type SoundId = Sound['id'];

export function soundById(id: string): Sound | undefined {
  return SOUNDS.find((s) => s.id === id);
}
