export type Role = 'beats' | 'bass' | 'chords' | 'voices';
export const ROLES: readonly Role[] = ['beats', 'bass', 'chords', 'voices'];

/** The sounds a character can hold. Ids go into save codes: never rename one. */
export const SOUNDS = [
  { id: 'b1', role: 'beats', name: 'Thump' },
  { id: 'b2', role: 'beats', name: 'Shuffle' },
  { id: 'b3', role: 'beats', name: 'Tick' },
  { id: 'b4', role: 'beats', name: 'Clap' },
  { id: 'b5', role: 'beats', name: 'Rattle' },
  { id: 'l1', role: 'bass', name: 'Low' },
  { id: 'l2', role: 'bass', name: 'Bounce' },
  { id: 'l3', role: 'bass', name: 'Walk' },
  { id: 'l4', role: 'bass', name: 'Growl' },
  { id: 'l5', role: 'bass', name: 'Pulse' },
  { id: 'c1', role: 'chords', name: 'Glow' },
  { id: 'c2', role: 'chords', name: 'Pluck' },
  { id: 'c3', role: 'chords', name: 'Organ' },
  { id: 'c4', role: 'chords', name: 'Sparkle' },
  { id: 'c5', role: 'chords', name: 'Swell' },
  { id: 'v1', role: 'voices', name: 'Oo' },
  { id: 'v2', role: 'voices', name: 'Ah' },
  { id: 'v3', role: 'voices', name: 'Hey' },
  { id: 'v4', role: 'voices', name: 'Hum' },
  { id: 'v5', role: 'voices', name: 'Choir' },
] as const satisfies readonly { id: string; role: Role; name: string }[];

export type Sound = (typeof SOUNDS)[number];

export function soundById(id: string): Sound | undefined {
  return SOUNDS.find((s) => s.id === id);
}
